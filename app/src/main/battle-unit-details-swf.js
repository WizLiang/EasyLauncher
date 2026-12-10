'use strict';
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');
const { readSwfBody } = require('./core-frame-rate-swf');
const battleUnitPattern = '*://res.huoying.qq.com/*/flash/battle/BattlePlugin.swf*';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let cached;

function isBattleUnitResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/flash\/battle\/BattlePlugin\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}

function patchBattleUnitDetails(bytes, details = true) {
  const identity = hash(bytes);
  if (cached?.identity === identity && cached.details === details) return cached.movie;
  const file = details ? 'battle-unit-details.json' : 'battle-effect-cleanup.json';
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../flash', file), 'utf8'));
  const movie = decodeMovie(bytes);
  const body = readSwfBody(movie);
  if (!body || hash(body) !== manifest.original) return null;

  const output = [];
  let cursor = 0;
  for (const [position, remove, insert] of manifest.edits) {
    output.push(body.subarray(cursor, position), Buffer.from(insert, 'base64'));
    cursor = position + remove;
  }
  output.push(body.subarray(cursor));
  const patched = Buffer.concat(output);
  if (hash(patched) !== manifest.patched) throw new Error('战斗单位详情组件校验失败');
  const header = Buffer.from(movie.subarray(0, 8));
  header.write('CWS');
  header.writeUInt32LE(patched.length + 8, 4);
  cached = { identity, details, movie: Buffer.concat([header, zlib.deflateSync(patched)]) };
  return cached.movie;
}

module.exports = { battleUnitPattern, isBattleUnitResource, patchBattleUnitDetails };
