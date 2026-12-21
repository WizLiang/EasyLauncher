'use strict';
const assets = require('./flash-assets');
const zlib = require('zlib');
const {MAX_MOVIE} = require('./visibility-swf');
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

function legacy(body,manifest) {
  const output = [];
  let cursor = 0;
  for (const [position, remove, insert] of manifest.edits) {
    output.push(body.subarray(cursor, position), Buffer.from(insert, 'base64'));
    cursor = position + remove;
  }
  output.push(body.subarray(cursor));
  const patched = Buffer.concat(output);
  if (hash(patched) !== manifest.patched) throw new Error('战斗单位详情组件校验失败');
  return patched;
}

function patchBattleUnitDetails(bytes, details = true, report) {
  const identity = hash(bytes);
  if (cached?.identity === identity && cached.details === details) {
    report?.(cached.features);
    return cached.movie;
  }
  const manifestFor = panel=>assets.optional(panel?'battle-unit-details.json':'battle-effect-cleanup.json');
  const manifest = manifestFor(details);
  const movie = decodeMovie(bytes);
  const body = readSwfBody(movie);
  if (!body) return null;
  let patched, features;
  if (manifest && hash(body) === manifest.original) {
    patched = legacy(body,manifest);
    features = {panel:details,cleanup:true,structural:false};
  } else {
    const {patchBattleViews,helper} = require('./battle-views');
    let result;
    try { result = patchBattleViews(movie,body,details,panel=>helper(manifestFor(panel),panel)); }
    catch { return null; }
    if (!result) return null;
    patched = result.body;
    features = {panel:result.panel,cleanup:result.cleanup,structural:true};
  }
  const header = Buffer.from(movie.subarray(0, 8));
  header.write('CWS');
  header.writeUInt32LE(patched.length + 8, 4);
  if (patched.length+8>MAX_MOVIE) return null;
  const compressed = zlib.deflateSync(patched,{level:1});
  if (compressed.length+8>MAX_MOVIE) return null;
  cached = { identity, details, features, movie: Buffer.concat([header, compressed]) };
  report?.(features);
  return cached.movie;
}

module.exports = { battleUnitPattern, isBattleUnitResource, patchBattleUnitDetails };
