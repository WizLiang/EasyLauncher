'use strict';
const assets = require('./flash-assets');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let payload;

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
  return payload;
}

module.exports = { isMailboxResource, patchMailbox };
