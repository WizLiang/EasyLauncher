'use strict';
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');
const manifest = require('../flash/secret-roll-effect.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let payload;

function isSecretRollResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/flash\/secretRoll\/SecretRollPlugin\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}

function patchSecretRoll(bytes) {
  const identity = hash(bytes);
  if (identity !== manifest.original && identity !== manifest.decoded && hash(decodeMovie(bytes)) !== manifest.decoded) return null;
  if (!payload) {
    const candidate = fs.readFileSync(path.join(__dirname, '../flash/secret-roll-effect.swf'));
    if (hash(candidate) !== manifest.patched) throw new Error('秘卷组件校验失败');
    payload = candidate;
  }
  return payload;
}

module.exports = { isSecretRollResource, patchSecretRoll };
