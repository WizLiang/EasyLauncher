'use strict';
const assets = require('./flash-assets');
const zlib = require('zlib');
const MAX_MOVIE = 4 * 1024 * 1024;
// Recognize the entry by its loader contract instead of a weekly file hash.
const ENTRY_MARKERS = [
  'versionCompleteHandler', 'resource.cfg', 'flash/core/LoginConfig.xml', 'decryptSWF'
];
const awakenBridge = Buffer.from(require('./awaken-bridge.json'), 'base64');
const breakAttrsBridge = Buffer.from(require('./break-attrs-bridge.json'), 'base64');
const combatPowerBridge = Buffer.from(require('./combat-power-bridge.json').abc, 'base64');
const chatCollapseBridge = Buffer.from(require('./chat-collapse-bridge.json').abc, 'base64');
function isEntryResource(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' && !url.port && !url.username && !url.password &&
      /^\/NarutoBeta[\w.]+\/entry\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}
function tag(code, payload) {
  const header = Buffer.alloc(6); header.writeUInt16LE((code << 6) | 63); header.writeUInt32LE(payload.length, 2);
  return Buffer.concat([header, payload]);
}
function readMovie(movie) {
  if (!Buffer.isBuffer(movie) || movie.length < 16 || movie.length > MAX_MOVIE) throw new Error('Invalid SWF size');
  const signature = movie.toString('ascii', 0, 3);
  if (!['CWS', 'FWS'].includes(signature)) throw new Error('Unsupported SWF compression');
  const length = movie.readUInt32LE(4);
  if (length > MAX_MOVIE || length < 16) throw new Error('Invalid SWF length');
  const body = signature === 'CWS' ? zlib.inflateSync(movie.subarray(8), { maxOutputLength: MAX_MOVIE }) : movie.subarray(8);
  if (body.length + 8 !== length) throw new Error('Invalid decompressed SWF length');
  return { body, signature };
}
function injectBridge(movie, payload = assets.read('visibility.abc'), contents) {
  const { body, signature } = readMovie(movie);
  const rectBytes = Math.ceil((5 + (body[0] >> 3) * 4) / 8);
  let cursor = rectBytes + 4, insertAt = -1, as3 = false, ended = false, hasSealedResult = false, hasTreasure = false, hasCopper = false, hasVisibility = false, hasPriority = false, hasChat = false, hasCombatPower = false, hasAwaken = false, hasBreakAttrs = false, hasEscortWatch = false, hasEscortBrowse = false;
  while (cursor + 2 <= body.length) {
    const start = cursor, header = body.readUInt16LE(cursor); cursor += 2;
    const code = header >> 6;
    let size = header & 63;
    if (size === 63) { if (cursor + 4 > body.length) throw new Error('Truncated SWF tag'); size = body.readUInt32LE(cursor); cursor += 4; }
    if (cursor + size > body.length) throw new Error('Truncated SWF payload');
    if (code === 69 && size === 4) as3 = !!(body.readUInt32LE(cursor) & 8);
    if (code === 82) {
      if (size < 5 || body.indexOf(0, cursor + 4) >= cursor + size ||
          body.indexOf(0, cursor + 4) < 0) throw new Error('Invalid ABC tag');
      const content = body.subarray(cursor + 4, cursor + size);
      if (content.indexOf(Buffer.from('EasyLauncher.priority\0')) === 0) hasPriority = true;
      if (content.indexOf(Buffer.from('EasyLauncher.escortWatch\0')) === 0) hasEscortWatch = true;
      if (content.indexOf(Buffer.from('EasyLauncher.escortBrowse\0')) === 0) hasEscortBrowse = true;
      if (content.includes(Buffer.from('EasyLauncher.visibility\0'))) hasVisibility = true;
      if (content.includes(Buffer.from('EasyLauncher.sealedResult\0'))) hasSealedResult = true;
      if (content.includes(Buffer.from('EasyLauncher.treasure\0'))) hasTreasure = true;
      if (content.indexOf(Buffer.from('EasyLauncher.copperMarket\0')) === 0) hasCopper = true;
      if (content.includes(Buffer.from('EasyLauncher.chatCollapse\0'))) hasChat = true;
      if (content.includes(Buffer.from('EasyLauncher.combatPower\0'))) hasCombatPower = true;
      if (content.includes(Buffer.from('EasyLauncher.awaken\0'))) hasAwaken = true;
      if (content.includes(Buffer.from('EasyLauncher.breakAttrs\0'))) hasBreakAttrs = true;
      if (insertAt < 0) insertAt = start;
    }
    cursor += size;
    if (code === 0) { ended = true; break; }
  }
  if (!ended || cursor !== body.length) throw new Error('Invalid SWF end');
  if (!as3 || insertAt < 0) throw new Error('Expected AS3 entry movie');
  if (hasSealedResult && hasTreasure && hasCopper && hasVisibility && hasPriority && hasChat && hasCombatPower && hasAwaken && hasBreakAttrs && hasEscortWatch && hasEscortBrowse) return movie;
  // Eager ABC executes its fixed callback registration before the original game scripts.
  const abc = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.visibility\0'), payload]));
  function optionalTag(label, file) {
    let bytes = assets.optional(file);
    if (!bytes) return null;
    if (file === 'team-dungeon.abc') bytes = require('./team-rounds-bridge').fixedRoundBridge(bytes);
    return tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.' + label + '\0'), bytes]));
  }
  const movement = optionalTag('movementInterpolation', 'movement-interpolation.abc');
  // Keep the extra class in its own ABC. Combining independently compiled scripts
  // changes AVM2 scope initialization in legacy Flash and breaks the existing bridge.
  const gvg = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.gvg\0'),
    Buffer.from(require('./gvg-bridge.json'), 'base64')]));
  const priority = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.priority\0'),
    Buffer.from(require('./priority-adapter.json').abc, 'base64')]));
  const boss = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.bossActivity\0'),
    Buffer.from(require('./boss-adapter.json').abc, 'base64')]));
  const fairy = optionalTag('fairy', 'fairy-activity.abc');
  const combatPower = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.combatPower\0'), combatPowerBridge]));
  const chatCollapse = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.chatCollapse\0'), chatCollapseBridge]));
  const festival = optionalTag('festivalGifts', 'festival-gifts.abc');
  const fragments = optionalTag('fragments', 'fragment-details.abc');
  const skillScroll = optionalTag('skillTooltipScroll', 'skill-tooltip-scroll.abc');
  const sealed = optionalTag('sealedNinja', 'sealed-ninja.abc');
  const treasure = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.treasure\0'),
    Buffer.from(require('./treasure-adapter.json').abc,'base64')]));
  const team = optionalTag('teamDungeon', 'team-dungeon.abc');
  const quiz = optionalTag('ninjaQuiz', 'ninja-quiz.abc');
  const survival = optionalTag('survival', 'survival.abc');
  const ranked = optionalTag('rankedBattle', 'ranked-battle.abc');
  const arena = optionalTag('arena', 'arena.abc');
  const doubleArena = optionalTag('doubleArena', 'double-arena.abc');
  const shop = optionalTag('shop', 'shop.abc');
  const befall = optionalTag('befall', 'befall.abc');
  const escort = optionalTag('escort', 'escort.abc');
  const wanted = optionalTag('wanted', 'wanted.abc');
  const replay = optionalTag('battleReplay', 'battle-replay.abc');
  const awaken = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.awaken\0'), awakenBridge]));
  const breakAttrs = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.breakAttrs\0'), breakAttrsBridge]));
  const additions = hasVisibility ? [] :
    [replay, escort, wanted, befall, ranked, shop, doubleArena, arena, survival, quiz, team, sealed, boss, gvg, fairy, festival, fragments, skillScroll, movement].filter(Boolean);
  if (!hasSealedResult) additions.push(tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.sealedResult\0'),
    Buffer.from(require('./sealed-adapter.json').abc, 'base64')])));
  if (!hasTreasure) additions.push(treasure);
  if (!hasCopper) additions.push(tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.copperMarket\0'),
    require('./black-market-copper').copperBridge(contents)])));
  if (!hasPriority) additions.push(priority);
  if (!hasEscortWatch) additions.push(tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.escortWatch\0'),
    Buffer.from(require('./escortwatch-adapter.json').abc, 'base64')])));
  if (!hasEscortBrowse) additions.push(tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.escortBrowse\0'),
    require('./escort-search').browseBridge(contents)])));
  if (!hasAwaken) additions.push(awaken);
  if (!hasBreakAttrs) additions.push(breakAttrs);
  if (!hasChat) additions.push(chatCollapse);
  if (!hasCombatPower) additions.push(combatPower);
  if (!hasVisibility) additions.push(abc);
  const patched = Buffer.concat([body.subarray(0, insertAt), ...additions, body.subarray(insertAt)]);
  const header = Buffer.from(movie.subarray(0, 8)); header.writeUInt32LE(patched.length + 8, 4);
  return Buffer.concat([header, signature === 'CWS' ? zlib.deflateSync(patched) : patched]);
}
function patchEntry(movie, contents) {
  try {
    const { body } = readMovie(movie);
    if (!ENTRY_MARKERS.every(marker => body.includes(Buffer.from(marker)))) return null;
    return injectBridge(movie, undefined, contents);
  } catch (_) { return null; }
}
module.exports = { isEntryResource, patchEntry, injectBridge, tag, MAX_MOVIE };
