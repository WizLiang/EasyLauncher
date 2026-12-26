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

function patchMailbox(bytes) {
  const manifest = assets.read('mailbox.json');
  const identity = hash(bytes);
  if (identity !== manifest.original && identity !== manifest.decoded && hash(decodeMovie(bytes)) !== manifest.decoded) return null;
  if (!payload) {
    const movie = assets.read('mailbox.swf');
    if (hash(movie) !== manifest.patched) throw new Error('邮箱辅助组件校验失败');
    payload = movie;
  }
  // Never substitute a less restrictive claim button if the adapter is incompatible.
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

  // The asset manifest pins this exact helper. Its third indexed method is eligible.
  const abc=activityClasses(source,new Set(['.EasyMailAssist']),true);
  const body=abc?.methods.get(3);
  if(body?.signature.join()!=='Boolean,Object'||body.code[body.code.length-1]!==0x48)return null;
  const fit=abc.methods.get(5);
  if(fit?.signature.join()!=='void,DisplayObjectContainer,DisplayObject')return null;
  const sync=abc.guardedMethods.get(6);
  if(sync?.signature.join()!=='void,Object,Array,Object,Object,Function' || sync.locals<6)return null;
  // The old helper rejects SUN_SEAL unconditionally. Replace only that operand
  // with zero (already rejected by id <= 0), keeping the native validity checks.
  const seal=Buffer.from([0xd2,0x66,0x22,0x73,0x60,4,0xab]);
  const pos=body.code.indexOf(seal);
  if(abc.names[4]?.name!=='SUN_SEAL'||pos<0||pos!==body.code.lastIndexOf(seal))return null;
  body.code.set([0x24,0],pos+4);
  const data=abc.assemble([
    {body:sync,helper:'EasyMailFilter',action:'update',fields:[0,0],registers:[2,3],before:true},
    {body:fit,helper:'EasyMailFilter',action:'setup',fields:[0,0],registers:[1,2],before:true},
    {body,helper:'EasyMailFilter',action:'skip',fields:[0],registers:[1],guard:'mail',before:true}]);
  const helper=Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.mailFilter\0'),Buffer.from(require('./mailfilter-adapter.json').abc,'base64')]);
  const out=Buffer.concat([movie.movie.subarray(0,8),movie.body.subarray(0,block.offset),tag(82,helper),tag(82,data),movie.body.subarray(block.end)]);
  if(out.length>MAX_MOVIE)return null;
  out.write('FWS');out.writeUInt32LE(out.length,4);
  return out;
}
