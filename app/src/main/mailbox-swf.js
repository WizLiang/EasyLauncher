'use strict';
const assets = require('./flash-assets');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let payload,filtered;

function isMailboxResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/flash\/mail\/MailPlugin\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}

function patchMailbox(bytes, skipMoon=false) {
  const manifest = assets.read('mailbox.json');
  const identity = hash(bytes);
  if (identity !== manifest.original && identity !== manifest.decoded && hash(decodeMovie(bytes)) !== manifest.decoded) return null;
  if (!payload) {
    const movie = assets.read('mailbox.swf');
    if (hash(movie) !== manifest.patched) throw new Error('邮箱辅助组件校验失败');
    payload = movie;
  }
  if(!skipMoon)return payload;
  // Never substitute a less restrictive claim button when both seals were excluded.
  if(!filtered)filtered=filterMail(payload);
  return filtered;
}

module.exports = { isMailboxResource, patchMailbox, filterMail };

function filterMail(bytes){
  const {readActivityCode}=require('./activity-code-swf');
  const {activityClasses}=require('./activity-classes');
  const {tag,MAX_MOVIE}=require('./visibility-swf');
  const movie=readActivityCode(bytes);
  const block=movie?.code.find(b=>b.data.includes('EasyLauncher.mailbox\0'));
  if(!block)return null;
  const source=Buffer.from(block.data);
  const label='提取不含日印附件',offset=source.indexOf(label);
  if(offset<0||offset!==source.lastIndexOf(label))return null;
  source.write('跳过日印月印提取',offset);
  // The asset manifest pins this exact helper. Its third indexed method is eligible.
  const abc=activityClasses(source,new Set(['.EasyMailAssist']),true);
  const body=abc?.methods.get(3);
  if(body?.signature.join()!=='Boolean,Object'||body.code[body.code.length-1]!==0x48)return null;
  const data=abc.assemble([{body,helper:'EasyMailFilter',action:'skip',fields:[0],registers:[1],guard:'mail',before:true}]);
  const helper=Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.mailFilter\0'),Buffer.from(require('./mailfilter-adapter.json').abc,'base64')]);
  const out=Buffer.concat([movie.movie.subarray(0,8),movie.body.subarray(0,block.offset),tag(82,helper),tag(82,data),movie.body.subarray(block.end)]);
  if(out.length>MAX_MOVIE)return null;
  out.write('FWS');out.writeUInt32LE(out.length,4);
  return out;
}
