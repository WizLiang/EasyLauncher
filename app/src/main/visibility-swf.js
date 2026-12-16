'use strict';
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const MAX_MOVIE = 4 * 1024 * 1024;
// Recognize the entry by its loader contract instead of a weekly file hash.
const ENTRY_MARKERS = [
  'versionCompleteHandler', 'resource.cfg', 'flash/core/LoginConfig.xml', 'decryptSWF'
];
const bridge = fs.readFileSync(path.join(__dirname, '../flash/visibility.abc'));
const movementBridge = fs.readFileSync(path.join(__dirname, '../flash/movement-interpolation.abc'));
const fragmentBridge = fs.readFileSync(path.join(__dirname, '../flash/fragment-details.abc'));
const skillScrollBridge = fs.readFileSync(path.join(__dirname, '../flash/skill-tooltip-scroll.abc'));
const sealedBridge = fs.readFileSync(path.join(__dirname, '../flash/sealed-ninja.abc'));
const replayBridge = fs.readFileSync(path.join(__dirname, '../flash/battle-replay.abc'));
const escortBridge = fs.readFileSync(path.join(__dirname, '../flash/escort.abc'));
const wantedBridge = fs.readFileSync(path.join(__dirname, '../flash/wanted.abc'));
const befallBridge = fs.readFileSync(path.join(__dirname, '../flash/befall.abc'));
const rankedBridge = fs.readFileSync(path.join(__dirname, '../flash/ranked-battle.abc'));
const arenaBridge = fs.readFileSync(path.join(__dirname, '../flash/arena.abc'));
const doubleArenaBridge = fs.readFileSync(path.join(__dirname, '../flash/double-arena.abc'));
const shopBridge = fs.readFileSync(path.join(__dirname, '../flash/shop.abc'));
const survivalBridge = fs.readFileSync(path.join(__dirname, '../flash/survival.abc'));
const quizBridge = fs.readFileSync(path.join(__dirname, '../flash/ninja-quiz.abc'));
const teamBridge = require('./team-rounds-bridge').fixedRoundBridge(
  fs.readFileSync(path.join(__dirname, '../flash/team-dungeon.abc')));
const fairyBridge = fs.readFileSync(path.join(__dirname, '../flash/fairy-activity.abc'));
const festivalBridge = fs.readFileSync(path.join(__dirname, '../flash/festival-gifts.abc'));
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
function injectBridge(movie, payload = bridge) {
  const { body, signature } = readMovie(movie);
  const rectBytes = Math.ceil((5 + (body[0] >> 3) * 4) / 8);
  let cursor = rectBytes + 4, insertAt = -1, as3 = false, ended = false, hasVisibility = false, hasPriority = false, hasChat = false, hasCombatPower = false, hasAwaken = false, hasBreakAttrs = false;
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
      if (content.includes(Buffer.from('EasyLauncher.visibility\0'))) hasVisibility = true;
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
  if (hasVisibility && hasPriority && hasChat && hasCombatPower && hasAwaken && hasBreakAttrs) return movie;
  // Eager ABC executes its fixed callback registration before the original game scripts.
  const abc = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.visibility\0'), payload]));
  const movement = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.movementInterpolation\0'), movementBridge]));
  // Keep the extra class in its own ABC. Combining independently compiled scripts
  // changes AVM2 scope initialization in legacy Flash and breaks the existing bridge.
  const gvg = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.gvg\0'),
    Buffer.from(require('./gvg-bridge.json'), 'base64')]));
  const priority = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.priority\0'),
    Buffer.from(require('./priority-adapter.json').abc, 'base64')]));
  const boss = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.bossActivity\0'),
    Buffer.from(require('./boss-adapter.json').abc, 'base64')]));
  const fairy = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.fairy\0'), fairyBridge]));
  const combatPower = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.combatPower\0'), combatPowerBridge]));
  const chatCollapse = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.chatCollapse\0'), chatCollapseBridge]));
  const festival = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.festivalGifts\0'), festivalBridge]));
  const fragments = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.fragments\0'), fragmentBridge]));
  const skillScroll = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.skillTooltipScroll\0'), skillScrollBridge]));
  const sealed = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.sealedNinja\0'), sealedBridge]));
  const team = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.teamDungeon\0'), teamBridge]));
  const quiz = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.ninjaQuiz\0'), quizBridge]));
  const survival = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.survival\0'), survivalBridge]));
  const ranked = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.rankedBattle\0'), rankedBridge]));
  const arena = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.arena\0'), arenaBridge]));
  const doubleArena = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.doubleArena\0'), doubleArenaBridge]));
  const shop = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.shop\0'), shopBridge]));
  const befall = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.befall\0'), befallBridge]));
  const escort = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.escort\0'), escortBridge]));
  const wanted = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.wanted\0'), wantedBridge]));
  const replay = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.battleReplay\0'), replayBridge]));
  const awaken = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.awaken\0'), awakenBridge]));
  const breakAttrs = tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.breakAttrs\0'), breakAttrsBridge]));
  const additions = hasVisibility ? [] :
    [replay, escort, wanted, befall, ranked, shop, doubleArena, arena, survival, quiz, team, sealed, boss, gvg, fairy, festival, fragments, skillScroll, movement];
  if (!hasPriority) additions.push(priority);
  if (!hasAwaken) additions.push(awaken);
  if (!hasBreakAttrs) additions.push(breakAttrs);
  if (!hasChat) additions.push(chatCollapse);
  if (!hasCombatPower) additions.push(combatPower);
  if (!hasVisibility) additions.push(abc);
  const patched = Buffer.concat([body.subarray(0, insertAt), ...additions, body.subarray(insertAt)]);
  const header = Buffer.from(movie.subarray(0, 8)); header.writeUInt32LE(patched.length + 8, 4);
  return Buffer.concat([header, signature === 'CWS' ? zlib.deflateSync(patched) : patched]);
}
function patchEntry(movie) {
  try {
    const { body } = readMovie(movie);
    if (!ENTRY_MARKERS.every(marker => body.includes(Buffer.from(marker)))) return null;
    return injectBridge(movie);
  } catch (_) { return null; }
}
module.exports = { isEntryResource, patchEntry, injectBridge, tag, MAX_MOVIE };
