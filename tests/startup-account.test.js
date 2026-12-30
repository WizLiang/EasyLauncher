'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Settings, normalize } = require('../app/src/main/settings');
const { EventEmitter } = require('node:events');
const { choices, selected, findOpen, createLaunch } = require('../app/src/main/startup-account');
const { Accounts } = require('../app/src/main/accounts');
const { OfficialSessions } = require('../app/src/main/official-sessions');

const first = { id:'old-card-a', qq:'12345678', zoneId:'12', zoneName:'12区 测试', windowName:'主号' };
const second = { id:'old-card-b', qq:first.qq, zoneId:'15', zoneName:'15区 练习' };

test('home launch has one opt-in choice, persists across restarts and survives rename and reorder', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-startup-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = path.join(dir, 'settings.json');
  const config = new Settings(file);
  const items = [first, second];
  assert.equal(config.get('startupAccount'), '');
  assert.equal(selected(items, ''), null);
  const [a, b] = choices(items);
  assert.notEqual(a.value, b.value);
  assert.equal(a.label, '12区 · 主号 · 尾号5678');
  assert.equal(b.label, '15区 练习 · 尾号5678');
  config.set('startupAccount', a.value);
  config.set('startupAccount', b.value);
  const reloaded = new Settings(file);
  const renamed = {...second, windowName:'新备注', groupId:'other'};
  assert.equal(selected([renamed, first], reloaded.get('startupAccount')), renamed);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /主号|12345678|old-card-/);
  reloaded.set('startupAccount', '');
  assert.equal(new Settings(file).get('startupAccount'), '');
});

test('home selection never follows recycled ids, an ambiguous role or an invalid card', () => {
  const {value} = choices([first])[0];
  for (const changed of [
    [], [second], [{...first, id:'replacement'}], [{...first, qq:'19999999'}],
    [{...first, zoneId:'33'}], [first, {...second, id:first.id}],
    [first, {...first, qq:'o0012345678', id:'duplicate'}]
  ]) assert.equal(selected(changed, value), null);
  assert.deepEqual(choices([{...first, zoneId:''}, {...second, qq:'not-an-account'}]), []);
  for (const invalid of [true, false, 0, null, [value], {}, first.id, first.qq, 'a'.repeat(63), 'G'.repeat(64)]) {
    assert.throws(() => normalize('startupAccount', invalid), /默认启动账号/);
  }
  assert.equal(selected([first], '0'.repeat(64)), null);
});

test('startup picker never exports credentials, raw card ids or full account numbers', () => {
  const record = {...first, id:first.qq, qqPwd:'private', sessionTicket:{value:'private'},
    heldPartition:'private', browserPartition:'private', legacyLogin:'private'};
  const rows = choices([record]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['label', 'value']);
  assert.doesNotMatch(JSON.stringify(rows), /private|12345678/);
});

test('an unremembered default still requires a login choice and repeated launch focuses its pending tab', () => {
  const accounts = new Accounts({write() {}}, { format:4, accounts:[first, second] });
  const sessions = new OfficialSessions(accounts, () => assert.fail('no browser session should open'), () => {}, () => {});
  const win = {isDestroyed:() => false}, tabId = 'tab-123-1';
  const guests = new Map([[win, new Set()]]);
  const card = selected(accounts.items, choices(accounts.items)[0].value);
  const plan = sessions.prepare(win, tabId, card, card, undefined, 'https://example.invalid/');
  assert.equal(plan.chooseLogin, true);
  assert.equal(sessions.live.size, 0);
  assert.deepEqual(findOpen(card, guests, new Map(), sessions), {win, target:{tabId}});
  assert.equal(findOpen(second, guests, new Map(), sessions), null);
  sessions.cancel(win, tabId);
  assert.equal(findOpen(card, guests, new Map(), sessions), null);
});

test('only the saved choice starts a role, double click reuses the opening window and failed loads may retry', () => {
  const accounts = {items:[first, second]};
  const [a, b] = choices(accounts.items);
  const settings = {get:key => key === 'startupAccount' ? b.value : ''};
  const guests = new Map(), loginContexts = new Map(), calls = [], focused = [];
  const officialSessions = {plans:new Map(), choices:new Map()};
  const {launch, release} = createLaunch({settings, accounts, guests, loginContexts, officialSessions, createGame(key) {
    const win = Object.assign(new EventEmitter(), {
      webContents:new EventEmitter(), isDestroyed:() => false, isMinimized:() => true,
      restore:() => focused.push('restore'), show:() => focused.push('show'), focus:() => focused.push('focus')
    });
    win.webContents.send = (type, payload) => focused.push([type, payload]);
    calls.push({key, win});
    guests.set(win, new Set());
    return win;
  }});
  launch(b.value);
  launch(b.value);
  assert.deepEqual(calls.map(row => row.key), [b.value]);
  assert.deepEqual(focused, ['restore','show','focus']);
  calls[0].win.webContents.emit('did-fail-load');
  launch(b.value);
  assert.equal(calls.length, 2);
  const current = calls[1].win;
  calls[0].win.emit('closed');
  launch(b.value);
  assert.equal(calls.length, 2);
  current.webContents.emit('did-finish-load');
  // game-info was sent, but the renderer has not yet requested its account.
  launch(b.value);
  assert.equal(calls.length, 2);
  release(current, first.id);
  launch(b.value);
  assert.equal(calls.length, 2);
  officialSessions.choices.set(current, new Map([['tab-3-1', {id:second.id, qq:second.qq, zone:second.zoneId}]]));
  release(current, second.id);
  launch(b.value);
  assert.equal(calls.length, 2);
  assert.deepEqual(focused.at(-1), ['focus-account-tab',{tabId:'tab-3-1'}]);
  officialSessions.choices.delete(current);
  const guest = {id:27, isDestroyed:() => false};
  guests.get(current).add(guest);
  loginContexts.set(guest, {qq:second.qq, zone:second.zoneId});
  launch(b.value);
  assert.equal(calls.length, 2);
  assert.deepEqual(focused.at(-1), ['focus-account-tab',{guestId:27}]);
  guests.get(current).delete(guest);
  launch(b.value);
  assert.equal(calls.length, 3);
  // Failed preparation must not leave an empty window permanently reserved.
  release(calls[2].win, second.id);
  launch(b.value);
  assert.equal(calls.length, 4);
  calls[3].win.webContents.emit('render-process-gone');
  launch(b.value);
  assert.equal(calls.length, 5);
  launch(a.value);
  launch('');
  accounts.items = [first];
  launch(b.value);
  assert.deepEqual(calls.slice(5).map(row => row.key), [undefined,undefined,undefined]);
});

test('only a live tab in the exact zone or an in-flight plan can receive focus', () => {
  const win = {isDestroyed:() => false};
  const guest = {id:42, isDestroyed:() => false};
  const guests = new Map([[win, new Set([guest])]]);
  const ctx = {qq:first.qq, zone:first.zoneId};
  const contexts = new Map([[guest, ctx]]);
  const sessions = {plans:new Map(), choices:new Map()};
  const find = (card = first) => findOpen(card, guests, contexts, sessions);
  assert.deepEqual(find(), {win, target:{guestId:42}});
  assert.equal(find(second), null);
  assert.equal(find({...first, qq:'12345000'}), null);
  for (const flag of ['switchingZone','revoked']) {
    contexts.set(guest, {...ctx, [flag]:true});
    assert.equal(find(), null);
  }
  contexts.set(guest, ctx);
  guest.isDestroyed = () => true;
  assert.equal(find(), null);
  sessions.plans.set(win, new Map([['tab-1-1', {ctx}]]));
  assert.deepEqual(find(), {win, target:{tabId:'tab-1-1'}});
  win.isDestroyed = () => true;
  assert.equal(find(), null);
});
