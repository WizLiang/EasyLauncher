'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { decodeMovie } = require('./assist-levels-swf');
const { readSwfBody } = require('./core-frame-rate-swf');

const ORIGINAL_SHA256 = '3ce9afb0daa06e5748e65c68edcb72ad0aa7c2bbe08351b86b06e8e69af913b2';
const ORIGINAL_BODY_SHA256 = '5585c56a3b58d604aa4c636c8c715f3eb6548834de5bbf3931ea8d38cd623814';
// Compiled with the original AVM2 inheritance scopes restored and tested on Flash 32.
const PATCH_SHA256 = 'f84ca7f833cbe2bcba2184ed1f1df7740c0b003ad536e748d353e2faa2a3676b';
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
let patched;

function isRankingStoreResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/flash\/rankingStore\/RankingStorePlugin\.swf$/.test(url.pathname);
  } catch (_) {
    return false;
  }
}

function patchRankingStore(bytes) {
  if (digest(bytes) !== ORIGINAL_SHA256) {
    const body = readSwfBody(decodeMovie(bytes));
    if (!body || digest(body) !== ORIGINAL_BODY_SHA256) return null;
  }
  if (!patched) {
    const candidate = fs.readFileSync(path.join(__dirname, '../flash/ranking-store.swf'));
    if (digest(candidate) !== PATCH_SHA256) throw new Error('商人体力药水资源校验失败');
    patched = candidate;
  }
  return patched;
}

module.exports = { isRankingStoreResource, patchRankingStore };
