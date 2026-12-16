'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const sourcePath = path.join(__dirname, '../scripts/chat-collapse/EasyChatCollapse.as');
const source = fs.readFileSync(sourcePath, 'utf8');
const bridge = require('../app/src/main/chat-collapse-bridge.json');

function loadVisibility() {
  const readFileSync = fs.readFileSync;
  const load = Module._load;
  const resolved = require.resolve('../app/src/main/visibility-swf');
  try {
    fs.readFileSync = function (file, ...args) {
      if (String(file).endsWith('.abc')) return Buffer.alloc(0);
      return readFileSync.call(this, file, ...args);
    };
    Module._load = function (request, parent, isMain) {
      if (request === './team-rounds-bridge') return { fixedRoundBridge: value => value };
      return load.call(this, request, parent, isMain);
    };
    delete require.cache[resolved];
    return require(resolved);
  } finally {
    fs.readFileSync = readFileSync;
    Module._load = load;
  }
}
const { injectBridge } = loadVisibility();

function tag(code, payload) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE((code << 6) | 63);
  header.writeUInt32LE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

function abc(name) {
  return tag(82, Buffer.concat([Buffer.alloc(4), Buffer.from(name + '\0'), Buffer.from('fixture')]));
}

function movie(tags = []) {
  const attributes = Buffer.alloc(4);
  attributes.writeUInt32LE(8);
  const body = Buffer.concat([Buffer.alloc(5), tag(69, attributes), ...tags, Buffer.alloc(2)]);
  const header = Buffer.alloc(8);
  header.write('FWS');
  header.writeUInt32LE(body.length + 8, 4);
  return Buffer.concat([header, body]);
}

function occurrences(movie, marker) {
  const body = movie.subarray(8);
  const value = Buffer.from(marker + '\0');
  let count = 0, index = 0;
  while ((index = body.indexOf(value, index)) >= 0) { count++; index += value.length; }
  return count;
}

test('compiled chat bridge tracks the reviewed AS source', () => {
  const digest = crypto.createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex');
  assert.equal(bridge.source, digest);
  const abc = Buffer.from(bridge.abc, 'base64');
  for (const marker of ['install', 'LayoutManager', 'getItemByItemName', 'chatView', 'hideInputBarBtn']) {
    assert.ok(abc.includes(Buffer.from(marker)), marker);
  }
});

test('an unstaged or uninitialized chat view remains eligible for retry', () => {
  const queue = source.match(/private static function queue[\s\S]*?\n        }/)[0];
  const collapse = source.match(/private static function collapse[\s\S]*?\n        }/)[0];
  assert.doesNotMatch(queue, /seen\[view\]\s*=\s*true/);
  assert.match(collapse, /if \(seen\[view\] \|\| !view\.stage\) return;/);
  assert.match(collapse, /if \(!button\) return;/);
  assert.ok(collapse.indexOf('button.dispatchEvent') < collapse.indexOf('seen[view] = true'));
});

test('one instance is not collapsed again after manual expansion or a layer change', () => {
  const queue = source.match(/private static function queue[\s\S]*?\n        }/)[0];
  assert.match(source, /seen:Dictionary = new Dictionary\(true\)/);
  assert.match(queue, /if \(seen\[view\]\) return;/);
  assert.match(source, /if \(button\.visible\) button\.dispatchEvent/);
  // Dictionary keys are the view objects, so a later ChatView instance is independent.
  assert.match(source, /manager\["getItemByItemName"\]\("chatView"\)/);
});

test('legacy visibility-only movies receive the missing chat and combat power ABCs', () => {
  const legacy = movie([abc('EasyLauncher.visibility')]);
  const patched = injectBridge(legacy);
  assert.equal(occurrences(patched, 'EasyLauncher.visibility'), 1);
  assert.equal(occurrences(patched, 'EasyLauncher.combatPower'), 1);
  assert.equal(occurrences(patched, 'EasyLauncher.chatCollapse'), 1);
  assert.equal(occurrences(patched, 'EasyLauncher.fairy'), 0);
  assert.equal(injectBridge(patched), patched);
});

test('fresh and fully patched movies never receive a duplicate chat ABC', () => {
  const patched = injectBridge(movie([abc('game.entry')]));
  assert.equal(occurrences(patched, 'EasyLauncher.visibility'), 1);
  assert.equal(occurrences(patched, 'EasyLauncher.combatPower'), 1);
  assert.equal(occurrences(patched, 'EasyLauncher.chatCollapse'), 1);
  assert.equal(injectBridge(patched), patched);
  const chatOnly = injectBridge(movie([abc('EasyLauncher.chatCollapse')]));
  assert.equal(occurrences(chatOnly, 'EasyLauncher.chatCollapse'), 1);
  assert.equal(occurrences(chatOnly, 'EasyLauncher.visibility'), 1);
});

test('partially patched entries preserve existing bridges and add only missing ones', () => {
  for (const existing of ['EasyLauncher.chatCollapse', 'EasyLauncher.combatPower']) {
    const patched = injectBridge(movie([abc('EasyLauncher.visibility'), abc(existing)]));
    for (const name of ['EasyLauncher.visibility', 'EasyLauncher.chatCollapse', 'EasyLauncher.combatPower']) {
      assert.equal(occurrences(patched, name), 1, name);
    }
    assert.equal(occurrences(patched, 'EasyLauncher.fairy'), 0);
    assert.equal(injectBridge(patched), patched);
  }
});

test('older patched movies receive the priority adapter exactly once',()=>{
  const existing=['visibility','chatCollapse','combatPower','awaken','breakAttrs'];
  for(const names of [existing,['priority'],[]]){
    const patched=injectBridge(movie([...names.map(name=>abc('EasyLauncher.'+name)),abc('game.entry')]));
    for(const name of [...existing,'priority'])assert.equal(occurrences(patched,'EasyLauncher.'+name),1);
    assert.deepEqual(injectBridge(patched),patched);
  }
});
