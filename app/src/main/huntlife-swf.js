'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Reviewed against the official resource. The reference changes only PracticePanel.
const ORIGINAL_SHA256 = '7effcd63d6745153ba03ff68061bfebab58b55b603d0c8e621357ca8b1caf95b';
const PATCH_SHA256 = '5b531b8c75eec5d088b27117c9ff9c9d93bec005d51f958bda61f0a9a4c6fdb0';
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
let patched;

function isHuntLifeResource(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password && /^\/NarutoBeta[\w.]+\/flash\/huntLife\/HuntLifePlugin\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}

function patchHuntLife(bytes) {
  if (digest(bytes) !== ORIGINAL_SHA256) return null;
  if (!patched) {
    const candidate = fs.readFileSync(path.join(__dirname, '../flash/huntlife.swf'));
    if (digest(candidate) !== PATCH_SHA256) throw new Error('八门资源校验失败');
    patched = candidate;
  }
  return patched;
}

module.exports = { isHuntLifeResource, patchHuntLife };
