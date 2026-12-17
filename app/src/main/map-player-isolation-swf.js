'use strict';
const assets = require('./flash-assets');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const payloads = new Map();

function isMapPlayerResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/flash\/player\/PlayerPlugin\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}

function patchMapPlayers(bytes, hidden) {
  const manifest = assets.read('map-player-isolation.json');
  const { original, decoded } = manifest;
  const identity = hash(bytes);
  if (identity !== original && identity !== decoded && hash(decodeMovie(bytes)) !== decoded) return null;
  const mode = hidden ? 'hidden' : 'visible';
  if (!payloads.has(mode)) {
    const file = hidden ? 'map-player-isolation-hidden.swf' : 'map-player-isolation.swf';
    const candidate = assets.read(file);
    if (hash(candidate) !== manifest[mode]) throw new Error('玩家组件校验失败');
    payloads.set(mode, candidate);
  }
  return payloads.get(mode);
}

module.exports = { isMapPlayerResource, patchMapPlayers };
