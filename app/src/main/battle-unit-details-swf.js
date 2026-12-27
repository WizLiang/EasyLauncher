'use strict';
const assets = require('./flash-assets');
const { createHash } = require('crypto');
const { decodeMovie } = require('./assist-levels-swf');
const { readSwfBody } = require('./core-frame-rate-swf');
const battleUnitPattern = '*://res.huoying.qq.com/*/flash/battle/BattlePlugin.swf*';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let cached, statusCatalog;

function setStatusCatalog(source) {
  statusCatalog = source;
  cached = undefined;
}

function isBattleUnitResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/flash\/battle\/BattlePlugin\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}

function patchBattleUnitDetails(bytes, details = true, report) {
  const identity = hash(bytes);
  const catalog = details ? statusCatalog?.get() : null;
  if (cached?.identity === identity && cached.details === details && cached.catalog === catalog) {
    report?.(cached.features);
    return cached.movie;
  }
  const manifestFor = panel=>assets.optional(panel?'battle-unit-details.json':'battle-effect-cleanup.json');
  const movie = decodeMovie(bytes);
  const body = readSwfBody(movie);
  if (!body) return null;
  // Even exact legacy matches need the guarded call. Only extract the
  // verified helper from a delta, never replay its old call sites.
  const {patchBattleViews,helper} = require('./battle-views');
  let result;
  try { result = patchBattleViews(movie,body,details,panel=>helper(manifestFor(panel),panel),catalog); }
  catch { return null; }
  if (!result) return null;
  const features = {panel:result.panel,cleanup:result.cleanup,structural:true};
  if (result.fallback) features.statusFallback = result.fallback;
  const header = Buffer.from(movie.subarray(0, 8));
  header.write('CWS');
  header.writeUInt32LE(result.body.length + 8, 4);
  cached = { identity, details, catalog, features, movie: Buffer.concat([header, result.compressed]) };
  report?.(features);
  return cached.movie;
}

module.exports = { setStatusCatalog, battleUnitPattern, isBattleUnitResource, patchBattleUnitDetails };
