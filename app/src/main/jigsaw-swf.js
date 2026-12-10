'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { decodeMovie } = require('./assist-levels-swf');
const { readSwfBody } = require('./core-frame-rate-swf');

const ORIGINAL_SHA256 = '32d79c8a1fafc92f2baa4fd342778787fdb45864ee02cf85c55e4e0c185dd0bb';
const ORIGINAL_BODY_SHA256 = '01055d32df1d3e1aaeaceec23aac3b00904a9edcb8706cbfb9bbe1edea626e65';
const PATCH_SHA256 = '991c4409f79d97a442efd593be7b24c4cb3cba56666dbf88ddf6896d485284cd';
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
let patched;

function isJigsawResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/assets\/miniGame\/800034\.swf$/.test(url.pathname);
  } catch (_) {
    return false;
  }
}

function patchJigsaw(bytes) {
  if (digest(bytes) !== ORIGINAL_SHA256) {
    const body = readSwfBody(decodeMovie(bytes));
    if (!body || digest(body) !== ORIGINAL_BODY_SHA256) return null;
  }
  if (!patched) {
    const candidate = fs.readFileSync(path.join(__dirname, '../flash/jigsaw-game.swf'));
    if (digest(candidate) !== PATCH_SHA256) throw new Error('忍者拼图小游戏资源校验失败');
    patched = candidate;
  }
  return patched;
}

module.exports = { isJigsawResource, patchJigsaw };
