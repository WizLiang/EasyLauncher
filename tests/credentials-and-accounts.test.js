'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUin, gameLocation, isSelection, isQQGameHall } = require('../app/src/main/credentials');
const { Accounts } = require('../app/src/main/accounts');
const { Vault } = require('../app/src/main/vault');
const { OfficialSessions } = require('../app/src/main/official-sessions');
const { listAccountPartitions, clearRestoredGameSessions } = require('../app/src/main/game-partitions');
const { attachLoginMemory, OFFICIAL } = require('../app/src/main/game-runtime');
const DAY = 86400;
const qq = '123456789';
const group = { id: 'g', name: '日常组' };
const card = { id: 'a', qq, zoneId: '1', groupId: 'g', windowName: '角色备注' };

function buildOfficial7DayTicket(qq, zone, now, suffix) {
  return { url: 'https://game.huoying.qq.com/main.html?sServerID=' + zone, skey: 'TEST_' + suffix,
    cookies: [{ name: 'access_token', value: 'TEST_' + suffix, expirationDate: now + 7 * DAY }], savedAt: now };
}
function memory(initial = []) {
  let data = initial;
  return { read: () => structuredClone(data), write: next => { data = structuredClone(next); } };
}
function fixture(saved = [], disk = []) {
  const vault = memory(saved);
  const accounts = new Accounts(vault, saved, disk);
  const profiles = new Map(), erased = [];
  function fromPartition(name) {
    if (!profiles.has(name)) profiles.set(name, { async clearStorageData() { erased.push(name); }, async clearCache() {} });
    return profiles.get(name);
  }
  const sessions = new OfficialSessions(accounts, fromPartition, () => {}, () => {});
  let counter = 0;
  function open(mode, role, owner = {}, resetRole) {
    const plan = sessions.prepare(owner, 'tab-1000-' + (++counter), role, role, mode, OFFICIAL);
    assert.ok(sessions.authorize(owner, plan.partition, plan.url));
    assert.equal(sessions.authorize(owner, plan.partition, plan.url), false);
    return { plan, ctx: sessions.attach(owner, fromPartition(plan.partition), resetRole) };
  }
  return { accounts, sessions, vault, erased, profiles, fromPartition, open };
}
test('editing a legacy card preserves its original password key and remembered session', async () => {
  const legacyQq = '0' + qq;
  const f = fixture({ format:4, accounts:[{...card, qq:legacyQq}], groups:[group], passwords:{[legacyQq]:'manual'} });
  const tab = f.open('remember', f.accounts.find(card.id));
  assert.ok(f.sessions.confirm(tab.ctx, qq, '1', '一区'));
  await f.sessions.release(tab.ctx);
  f.accounts.save({id:card.id, windowName:'新备注'});
  const restart = fixture(f.vault.read(), [tab.plan.partition]);
  assert.equal(restart.accounts.find(card.id).browserPartition, tab.plan.partition);
  assert.equal(restart.accounts.pick(card.id).qqPwd, 'manual');
  restart.accounts.save({id:card.id, qq, password:'edited'});
  assert.deepEqual(restart.accounts.passwords, {[legacyQq]:'edited'});
  restart.accounts.save({id:card.id, zoneId:'2'});
  assert.equal(restart.accounts.find(card.id).browserPartition, undefined);
});

test('forgetting a shared role stops the other tab’s gift timer without navigation', async () => {
  const { PlayerVisibility } = require('../app/src/main/player-visibility');
  const { OnlineGifts } = require('../app/src/main/online-gifts');
  const f = fixture(), first = f.open('remember', card);
  f.sessions.confirm(first.ctx, qq, '1', '一区');
  const role = f.accounts.findZone(qq, '1');
  const controller = Object.create(PlayerVisibility.prototype);
  controller.readyContexts = new Set([1]);
  controller.revision = 0;
  controller.onlineGifts = new OnlineGifts({}, () => [], () => {});
  for (const key of ['festivalGifts','fairyActivity','sealedNinja','teamDungeon','abundance','ninjaQuiz',
    'survival','rankedBattle','arena','befall','wanted','escort','weekendPursuit','trusteeship','dailyQueue','meowQuiz']) {
    controller[key] = {stop() {}};
  }
  controller.onlineGiftsEnabled = () => true;
  controller.festivalGiftsEnabled = controller.fairyActivityEnabled = () => false;
  controller.startPolling = () => {};
  const reset = () => controller.resetRole();
  const second = f.open(undefined, role, {}, reset);
  let stopTargets, failures = 0;
  controller.log = () => { failures++; };
  controller.contents = {isDestroyed: () => false};
  controller.trusteeship.stop = async () => { throw Error('detached'); };
  controller.teamDungeon.stop = () => { stopTargets = [...controller.readyContexts]; };
  controller.confirmLogin();
  try {
    assert.ok(controller.onlineGifts.timer);
    f.sessions.forget(role, false);
    assert.equal(controller.onlineGifts.timer, null);
    assert.equal(controller.onlineGifts.active, false);
    assert.equal(controller.loginConfirmed, false);
    assert.deepEqual(stopTargets, [1]);
    assert.equal(controller.readyContexts.size, 0);
    await Promise.resolve();
    assert.equal(failures, 1);
    controller.readyContexts.add(2);
    assert.ok(controller.hasPlayerModel());
    assert.equal(controller.hasAuthenticatedPlayer(), false);
    assert.equal(f.sessions.confirm(second.ctx, qq, '1', '一区', () => controller.confirmLogin()), false);
  } finally {
    controller.onlineGifts.stop();
    await f.sessions.release(second.ctx, reset);
    await f.sessions.release(first.ctx);
  }
});

test('normalizeUin strips leading o and zeros for valid QQ numbers', () => {
  assert.equal(normalizeUin('o01749460483'), '1749460483');
  assert.equal(normalizeUin(' 0012345 '), '12345');
  assert.equal(normalizeUin('1234'), '');
  assert.equal(normalizeUin('abc'), '');
});

test('URL validators recognize official selection, QQ Game Hall, and game main URLs', () => {
  const loc = gameLocation('https://game.huoying.qq.com/main.html?sFrom=qqgame&sServerID=128');
  assert.ok(loc);
  assert.equal(loc.zone, '128');
  assert.equal(gameLocation('http://game.huoying.qq.com/main.html?sServerID=128'), null);

  assert.equal(isSelection('https://huoying.qq.com/server/website/'), true);
  assert.equal(isSelection('https://huoying.qq.com/webgame_login/qqgame/index.html'), true);
  assert.equal(isSelection('https://evil.example.com/server/website/'), false);

  assert.equal(isQQGameHall('https://minigame.qq.com/plat/social_hall/app_frame/?appid=10190'), true);
  assert.equal(isQQGameHall('https://minigame.qq.com/plat/social_hall/app_frame/?appid=99999'), false);
});


test('all supported account formats drop reusable QR tickets, preserve roles and manually entered passwords', () => {
  const secret = 'TEST_SCAN_SECRET';
  const base = { ...card, lastZoneId: '2', credentials: {
    1: { zone_name: '一区', token: secret }, 2: { zone_name: '二区', cookie: secret }
  }, qqPwd: 'MANUAL_ONLY', directLogin: { skey: secret }, ticket: secret };
  for (const format of [1, 2, 3, 4]) {
    const saved = format === 1 ? [base] : { format, groups: [group], accounts: [base],
      qqLogins: { [qq]: { cookies: [secret] } }, passwords: { [qq]: 'MANUAL_ONLY' },
      logins: { [qq]: secret }, sessionHistory: { [qq]: { [secret]: {} } } };
    const f = fixture(saved);
    const roles = f.accounts.all();
    assert.deepEqual(roles.map(a => [a.zoneId, a.zoneName, a.windowName, a.qqPwd]),
      [['2', '二区', '角色备注', 'MANUAL_ONLY'], ['1', '一区', '角色备注', 'MANUAL_ONLY']]);
    assert.equal(roles[0].id, card.id);
    if (format !== 1) assert.deepEqual(f.accounts.groups, [group]);
    const output = f.vault.read();
    assert.doesNotMatch(JSON.stringify(output), /TEST_SCAN_SECRET|sessionHistory|qqLogins|directLogin|credentials|savedAt/);
    const restart = new Accounts({ read: () => output, write: () => assert.fail('repeat migration') });
    assert.deepEqual(restart.all(), roles);
    restart.vault = f.vault;
    restart.save({ id: card.id, password: 'MANUAL_EDIT' });
    assert.ok(restart.all().every(a => a.qqPwd === 'MANUAL_EDIT'));
    restart.save({ id: card.id, password: '' });
    assert.ok(restart.all().every(a => a.qqPwd === ''));
  }
});

test('migration clears all legacy QQ profiles once, irrespective of old deadlines and protected zones', async () => {
  const p = z => 'persist:qq-' + qq + '-zone-' + z;
  const input = { format: 4, groups: [group], accounts: [1, 2, 3].map(n => ({ ...card, id: String(n), zoneId: String(n) })),
    qqLogins: { [qq]: { savedAt: 1, protectedZones: ['1'] } }, pendingClears: [qq],
    partitionDeadlines: { [p(1)]: 100, [p(2)]: 0, [p(3)]: Date.now() / 1000 + DAY } };
  const legacy = [p(1), p(2), p(3), p('default')];
  const f = fixture(input, legacy);
  await f.sessions.drain();
  assert.deepEqual(f.erased.sort(), legacy);
  assert.equal(f.accounts.pick('1').deviceRemembered, false);
  assert.equal(f.accounts.pick('2').deviceRemembered, false);
  assert.deepEqual(f.vault.read().pendingPartitions, []);
  const cleaned = fixture(f.vault.read(), legacy);
  await cleaned.sessions.drain();
  assert.deepEqual(cleaned.erased, []);
  const other = fixture({ ...input, pendingClears: [], qqLogins: {}, partitionDeadlines: { [p(2)]: 1 } }, [p(2)]);
  assert.equal(other.accounts.pick('2').deviceRemembered, false);
  assert.deepEqual(other.accounts.pendingPartitions, [p(2)]);
  const oldCard = other.accounts.find('2');
  assert.deepEqual(other.sessions.prepare({}, 'tab-2-2', oldCard, oldCard, undefined, OFFICIAL), {chooseLogin: true});
  const remembered = other.open('remember', oldCard);
  assert.notEqual(remembered.plan.partition, p(2));
  assert.equal(remembered.plan.url, OFFICIAL);
  assert.ok(other.sessions.confirm(remembered.ctx, qq, '2', '二区'));
  await other.sessions.release(remembered.ctx);
  const restarted = fixture(other.vault.read(), [p(2), remembered.plan.partition]);
  assert.equal(restarted.accounts.find('2').browserPartition, remembered.plan.partition);
  const oldPreview = fixture({format:4, nativeSessions:1, accounts:[{...card, browserPartition:p(1)}]}, [p(1)]);
  assert.equal(oldPreview.accounts.pick(card.id).deviceRemembered, false);
  assert.deepEqual(oldPreview.accounts.pendingPartitions, [p(1)]);
});

test('temporary tabs are isolated, always open, preserve card data and never persist their browser partition', async () => {
  const f = fixture();
  const a = f.open('temporary'), b = f.open('temporary');
  assert.notEqual(a.plan.partition, b.plan.partition);
  assert.ok(!a.plan.partition.startsWith('persist:'));
  assert.ok(f.sessions.confirm(a.ctx, qq, '1', '一区'));
  const role = f.accounts.items[0];
  f.accounts.save({ id: role.id, password: 'MANUAL_ONLY' });
  assert.equal(f.accounts.pick(role.id).deviceRemembered, false);
  assert.deepEqual(f.sessions.prepare({}, 'tab-300-1', role, role, undefined, OFFICIAL), { chooseLogin: true });
  assert.doesNotMatch(JSON.stringify(f.vault.read()), /guest-|persist:/);
  await f.sessions.release(a.ctx);
  assert.deepEqual(f.erased, [a.plan.partition]);
  assert.equal(f.accounts.pick(role.id).qqPwd, 'MANUAL_ONLY');
});

test('remembered role survives restart, has its own partition, and clearing waits for last tab', async () => {
  const f = fixture();
  const a = f.open('remember');
  assert.ok(f.sessions.confirm(a.ctx, qq, '1', '一区'));
  f.accounts.save({ id: f.accounts.items[0].id, password: 'MANUAL_ONLY' });
  const b = f.open('remember');
  assert.ok(f.sessions.confirm(b.ctx, qq, '2', '二区'));
  assert.notEqual(a.plan.partition, b.plan.partition);
  await f.sessions.release(a.ctx);
  await f.sessions.release(b.ctx);
  const restart = fixture(f.vault.read(), [a.plan.partition, b.plan.partition]);
  const role = restart.accounts.findZone(qq, '1');
  const first = restart.open(undefined, role), second = restart.open(undefined, role);
  assert.equal(first.plan.partition, a.plan.partition);
  assert.equal(second.plan.partition, a.plan.partition);
  assert.equal(gameLocation(first.plan.url).zone, '1');
  restart.sessions.forget(role, false);
  assert.equal(restart.sessions.confirm(first.ctx, qq, '1', '一区'), false);
  await restart.sessions.drain();
  restart.sessions.release(first.ctx);
  assert.deepEqual(restart.erased, []);
  restart.sessions.release(second.ctx);
  await restart.sessions.drain();
  assert.deepEqual(restart.erased, [a.plan.partition]);
  assert.equal(restart.accounts.pick(role.id).qqPwd, 'MANUAL_ONLY');
  assert.equal(restart.accounts.findZone(qq, '2').browserPartition, b.plan.partition);
});

test('wrong identity, pending tabs and failed clearing cannot resurrect a forgotten login', async () => {
  const f = fixture();
  const a = f.open('remember');
  f.sessions.confirm(a.ctx, qq, '1', '一区');
  const guest = f.open('remember');
  const old = f.accounts.findZone(qq, '1');
  assert.equal(f.sessions.confirm(a.ctx, '987654321', '1', '一区'), false);
  assert.equal(f.accounts.items.length, 1);
  assert.equal(f.accounts.pick(old.id).deviceRemembered, false);
  f.sessions.forget(old, true);
  assert.equal(f.sessions.confirm(guest.ctx, qq, '1', '一区'), false);
  assert.equal(f.accounts.items.length, 0);
  f.fromPartition(a.plan.partition).clearStorageData = async () => { throw Error('interrupted'); };
  f.sessions.release(a.ctx);
  f.sessions.release(guest.ctx);
  await f.sessions.drain();
  assert.deepEqual(f.accounts.pendingPartitions, [a.plan.partition]);
  clearTimeout(f.sessions.retry);
  const restart = fixture(f.vault.read(), [a.plan.partition]);
  await restart.sessions.drain();
  assert.deepEqual(restart.erased, [a.plan.partition]);
});

test('cancelled or crashed remember choice is cleaned while unauthorized guests cannot attach', async () => {
  const f = fixture();
  const owner = {};
  const plan = f.sessions.prepare(owner, 'tab-100-1', null, null, 'remember', OFFICIAL);
  assert.equal(f.sessions.authorize({}, plan.partition, plan.url), false);
  assert.equal(f.sessions.authorize(owner, plan.partition, 'https://example.invalid'), false);
  assert.equal(f.sessions.attach(owner, f.fromPartition(plan.partition)), null);
  const crashed = fixture(f.vault.read(), [plan.partition]);
  await crashed.sessions.drain();
  assert.deepEqual(crashed.erased, [plan.partition]);
  f.sessions.cancel(owner, 'tab-100-1');
  await f.sessions.drain();
  assert.deepEqual(f.erased, [plan.partition]);
});

test('a mismatched remembered profile stays unavailable through a failed unlink and release', async () => {
  const f = fixture();
  const tab = f.open('remember');
  f.sessions.confirm(tab.ctx, qq, '1', '一区');
  const role = f.accounts.findZone(qq, '1'), write = f.vault.write;
  f.vault.write = () => { throw Error('disk full'); };
  assert.equal(f.sessions.confirm(tab.ctx, '987654321', '1', '一区'), false);
  assert.equal(tab.ctx.revoked, true);
  assert.ok(f.sessions.pendingUnlinks.has(tab.plan.partition));
  assert.deepEqual(f.sessions.prepare({}, 'tab-300-1', role, role, undefined, OFFICIAL), {chooseLogin:true});
  await f.sessions.release(tab.ctx);
  assert.ok(f.erased.includes(tab.plan.partition));
  assert.deepEqual(f.sessions.prepare({}, 'tab-300-2', role, role, undefined, OFFICIAL), {chooseLogin:true});
  f.vault.write = write;
  await f.sessions.drain();
  assert.equal(f.sessions.pendingUnlinks.size, 0);
  assert.equal(f.accounts.pick(role.id).deviceRemembered, false);
  clearTimeout(f.sessions.retry);
});

test('failed unlink followed by process loss cannot restore the wrong profile or affect a cleanly closed role', async () => {
  const f = fixture();
  const first = f.open('remember'), other = f.open('remember');
  f.sessions.confirm(first.ctx, qq, '1', '一区');
  f.sessions.confirm(other.ctx, qq, '2', '二区');
  await f.sessions.release(other.ctx);
  await f.sessions.release(first.ctx);
  const reopened = f.open(undefined, f.accounts.findZone(qq, '1'));
  f.vault.write = () => { throw Error('disk full'); };
  assert.equal(f.sessions.confirm(reopened.ctx, '987654321', '1', '一区'), false);
  const restart = fixture(f.vault.read(), [first.plan.partition, other.plan.partition]);
  assert.equal(restart.accounts.findZone(qq, '1').browserPartition, undefined);
  assert.equal(restart.accounts.findZone(qq, '2').browserPartition, other.plan.partition);
  await restart.sessions.drain();
  assert.deepEqual(restart.erased, [first.plan.partition]);
  clearTimeout(f.sessions.retry);
});

test('a late zone lookup cannot recreate a deleted role, while a new login after forget or delete can', () => {
  const f = fixture();
  for (const zone of ['1', '2']) f.sessions.confirm(f.open('remember').ctx, qq, zone, zone);
  const source = f.accounts.findZone(qq, '1'), target = f.accounts.findZone(qq, '2');
  const beforeForget = f.sessions.serial;
  f.sessions.forget(target, false);
  assert.throws(() => f.sessions.prepare({}, 'tab-200-1', source, target, 'remember', OFFICIAL, beforeForget), /已变更/);
  const fresh = f.open('remember', f.accounts.find(target.id));
  assert.ok(f.sessions.confirm(fresh.ctx, qq, '2', '二区'));
  const beforeRemoval = f.sessions.serial;
  f.sessions.forget(f.accounts.find(target.id), true);
  for (const mode of [undefined, 'remember', 'temporary']) {
    assert.throws(() => f.sessions.prepare({}, 'tab-200-1', source, target, mode, OFFICIAL, beforeRemoval), /已变更/);
  }
  assert.equal(f.accounts.findZone(qq, '2'), undefined);
  const newTab = f.open('remember');
  assert.ok(f.sessions.confirm(newTab.ctx, qq, '2', '二区'));
  assert.notEqual(f.accounts.findZone(qq, '2').id, target.id);
});

test('revocation resets every attached tab sharing the profile and waits for the last tab before erasing', async () => {
  for (const cause of ['mismatch', 'forget', 'delete']) {
    const f = fixture(), resets = [];
    const tab = id => () => resets.push(id);
    const one = tab(1), two = tab(2), closed = tab(3);
    const first = f.open('remember', card, {}, one);
    f.sessions.confirm(first.ctx, qq, '1', '一区');
    const role = f.accounts.findZone(qq, '1');
    const second = f.open(undefined, role, {}, two), third = f.open(undefined, role, {}, closed);
    f.open('remember', undefined, {}, tab(4));
    f.sessions.release(third.ctx, closed);
    if (cause === 'mismatch') assert.equal(f.sessions.confirm(first.ctx, '987654321', '1', '一区'), false);
    else f.sessions.forget(role, cause === 'delete');
    assert.deepEqual(resets, [1, 2]);
    assert.equal(f.sessions.confirm(second.ctx, qq, '1', '一区'), false);
    await f.sessions.release(second.ctx, two);
    assert.deepEqual(f.erased, []);
    await f.sessions.release(first.ctx, one);
    assert.deepEqual(f.erased, [first.plan.partition]);
  }
});

test('forgetting a device preserves the independent temporary tab, but deleting the card revokes it', async () => {
  const f = fixture();
  const saved = f.open('remember', card);
  f.sessions.confirm(saved.ctx, qq, '1', '一区');
  const role = f.accounts.findZone(qq, '1'), temp = f.open('temporary', role), pending = f.open('remember');
  assert.ok(f.sessions.confirm(temp.ctx, qq, '1', '一区'));
  f.sessions.forget(role, false);
  assert.ok(f.sessions.confirm(temp.ctx, qq, '1', '一区'));
  assert.equal(f.sessions.confirm(pending.ctx, qq, '1', '一区'), false);
  f.sessions.forget(f.accounts.findZone(qq, '1'), true);
  assert.equal(f.sessions.confirm(temp.ctx, qq, '1', '一区'), false);
  assert.equal(f.accounts.items.length, 0);
  await Promise.all([saved, temp, pending].map(({ctx}) => f.sessions.release(ctx)));
});

test('a remembered partition stays queued until its HTTP cache clears as well', async () => {
  const f = fixture();
  const tab = f.open('remember');
  f.sessions.confirm(tab.ctx, qq, '1', '一区');
  let tries = 0;
  f.fromPartition(tab.plan.partition).clearCache = async () => { if (++tries === 1) throw Error('busy'); };
  f.sessions.forget(f.accounts.findZone(qq, '1'), false);
  await f.sessions.release(tab.ctx);
  assert.deepEqual(f.accounts.pendingPartitions, [tab.plan.partition]);
  await f.sessions.drain();
  assert.deepEqual(f.accounts.pendingPartitions, []);
  assert.equal(tries, 2);
  clearTimeout(f.sessions.retry);
});

test('storage write failure leaves the prior account and password intact', () => {
  const f = fixture({ format: 4, accounts: [card], passwords: { [qq]: 'MANUAL' }, groups: [group] });
  const original = f.accounts.all();
  f.vault.write = () => { throw Error('disk full'); };
  assert.throws(() => f.accounts.save({ id: card.id, password: 'changed' }), /disk full/);
  assert.deepEqual(f.accounts.all(), original);
});

test('identity lookup requests only a named identifier at the official game origin and never a scan ticket', async () => {
  const guest = new EventEmitter();
  guest.isDestroyed = () => false;
  const requests = [];
  guest.session = { cookies: { async get(query) {
    requests.push(query);
    assert.equal(query.url, 'https://game.huoying.qq.com/');
    if (query.name === 'uin') return [];
    assert.equal(query.name, 'p_uin');
    return [{ name: 'p_uin', domain: '.qq.com', value: 'o0' + qq }];
  } } };
  const roles = [];
  const completed = new Promise((resolve, reject) => {
    attachLoginMemory(guest, (uin, zone, name, matched) => { assert.equal(typeof matched, 'function'); roles.push([uin, zone, name]); return true; }, reject,
      { confirmLogin: async () => true, delay: 0, maxAttempts: 1, onLoginSaved: resolve });
  });
  guest.emit('did-navigate', {}, 'https://game.huoying.qq.com/main.html?sServerID=1&sServerName=one');
  await completed;
  assert.equal(requests.length, 2);
  assert.deepEqual(roles, [[qq, '1', 'one']]);
});

test('an explicit temporary choice stays isolated after another tab remembers the same card', async () => {
  const f = fixture();
  const first = f.open('remember', card);
  assert.ok(f.sessions.confirm(first.ctx, qq, '1', '一区'));
  const saved = f.accounts.findZone(qq, '1');
  const second = f.open('temporary', saved);
  assert.match(second.plan.partition, /^guest-/);
  assert.equal(second.plan.url, OFFICIAL);
  assert.notEqual(first.plan.partition, second.plan.partition);
  await f.sessions.release(second.ctx);
  assert.deepEqual(f.erased, [second.plan.partition]);
  assert.equal(f.accounts.findZone(qq, '1').browserPartition, first.plan.partition);
});

test('temporary cleanup retries a failed cache clear without persisting its partition', async () => {
  const f = fixture();
  const {plan,ctx} = f.open('temporary');
  let tries = 0;
  f.fromPartition(plan.partition).clearCache = async () => { if (++tries === 1) throw Error('busy'); };
  await f.sessions.release(ctx);
  assert.ok(f.sessions.pendingTemporary.has(plan.partition));
  assert.deepEqual(f.accounts.pendingPartitions, []);
  await Promise.all([f.sessions.drain(), f.sessions.drain()]);
  assert.equal(tries, 2);
  assert.equal(f.sessions.pendingTemporary.size, 0);
  clearTimeout(f.sessions.retry);
});

test('forget schedules cleanup even if publishing fails, and only after unlink commits', async () => {
  const f = fixture();
  const {plan,ctx} = f.open('remember');
  f.sessions.confirm(ctx, qq, '1', '一区');
  await f.sessions.release(ctx);
  const role = f.accounts.findZone(qq, '1'), write = f.vault.write;
  f.vault.write = () => { throw Error('disk full'); };
  assert.throws(() => f.sessions.forget(role, false), /disk full/);
  assert.equal(f.accounts.findZone(qq, '1').browserPartition, plan.partition);
  assert.deepEqual(f.erased, []);
  f.vault.write = write;
  f.sessions.changed = () => { throw Error('catalog unavailable'); };
  assert.throws(() => f.sessions.forget(role, false), /catalog unavailable/);
  await f.sessions.drain();
  assert.deepEqual(f.erased, [plan.partition]);
});

test('a blank temporary tab follows its current role while a card tab stays bound to its zone', () => {
  const f = fixture(), blank = f.open('temporary');
  assert.ok(f.sessions.confirm(blank.ctx, qq, '1', '一区'));
  assert.ok(f.sessions.confirm(blank.ctx, qq, '2', '二区'));
  assert.equal(blank.ctx.zone, '2');
  assert.ok(f.accounts.findZone(qq, '2'));
  assert.ok(!f.accounts.items.some(account => account.browserPartition));
  const bound = f.open('temporary', f.accounts.findZone(qq, '1'));
  assert.equal(f.sessions.confirm(bound.ctx, qq, '2', '二区'), false);
});

test('cancelling a crashed host releases its unclaimed plans and preserves another host', async () => {
  const f = fixture(), first = {}, other = {};
  const abandoned = f.sessions.prepare(first, 'tab-200-1', null, null, 'remember', OFFICIAL);
  const started = f.sessions.prepare(first, 'tab-200-2', null, null, 'temporary', OFFICIAL);
  const keep = f.sessions.prepare(other, 'tab-200-1', null, null, 'temporary', OFFICIAL);
  f.sessions.authorize(first, started.partition, started.url);
  f.sessions.cancel(first);
  await f.sessions.drain();
  assert.deepEqual(new Set(f.erased), new Set([abandoned.partition, started.partition]));
  assert.equal(f.sessions.attach(first, f.fromPartition(started.partition)), null);
  assert.ok(f.sessions.authorize(other, keep.partition, keep.url));
});

test('a verified role is usable once while a failed account write retries', {timeout:2000}, async () => {
  const f = fixture(), tab = f.open('remember');
  const original = f.vault.write;
  let writes = 0, notifications = 0, clears = 0;
  f.vault.write = data => { if (++writes === 1) throw Error('busy'); original(data); };
  const guest = new EventEmitter();
  guest.isDestroyed = () => false;
  guest.session = { cookies: { async get({name}) { return [{name, domain:'.qq.com', value:qq}]; } } };
  const done = new Promise(resolve => {
    attachLoginMemory(guest, (...args) => f.sessions.confirm(tab.ctx, ...args), () => {}, {
      confirmLogin: () => true, delay:0, retryDelay:1, maxAttempts:4,
      onAuthenticated: () => {
        notifications++;
        assert.equal(f.accounts.findZone(qq, '1')?.browserPartition, undefined);
      },
      onRoleReset: () => { clears++; },
      onLoginSaved: resolve
    });
  });
  const url = 'https://game.huoying.qq.com/main.html?sServerID=1';
  guest.emit('did-frame-navigate', {}, url, 200, 'OK', false, 3, 5);
  await done;
  assert.equal(notifications, 1);
  assert.equal(writes, 2);
  assert.equal(f.accounts.findZone(qq, '1').browserPartition, tab.ctx.partition);
  guest.emit('did-start-navigation', {}, OFFICIAL, false, false, 3, 6);
  assert.equal(clears, 0);
  guest.emit('did-start-navigation', {}, OFFICIAL, false, false, 3, 5);
  assert.equal(clears, 1);
  guest.emit('destroyed');
});

test('profile migration enumerates only supported game directories', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-partitions-'));
  try {
    assert.deepEqual(await listAccountPartitions(root), []);
    const dir = path.join(root, 'Partitions');
    const names = ['qq-123456789-zone-1', 'official-' + 'a'.repeat(32), 'other'];
    for (const name of names) fs.mkdirSync(path.join(dir, name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'qq-999999-zone-1'), '');
    assert.deepEqual((await listAccountPartitions(root)).sort(), names.slice(0, 2).map(n => 'persist:' + n).sort());
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('migration backups retain encrypted recovery metadata but no reusable credentials or passwords', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-backup-'));
  try {
    const file = path.join(dir, 'accounts.enc');
    const protect = input => input; // Test-only substitute for Windows DPAPI.
    const vault = new Vault(file, protect);
    const now = 1_800_000_000;
    const qq = '123456789';
    const original = { format: 3, accounts: [
      { id: 'a', qq, zoneId: 1, groupId: 'g', windowName: '角色', qqPwd: 'SYNTHETIC_PASSWORD',
        directLogin: { ...buildOfficial7DayTicket(qq, '1', now, 'BACKUP_SECRET'), savedAt: now } },
      { id: 'b', qq, lastZoneId: '3', groupId: 'g', credentials: {
        '2': { zone_id: 2, zone_name: '二区', access_token: 'SYNTHETIC_TOKEN' },
        '3': { zone_id: '3', zone_name: '三区', cookies: [{ value: 'SYNTHETIC_COOKIE' }] }
      } }
    ], passwords: { [qq]: 'SYNTHETIC_PASSWORD' }, groups: [{ id: 'g', name: '分组' }] };
    vault.write(original);
    const originalBytes = fs.readFileSync(file);
    vault.backup('shared-qq-logins');
    assert.deepEqual(fs.readFileSync(file), originalBytes);
    const backupName = fs.readdirSync(dir).find(name => name.endsWith('.bak'));
    const envelope = vault.readEncrypted(path.join(dir, backupName));
    assert.equal(envelope.format, 'account-migration-backup');
    const backup = envelope.data;
    const serialized = JSON.stringify(backup);
    assert.doesNotMatch(serialized, /SYNTHETIC_|BACKUP_SECRET|directLogin|qqPwd/);
    assert.deepEqual(backup.groups, original.groups);
    assert.equal(backup.accounts[0].zoneId, '1');
    assert.equal(backup.accounts[0].windowName, '角色');
    assert.deepEqual(backup.accounts[1].credentials, {
      '2': { zone_id: '2', zone_name: '二区' }, '3': { zone_id: '3', zone_name: '三区' }
    });
    const accounts = new Accounts(vault);
    assert.equal(accounts.view(accounts.items[0]).qqPwd, 'SYNTHETIC_PASSWORD');
    assert.doesNotMatch(JSON.stringify(vault.read()), /BACKUP_SECRET|directLogin|SYNTHETIC_COOKIE/);
    const restoredFile = path.join(dir, 'restored.enc');
    fs.copyFileSync(path.join(dir, backupName), restoredFile);
    fs.copyFileSync(vault.keyFile, restoredFile + '.key');
    const restoredVault = new Vault(restoredFile, protect);
    const saved = await restoredVault.readForStartup(() => clearRestoredGameSessions(dir, () => assert.fail('empty profile')));
    const restored = new Accounts(restoredVault, saved);
    assert.deepEqual(restored.items.map(card => card.zoneId), ['1', '3', '2']);
    assert.deepEqual(restored.groups, original.groups);
    assert.equal(restored.all().some(card => card.deviceRemembered), false);
    assert.deepEqual(restored.passwords, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('startup backup sanitizer rewrites only recognized encrypted migration files and reports failures', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-backup-sanitize-'));
  try {
    const file = path.join(dir, 'accounts.enc');
    const vault = new Vault(file, input => input);
    const qq = '123456789';
    const data = { format: 4, accounts: [{ id: 'a', qq, zoneId: '1' }],
      groups: [{ id: 'default', name: '默认分组' }],
      passwords: { [qq]: 'SYNTHETIC_PASSWORD' }, qqLogins: { [qq]: { skey: 'SYNTHETIC_TICKET' } } };
    vault.write(data);
    const mainBytes = fs.readFileSync(file);
    const legacy = file + '.before-browser-environments-1234abcd.bak';
    const corrupt = file + '.before-shared-qq-logins-abcdef12.bak';
    const unrelated = file + '.manual.bak';
    const linked = file + '.before-account-split-abcdef34.bak';
    fs.copyFileSync(file, legacy);
    fs.copyFileSync(file, unrelated);
    fs.linkSync(unrelated, linked);
    fs.writeFileSync(corrupt, 'corrupt backup');
    assert.deepEqual(vault.sanitizeMigrationBackups(), { sanitized: 1, failed: 2 });
    assert.deepEqual(vault.readEncrypted(legacy), {
      format: 'account-migration-backup',
      data: { format: 4, accounts: data.accounts, groups: data.groups, passwords: {} }
    });
    assert.deepEqual(fs.readFileSync(file), mainBytes);
    assert.deepEqual(fs.readFileSync(unrelated), mainBytes);
    assert.deepEqual(fs.readFileSync(linked), mainBytes);
    assert.equal(fs.readFileSync(corrupt, 'utf8'), 'corrupt backup');
    const sanitizedBytes = fs.readFileSync(legacy);
    assert.deepEqual(vault.sanitizeMigrationBackups(), { sanitized: 0, failed: 2 });
    assert.deepEqual(fs.readFileSync(legacy), sanitizedBytes);
    assert.equal(fs.readdirSync(dir).some(name => name.endsWith('.tmp')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('restoring format 3 or 4 backups clears old profile cookies before opening cards, including after a failed flush', async () => {
  const qq = '123456789';
  const now = 1_800_000_000;
  const expiredAt = now - 6 * DAY;
  const card = { id: 'card', qq, zoneId: '1' };
  const old = { ...buildOfficial7DayTicket(qq, '1', expiredAt, 'OFFLINE'), savedAt: expiredAt };
  const formats = [
    { format: 3, accounts: [{ ...card, directLogin: old }] },
    { format: 4, accounts: [card], passwords: {}, qqLogins: {}, pendingClears: ['987654321'] }
  ];
  for (const original of formats) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-restore-'));
    try {
      const directory = path.join(profile, 'Partitions');
      const games = ['qq-123456789-zone-1', 'qq-123456789-zone-8', 'qq-987654321-zone-default', 'game-1-2-tab-1700000000000-1', 'official-' + 'b'.repeat(32)];
      const cookies = new Set([...games, 'unrelated']);
      for (const name of cookies) fs.mkdirSync(path.join(directory, name), { recursive: true });
      const file = path.join(profile, 'accounts.enc');
      const openVault = () => new Vault(file, bytes => bytes);
      const vault = openVault();
      vault.write(original);
      const backup = file + '.before-browser-environments-1234abcd.bak';
      fs.copyFileSync(file, backup);
      assert.deepEqual(vault.sanitizeMigrationBackups(), { sanitized: 1, failed: 0 });
      await vault.readForStartup(() => assert.fail('ordinary startup must keep active sessions'));
      fs.copyFileSync(backup, file);
      const marked = fs.readFileSync(file);
      let interrupt = true;
      const flushed = new Set();
      const clearProfile = () => clearRestoredGameSessions(profile, partition => {
        assert.ok(partition.startsWith('persist:'));
        const name = partition.slice('persist:'.length);
        assert.ok(games.includes(name));
        return {
          clearStorageData: async options => {
            assert.equal(options, undefined);
            cookies.delete(name);
          },
          cookies: { flushStore: async () => {
            if (interrupt && name === games[0]) throw new Error('test flush interrupted');
            flushed.add(name);
          } }
        };
      });
      await assert.rejects(openVault().readForStartup(clearProfile), /恢复中止/);
      assert.deepEqual(fs.readFileSync(file), marked);
      interrupt = false;
      const restoredVault = openVault();
      const saved = await restoredVault.readForStartup(clearProfile);
      const restored = new Accounts(restoredVault, saved, await listAccountPartitions(profile));
      assert.deepEqual(flushed, new Set(games));
      assert.deepEqual([...cookies], ['unrelated']);
      assert.equal(restored.items[0].id, card.id);
      assert.equal(restored.all().some(card => card.deviceRemembered), false);
      await openVault().readForStartup(() => assert.fail('a completed restore must not clear new sessions'));
    } finally { fs.rmSync(profile, { recursive: true, force: true }); }
  }
});

test('simultaneous opt-ins cannot replace the first remembered role or leak into another role', async () => {
  const f = fixture();
  const first = f.open('remember'), another = f.open('remember');
  assert.ok(f.sessions.confirm(first.ctx, qq, '1', '一区'));
  assert.ok(f.sessions.confirm(another.ctx, qq, '1', '一区'));
  assert.equal(f.accounts.findZone(qq, '1').browserPartition, first.plan.partition);
  f.sessions.release(another.ctx);
  await f.sessions.drain();
  assert.deepEqual(f.erased, [another.plan.partition]);
  f.sessions.release(first.ctx);
  const reopened = f.open(undefined, f.accounts.findZone(qq, '1'));
  assert.equal(reopened.plan.partition, first.plan.partition);
  assert.equal(f.sessions.confirm(reopened.ctx, qq, '2', '二区'), false);
  assert.equal(f.accounts.findZone(qq, '2'), undefined);
});

test('manual password fills only the supported HTTPS login form in an isolated offline renderer', async () => {
  const vm = require('vm');
  const source = fs.readFileSync(path.join(__dirname, '../app/src/renderer/game.js'), 'utf8');
  const start = source.indexOf('function injectQuickLogin(');
  const end = source.indexOf('function tryPendingInject(', start);
  const fill = vm.runInNewContext('(' + source.slice(start, end).trimEnd() + '\n)');
  class Field {
    constructor() { this.offsetParent = {}; this.written = ''; }
    set value(value) { this.written = value; }
    dispatchEvent() {}
  }
  for (const [site, expected] of [['https://ssl.ptlogin2.qq.com', true], ['https://unrelated.invalid', false], ['http://login.qq.com', false]]) {
    const number = new Field(), password = new Field();
    const browser = { location: new URL(site), frames: [], HTMLInputElement: Field,
      document: { querySelector: key => ({ '#u': number, '#p': password })[key] } };
    const webview = { async executeJavaScript(script) {
      vm.runInNewContext(script, { window: browser, Event: class {}, KeyboardEvent: class {} });
    } };
    fill(webview, qq, 'MANUAL_TEST_ONLY');
    assert.equal(number.written, expected ? qq : '');
    assert.equal(password.written, expected ? 'MANUAL_TEST_ONLY' : '');
  }
});

test('a new zone shares the existing manual password even after the legacy card is removed', async () => {
  const legacy = '0' + qq;
  const f = fixture({format:4, accounts:[{...card, qq:legacy}], passwords:{[legacy]:'manual'}});
  const tab = f.open('remember');
  f.sessions.confirm(tab.ctx, qq, '2', '二区');
  await f.sessions.release(tab.ctx);
  const other = f.accounts.findZone(qq,'2');
  const restart = fixture(f.vault.read(), [tab.plan.partition]);
  assert.equal(restart.accounts.pick(other.id).qqPwd, 'manual');
  restart.accounts.save({id:other.id,password:'edited'});
  assert.equal(restart.accounts.pick(card.id).qqPwd, 'edited');
  restart.accounts.remove(card.id);
  assert.equal(restart.accounts.pick(other.id).qqPwd, 'edited');
  restart.accounts.save({id:other.id,password:''});
  assert.equal(restart.accounts.pick(other.id).qqPwd, '');
});

test('the login choice keeps the original zone request across card deletion', () => {
  const f = fixture([card,{...card,id:'b',zoneId:'2'}]), owner = {};
  const target = f.accounts.find('b');
  assert.ok(f.sessions.prepare(owner,'tab-1-2',card,target,undefined,OFFICIAL).chooseLogin);
  f.sessions.forget(target,true);
  assert.throws(() => f.sessions.prepare(owner,'tab-1-2',card,target,'remember',OFFICIAL), /已变更/);
  assert.ok(f.sessions.prepare(owner,'tab-1-3',card,target,'remember',OFFICIAL).partition);
  f.sessions.cancel(owner);
  assert.equal(f.sessions.choices.size,0);
});

test('closing a login page before role confirmation removes the shared profile across restarts', async () => {
  const f = fixture([card]), guest = {}, other = {};
  const first = f.open('remember',card);
  f.sessions.confirm(first.ctx,qq,'1','一区');
  const role = f.accounts.find(card.id);
  const second = f.open(undefined,role);
  first.ctx.unverified.add(guest);
  f.sessions.confirm(second.ctx,qq,'1','一区',null,other);
  assert.throws(() => f.open(undefined,role), /重新登录/);
  await f.sessions.release(first.ctx,undefined,guest);
  assert.ok(second.ctx.revoked);
  assert.equal(f.accounts.pick(card.id).deviceRemembered,false);
  await f.sessions.release(second.ctx,undefined,other);
  assert.deepEqual(f.erased,[first.plan.partition]);
  const restarted = fixture(f.vault.read(),[first.plan.partition]);
  assert.equal(restarted.accounts.pick(card.id).deviceRemembered,false);
});

test('confirming the expected role again preserves a clean session', async () => {
  const f = fixture([card]), guest = {};
  const first = f.open('remember',card);
  first.ctx.unverified.add(guest);
  assert.ok(f.sessions.confirm(first.ctx,qq,'1','一区',null,guest));
  await f.sessions.release(first.ctx,undefined,guest);
  assert.equal(f.accounts.find(card.id).browserPartition,first.plan.partition);
  assert.deepEqual(f.erased,[]);
});

test('legacy aliases prefer the exact password key when both exist', () => {
  const f = fixture([{...card, qq:'0'+qq, qqPwd:'legacy'}, {...card,id:'b',zoneId:'2',qqPwd:'canonical'}]);
  assert.equal(f.accounts.pick(card.id).qqPwd,'legacy');
  assert.equal(f.accounts.pick('b').qqPwd,'canonical');
});

test('residual IndexedDB blocks both restore and acknowledgement after storage API success', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'easylauncher-idb-'));
  const f = fixture();
  f.sessions.profile = profile;
  const tab = f.open('remember');
  const db = path.join(profile,'Partitions',tab.plan.partition.slice(8),'IndexedDB');
  try {
    fs.mkdirSync(db,{recursive:true});
    const residual = path.join(db,'locked');
    fs.writeFileSync(residual,'test');
    await f.sessions.release(tab.ctx);
    assert.deepEqual(f.vault.read().pendingPartitions,[tab.plan.partition]);
    await assert.rejects(clearRestoredGameSessions(profile,f.fromPartition), /IndexedDB/);
    fs.unlinkSync(residual);
    await f.sessions.drain();
    assert.deepEqual(f.vault.read().pendingPartitions,[]);
    await clearRestoredGameSessions(profile,f.fromPartition);
  } finally {
    clearTimeout(f.sessions.retry);
    fs.rmSync(profile,{recursive:true,force:true});
  }
});

test('deleting a zoneless source card invalidates a failed first binding before retry', async () => {
  const f = fixture([{ ...card, zoneId:'' }]);
  const source = f.accounts.find(card.id);
  const tab = f.open('remember', source);
  const write = f.vault.write;
  f.vault.write = () => { throw Error('disk full'); };
  assert.throws(() => f.sessions.confirm(tab.ctx,qq,'2','二区'), /disk full/);
  f.vault.write = write;
  f.sessions.forget(source,true);
  assert.equal(tab.ctx.revoked,true);
  assert.equal(f.sessions.confirm(tab.ctx,qq,'2','二区'),false);
  assert.deepEqual(f.accounts.all(),[]);
  await f.sessions.release(tab.ctx);
  assert.deepEqual(f.erased,[tab.plan.partition]);
});

test('deleting a zoneless source preserves a remembered destination session', async () => {
  const f = fixture([{ ...card, zoneId:'' }, { ...card, id:'b' }]);
  const source = f.accounts.find(card.id);
  const first = f.open('remember', f.accounts.find('b'));
  f.sessions.confirm(first.ctx, qq, '1', '一区');
  await f.sessions.release(first.ctx);
  const owner = {};
  const plan = f.sessions.prepare(owner,'tab-123-1',source,{zoneId:'1'},undefined,OFFICIAL);
  assert.equal(plan.partition,first.plan.partition);
  assert.ok(f.sessions.authorize(owner,plan.partition,plan.url));
  const ctx = f.sessions.attach(owner,f.fromPartition(plan.partition));
  f.sessions.forget(source,true);
  assert.equal(ctx.revoked,false);
  await f.sessions.release(ctx);
});

test('confirmed official routing flags survive restart without URLs and clear with the profile', async () => {
  const { QQGAME } = require('../app/src/main/game-runtime');
  const f = fixture(), a = f.open('remember');
  const guest = new EventEmitter();
  guest.isDestroyed = () => false;
  guest.session = { cookies: { get: async () => [{name:'uin', domain:'.qq.com', value:qq}] } };
  const saved = new Promise((resolve, reject) => {
    attachLoginMemory(guest, (id, zone, name, matched, route) =>
      f.sessions.confirm(a.ctx, id, zone, name, matched, guest, route), reject,
    {confirmLogin:()=>true, delay:0, onLoginSaved:resolve});
  });
  guest.emit('did-navigate', {}, 'https://game.huoying.qq.com/main.html?sFrom=qqgame&iUseQQConnect=0&sServerID=1&extra=TEST_PRIVATE');
  await saved;
  await f.sessions.release(a.ctx);
  assert.doesNotMatch(JSON.stringify(f.vault.read()),/TEST_PRIVATE|main\.html/);
  const next = fixture(f.vault.read(), [a.plan.partition]), owner = {};
  const role = next.accounts.findZone(qq,'1');
  const plan = next.sessions.prepare(owner,'tab-1-1',role,role,undefined,QQGAME);
  const url = new URL(plan.url);
  assert.equal(url.searchParams.get('iUseQQConnect'),'0');
  assert.equal(url.searchParams.get('sFrom'),'qqgame');
  assert.equal(next.sessions.prepare(owner,'tab-1-2',role,role,undefined,OFFICIAL).url,OFFICIAL);
  next.sessions.cancel(owner);
  next.sessions.forget(role,false);
  assert.equal(next.accounts.find(role.id).loginRoute,undefined);
});

test('direct entry falls back once to the configured site and ignores other sites', () => {
  const { QQGAME, loginFallback } = require('../app/src/main/game-runtime');
  const { loginRoute } = require('../app/src/main/credentials');
  const retry = loginFallback(QQGAME);
  assert.equal(retry('https://game.huoying.qq.com/main.html?sServerID=1'),undefined);
  assert.equal(retry(OFFICIAL),QQGAME);
  assert.equal(retry(OFFICIAL),undefined);
  assert.equal(loginFallback(OFFICIAL)('https://x.ptlogin2.qq.com/'),OFFICIAL);
  for (const host of ['login.qq.com.example.org','qlogin.qq.com:8443','example.org']) {
    assert.equal(loginFallback(OFFICIAL)('https://'+host+'/'),undefined);
  }
  assert.deepEqual(loginRoute('website','TEST_PRIVATE'),{source:'website'});
  assert.equal(loginRoute('unknown','1'),undefined);
});

test('explicit new zone uses only an idle same-account profile and never transfers ownership', async () => {
  const f = fixture(), owner = {}, a = f.open('remember');
  f.sessions.confirm(a.ctx,qq,'1','one');
  const source = f.accounts.findZone(qq,'1'), target = {zoneId:'2'};
  const prepare = (id,mode) => f.sessions.prepare(owner,'tab-1-'+id,source,target,mode,OFFICIAL);
  assert.ok(prepare(1).chooseLogin);
  f.sessions.cancel(owner);
  await f.sessions.release(a.ctx);
  assert.notEqual(prepare(2,'temporary').partition,a.plan.partition);
  f.sessions.cancel(owner);
  const plan = prepare(3);
  assert.equal(plan.partition,a.plan.partition);
  assert.equal(gameLocation(plan.url).zone,'2');
  assert.ok(f.sessions.authorize(owner,plan.partition,plan.url));
  const ctx = f.sessions.attach(owner,f.fromPartition(plan.partition));
  assert.ok(f.sessions.confirm(ctx,qq,'2','two'));
  assert.equal(f.accounts.findZone(qq,'2').browserPartition,undefined);
  assert.throws(()=>f.open(undefined,source),/换区/);
  assert.deepEqual(f.sessions.cardForWindow(source,[]).reusableGuests,[]);
  await f.sessions.release(ctx);
  assert.equal(f.open(undefined,source).plan.partition,a.plan.partition);
});

test('wrong QQ during new zone login invalidates the borrowed session', async () => {
  const f = fixture(), owner = {}, a = f.open('remember');
  f.sessions.confirm(a.ctx,qq,'1','one');
  await f.sessions.release(a.ctx);
  const role = f.accounts.findZone(qq,'1');
  const plan = f.sessions.prepare(owner,'tab-1-1',role,{zoneId:'2'},undefined,OFFICIAL);
  assert.ok(f.sessions.authorize(owner,plan.partition,plan.url));
  const ctx = f.sessions.attach(owner,f.fromPartition(plan.partition));
  assert.equal(f.sessions.confirm(ctx,'987654321','2','wrong'),false);
  assert.equal(f.accounts.findZone(qq,'1').browserPartition,undefined);
  await f.sessions.release(ctx);
  assert.deepEqual(f.erased,[a.plan.partition]);
});

test('switching to a new zone follows the confirmed entry even after changing preferences', async () => {
  const { QQGAME } = require('../app/src/main/game-runtime');
  for (const [source, saved, selected] of [['qqgame', QQGAME, OFFICIAL], ['website', OFFICIAL, QQGAME]]) {
    const f = fixture(), owner = {}, a = f.open('remember');
    f.sessions.confirm(a.ctx, qq, '1', 'one', null, null, {source, connect:'1'});
    await f.sessions.release(a.ctx);
    const role = f.accounts.findZone(qq,'1');
    const plan = f.sessions.prepare(owner,'tab-1-1',role,{zoneId:'2'},undefined,selected);
    assert.equal(plan.entry,saved);
    assert.equal(plan.partition,a.plan.partition);
    const url = new URL(plan.url);
    assert.equal(url.searchParams.get('sFrom'),source);
    assert.equal(url.searchParams.get('iUseQQConnect'),'1');
    assert.equal(gameLocation(plan.url).zone,'2');
    f.sessions.cancel(owner);
    const temporary = f.sessions.prepare(owner,'tab-1-2',role,{zoneId:'2'},'temporary',selected);
    assert.equal(temporary.url,selected);
    assert.notEqual(temporary.partition,a.plan.partition);
    f.sessions.cancel(owner);
  }
});

function cookieJar(initial = []) {
  const items = initial.map(c => ({ path: '/', ...c }));
  return {
    items,
    async get(filter = {}) {
      return items.filter(c => !filter.name || c.name === filter.name);
    },
    async set(details) {
      const host = new URL(details.url).hostname;
      const domain = details.domain || host;
      const cookiePath = details.path || '/';
      const idx = items.findIndex(c => c.name === details.name && c.domain === domain && (c.path || '/') === cookiePath);
      const entry = {
        domain,
        hostOnly: !details.domain,
        name: details.name,
        value: details.value,
        path: cookiePath,
        secure: !!details.secure,
        httpOnly: !!details.httpOnly
      };
      if (Number.isFinite(details.expirationDate)) entry.expirationDate = details.expirationDate;
      if (details.sameSite) entry.sameSite = details.sameSite;
      if (idx >= 0) items[idx] = entry;
      else items.push(entry);
    },
    async remove(url, name) {
      const u = new URL(url);
      for (let i = items.length - 1; i >= 0; i--) {
        const host = items[i].domain.replace(/^\./, '');
        if (items[i].name === name && host === u.hostname && (items[i].path || '/') === (u.pathname || '/')) {
          items.splice(i, 1);
        }
      }
    },
    discardSessionCookies() {
      for (let i = items.length - 1; i >= 0; i--) {
        if (!Number.isFinite(items[i].expirationDate)) items.splice(i, 1);
      }
    }
  };
}

test('remembered role restores Chromium-discarded session cookies across restarts without exposing tickets to views or backups', async () => {
  const { migrationBackup } = require('../app/src/main/vault');
  const now = Math.floor(Date.now() / 1000);
  const f = fixture([card]);
  const first = f.open('remember', f.accounts.find(card.id));
  const jar = cookieJar([
    { domain: '.qq.com', name: 'uin', value: 'o0' + qq },
    { domain: '.qq.com', name: 'skey', value: '@TEST_SKEY_1' },
    { domain: '.huoying.qq.com', name: 'p_uin', value: 'o0' + qq },
    { domain: '.huoying.qq.com', name: 'p_skey', value: 'TEST_HUOYING_PSKEY' },
    { domain: '.minigame.qq.com', name: 'p_uin', value: 'o0' + qq, secure: true },
    { domain: '.minigame.qq.com', name: 'p_skey', value: 'TEST_HALL_PSKEY', secure: true },
    { domain: '.huoying.qq.com', name: 'openid', value: 'TEST_OPENID', expirationDate: now + DAY },
    { domain: '.huoying.qq.com', name: 'access_token', value: 'TEST_TOKEN', expirationDate: now + DAY },
    { domain: '.ptlogin2.qq.com', name: 'uin', value: 'o0999999999' },
    { domain: '.evil.example', name: 'skey', value: '@TEST_SKEY_1' }
  ]);
  const ses = f.fromPartition(first.plan.partition);
  ses.cookies = jar;
  assert.ok(f.sessions.confirm(first.ctx, qq, '1', '一区', null, null, { source: 'qqgame', connect: '1' }));
  assert.equal(await f.sessions.captureTicket(first.ctx, ses, qq), true);
  assert.equal(await f.sessions.captureTicket(first.ctx, ses, qq), false);
  await f.sessions.release(first.ctx);

  assert.equal(f.accounts.pick(card.id).sessionTicket, undefined);
  assert.doesNotMatch(JSON.stringify(f.accounts.all()), /TEST_SKEY_1|TEST_HALL_PSKEY|TEST_TOKEN|sessionTicket/);
  assert.doesNotMatch(JSON.stringify(migrationBackup(f.vault.read())), /TEST_SKEY_1|TEST_HALL_PSKEY|TEST_TOKEN|sessionTicket/);

  jar.discardSessionCookies();
  assert.equal(jar.items.some(c => c.name === 'skey' || c.name === 'p_skey'), false);

  const restarted = fixture(f.vault.read(), [first.plan.partition]);
  const restoredSes = restarted.fromPartition(first.plan.partition);
  restoredSes.cookies = jar;
  const owner = {}, role = restarted.accounts.find(card.id);
  const { QQGAME } = require('../app/src/main/game-runtime');
  const plan = restarted.sessions.prepare(owner, 'tab-2-1', role, role, undefined, QQGAME);
  assert.equal(gameLocation(plan.url).zone, '1');
  assert.equal(await restarted.sessions.restoreTicket(owner, 'tab-2-1'), true);
  assert.equal(await restarted.sessions.restoreTicket(owner, 'tab-2-1'), false);

  assert.ok(jar.items.some(c => c.domain === '.qq.com' && c.name === 'skey' && c.value === '@TEST_SKEY_1'));
  assert.ok(jar.items.some(c => c.domain === '.huoying.qq.com' && c.name === 'p_skey' && c.value === 'TEST_HUOYING_PSKEY'));
  assert.ok(jar.items.some(c => c.domain === '.minigame.qq.com' && c.name === 'p_skey' && c.value === 'TEST_HALL_PSKEY'));
  assert.ok(jar.items.some(c => c.domain === '.minigame.qq.com' && c.name === 'p_uin' && normalizeUin(c.value) === qq));
  assert.equal(jar.items.some(c => c.domain === '.qq.com' && c.name === 'p_skey'), false);
  assert.equal(jar.items.some(c => normalizeUin(c.value) === '999999999'), false);
  restarted.sessions.cancel(owner, 'tab-2-1');
});

test('explicit zone switch replays source ticket on idle profile while temporary mode never captures or replays', async () => {
  const f = fixture([card]);
  const first = f.open('remember', f.accounts.find(card.id));
  const jar = cookieJar([
    { domain: '.huoying.qq.com', name: 'uin', value: 'o0' + qq },
    { domain: '.huoying.qq.com', name: 'skey', value: '@TEST_ZONE_SWITCH' }
  ]);
  f.fromPartition(first.plan.partition).cookies = jar;
  assert.ok(f.sessions.confirm(first.ctx, qq, '1', '一区', null, null, { source: 'website' }));
  assert.equal(await f.sessions.captureTicket(first.ctx, f.fromPartition(first.plan.partition), qq), true);
  await f.sessions.release(first.ctx);
  jar.discardSessionCookies();

  const restarted = fixture(f.vault.read(), [first.plan.partition]);
  restarted.fromPartition(first.plan.partition).cookies = jar;
  const owner = {}, source = restarted.accounts.find(card.id);

  const tempPlan = restarted.sessions.prepare(owner, 'tab-3-1', source, source, 'temporary', OFFICIAL);
  const tempJar = cookieJar([{ domain: '.huoying.qq.com', name: 'skey', value: '@TEST_TEMP' }]);
  restarted.fromPartition(tempPlan.partition).cookies = tempJar;
  assert.equal(await restarted.sessions.restoreTicket(owner, 'tab-3-1'), false);
  assert.ok(restarted.sessions.authorize(owner, tempPlan.partition, tempPlan.url));
  const tempCtx = restarted.sessions.attach(owner, restarted.fromPartition(tempPlan.partition));
  assert.ok(restarted.sessions.confirm(tempCtx, qq, '1', '一区'));
  assert.equal(await restarted.sessions.captureTicket(tempCtx, restarted.fromPartition(tempPlan.partition), qq), false);
  await restarted.sessions.release(tempCtx);

  const switchPlan = restarted.sessions.prepare(owner, 'tab-3-2', source, { zoneId: '2' }, undefined, OFFICIAL);
  assert.equal(switchPlan.partition, first.plan.partition);
  assert.equal(await restarted.sessions.restoreTicket(owner, 'tab-3-2'), true);
  assert.ok(jar.items.some(c => c.domain === '.huoying.qq.com' && c.name === 'skey' && c.value === '@TEST_ZONE_SWITCH'));
  assert.ok(restarted.sessions.authorize(owner, switchPlan.partition, switchPlan.url));
  const switchCtx = restarted.sessions.attach(owner, restarted.fromPartition(switchPlan.partition));
  assert.ok(restarted.sessions.confirm(switchCtx, qq, '2', '二区'));
  assert.equal(restarted.accounts.findZone(qq, '2').sessionTicket, undefined);
  assert.equal(await restarted.sessions.captureTicket(switchCtx, restarted.fromPartition(switchPlan.partition), qq), false);
  await restarted.sessions.release(switchCtx);
});

test('forgetting a card during ticket replay aborts cookie writes and erases storage afterwards', async () => {
  const f = fixture([card]);
  const first = f.open('remember', f.accounts.find(card.id));
  const jar = cookieJar([
    { domain: '.huoying.qq.com', name: 'uin', value: 'o0' + qq },
    { domain: '.huoying.qq.com', name: 'skey', value: '@TEST_RACE' }
  ]);
  f.fromPartition(first.plan.partition).cookies = jar;
  f.sessions.confirm(first.ctx, qq, '1', '一区');
  await f.sessions.captureTicket(first.ctx, f.fromPartition(first.plan.partition), qq);
  await f.sessions.release(first.ctx);

  const restarted = fixture(f.vault.read(), [first.plan.partition]);
  const events = [];
  const raceSes = restarted.fromPartition(first.plan.partition);
  const originalClear = raceSes.clearStorageData;
  raceSes.clearStorageData = async () => { events.push('clear'); await originalClear(); };
  let writes = 0;
  const owner = {}, role = restarted.accounts.find(card.id);
  raceSes.cookies = {
    async set(details) {
      writes++;
      events.push('set:' + details.name);
      if (writes === 1) {
        restarted.sessions.forget(role, false);
        restarted.sessions.cancel(owner, 'tab-4-1');
      }
    }
  };
  restarted.sessions.prepare(owner, 'tab-4-1', role, role, undefined, OFFICIAL);
  assert.equal(await restarted.sessions.restoreTicket(owner, 'tab-4-1'), false);
  assert.equal(writes, 1);
  assert.equal(events[events.length - 1], 'clear');
  assert.deepEqual(restarted.erased, [first.plan.partition]);
});

test('clearStaleTicket drops rejected huoying tokens on fallback while keeping hall cookies, and disarmForQuit preserves verified tabs only', async () => {
  const f = fixture([card, { ...card, id: 'b', zoneId: '2' }]);
  const first = f.open('remember', f.accounts.find(card.id));
  const jar = cookieJar([
    { domain: '.huoying.qq.com', name: 'skey', value: '@TEST_STALE' },
    { domain: '.huoying.qq.com', name: 'access_token', value: 'TEST_STALE_TOKEN' },
    { domain: '.minigame.qq.com', name: 'p_skey', value: 'TEST_HALL_ALIVE', secure: true },
    { domain: '.minigame.qq.com', name: 'p_uin', value: 'o0' + qq, secure: true }
  ]);
  const ses = f.fromPartition(first.plan.partition);
  ses.cookies = jar;
  f.sessions.confirm(first.ctx, qq, '1', '一区');
  assert.equal(await f.sessions.captureTicket(first.ctx, ses, qq), true);

  await f.sessions.clearStaleTicket(first.ctx, ses);
  assert.equal(f.accounts.find(card.id).sessionTicket, undefined);
  assert.equal(jar.items.some(c => /huoying\.qq\.com$/.test(c.domain)), false);
  assert.equal(jar.items.some(c => c.domain === '.minigame.qq.com' && c.name === 'p_skey'), true);

  assert.equal(await f.sessions.captureTicket(first.ctx, { cookies: { get: async () => [
    { domain: '.huoying.qq.com', name: 'skey', value: '@TEST_FRESH' }
  ] } }, qq), true);
  const second = f.open('remember', f.accounts.find('b'));
  const unverifiedGuest = {};
  second.ctx.unverified.add(unverifiedGuest);
  assert.deepEqual(f.vault.read().pendingPartitions, [second.plan.partition]);

  f.sessions.disarmForQuit();
  assert.deepEqual(f.vault.read().pendingPartitions, [second.plan.partition]);

  const restarted = fixture(f.vault.read(), [first.plan.partition, second.plan.partition]);
  assert.equal(restarted.accounts.find(card.id).browserPartition, first.plan.partition);
  assert.ok(restarted.accounts.find(card.id).sessionTicket);
  assert.equal(restarted.accounts.find('b').browserPartition, undefined);
});

test('host-only login cookies never gain parent domains or lose security attributes', async () => {
  const {applySessionTicket}=require('../app/src/main/credentials');
  const sent=[];
  const cookie={name:'skey',value:'synthetic',domain:'game.huoying.qq.com',path:'/demo',secure:true,httpOnly:true,hostOnly:true,sameSite:'strict'};
  await applySessionTicket({cookies:{set:async item=>sent.push(item)}},{cookies:[cookie],skey:cookie.value},qq);
  assert.equal(sent.length,1);
  assert.equal(sent[0].domain,undefined);
  assert.equal(sent[0].url,'https://game.huoying.qq.com/demo');
  for(const key of ['path','secure','httpOnly','sameSite'])assert.equal(sent[0][key],cookie[key]);
});

async function checkConcurrentRestore({closeFirst = false, rejectWrites = false} = {}) {
  const f = fixture([card]);
  const first = f.open('remember', f.accounts.find(card.id));
  const { partition } = first.plan;
  f.sessions.confirm(first.ctx, qq, '1', '一区');
  f.fromPartition(partition).cookies = cookieJar([
    {domain: '.huoying.qq.com', name: 'uin', value: qq},
    {domain: '.huoying.qq.com', name: 'skey', value: 'TEST_SHARED'}
  ]);
  assert.ok(await f.sessions.captureTicket(first.ctx, f.fromPartition(partition), qq));
  await f.sessions.release(first.ctx);
  const restarted = fixture(f.vault.read(), [partition]);
  const { sessions, accounts } = restarted;
  const role = accounts.find(card.id), a = {}, b = {};
  let unblock, signal;
  const started = new Promise(resolve => { signal = resolve; });
  const blocked = new Promise(resolve => { unblock = resolve; });
  const writes = [];
  restarted.fromPartition(partition).cookies = {async set(cookie) {
    writes.push(cookie.name);
    if (writes.length === 1) { signal(); await blocked; }
    if (rejectWrites) throw new Error('test write failure');
  }};
  const firstPlan = sessions.prepare(a, 'tab-1-1', role, role, undefined, OFFICIAL);
  assert.equal(sessions.authorize(a, partition, firstPlan.url), false);
  const one = sessions.restoreTicket(a, 'tab-1-1');
  await started;
  const plan = sessions.prepare(b, 'tab-2-1', role, role, undefined, OFFICIAL);
  let settled = false;
  const two = sessions.restoreTicket(b, 'tab-2-1').then(ok => { settled = true; return ok; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(sessions.authorize(b, partition, plan.url), false);
  if (closeFirst) sessions.cancel(a);
  unblock();
  assert.equal(await one, !closeFirst && !rejectWrites);
  assert.equal(await two, !rejectWrites);
  assert.deepEqual(writes, ['uin','skey']);
  assert.equal(sessions.authorize(a, partition, firstPlan.url), !closeFirst);
  assert.ok(sessions.authorize(b, partition, plan.url));
  sessions.cancel(a);
  sessions.cancel(b);
  assert.equal(sessions.live.has(partition), false);
}

test('concurrent windows wait for one partition restore before either may load', () =>
  checkConcurrentRestore());

test('closing the initiating tab does not cancel another window’s pending restore', () =>
  checkConcurrentRestore({closeFirst: true}));

test('failed writes unblock both windows for official login and release the partition', () =>
  checkConcurrentRestore({rejectWrites: true}));

test('expired skey does not invalidate a live QQ Connect pair or resurrect stale cookies', async () => {
  const {captureSessionTicket, applySessionTicket} = require('../app/src/main/credentials');
  const domain = '.huoying.qq.com';
  const ticket = captureSessionTicket(qq, [
    {domain, name:'skey', value:'TEST_EXPIRED', expirationDate:20},
    {domain, name:'openid', value:'TEST_OPEN'},
    {domain, name:'access_token', value:'TEST_LIVE', expirationDate:40}
  ], 10);
  const jar = cookieJar();
  assert.ok(await applySessionTicket({cookies:jar}, ticket, qq, 20));
  assert.deepEqual(jar.items.map(c=>c.name), ['openid','access_token']);
  const expired = cookieJar();
  assert.equal(await applySessionTicket({cookies:expired}, ticket, qq, 40), false);
  assert.equal(expired.items.length, 0);
});

test('foreign hall identity excludes the whole domain during both capture and stored ticket validation', async () => {
  const {captureSessionTicket, validSessionTicket, applySessionTicket} = require('../app/src/main/credentials');
  const game = [
    {domain:'game.huoying.qq.com', name:'uin', value:qq},
    {domain:'game.huoying.qq.com', name:'skey', value:'TEST_GAME'}
  ];
  const foreign = [
    {domain:'.minigame.qq.com', name:'p_skey', value:'TEST_OTHER'},
    {domain:'MiniGame.QQ.com', name:'p_uin', value:'o0999999999'},
    {domain:'.minigame.qq.com', name:'uin', value:qq}
  ];
  const cookies = [...game,...foreign];
  const saved = {cookies, skey:'TEST_GAME'};
  for (const ticket of [captureSessionTicket(qq,cookies), validSessionTicket(saved,qq)]) {
    assert.deepEqual(ticket.cookies.map(c=>c.name), ['uin','skey']);
  }
  const jar = cookieJar();
  assert.ok(await applySessionTicket({cookies:jar},saved,qq));
  assert.deepEqual(jar.items.map(c=>c.name), ['uin','skey']);
  // Older saves could have dropped only the mismatching identity.
  const legacy = captureSessionTicket(qq,[...game,foreign[0],foreign[2]]);
  assert.ok(!legacy.cookies.some(c=>c.value==='TEST_OTHER'));
});

test('a conflicting identity rejects the game domain and mixed-domain QQ Connect pairs are not combined', () => {
  const {captureSessionTicket} = require('../app/src/main/credentials');
  const domain = '.huoying.qq.com';
  assert.equal(captureSessionTicket(qq, [
    {domain, name:'uin', value:qq},
    {domain, name:'p_uin', value:'999999999'},
    {domain, name:'skey', value:'TEST_CONFLICT'}
  ]), null);
  assert.equal(captureSessionTicket(qq, [
    {domain, name:'openid', value:'TEST_A'},
    {domain:'game.huoying.qq.com', name:'access_token', value:'TEST_B'}
  ]), null);
});

test('conflicting root identities discard every root cookie while keeping a separate game login', async () => {
  const {captureSessionTicket, applySessionTicket} = require('../app/src/main/credentials');
  const game = [
    {domain:'.huoying.qq.com', name:'openid', value:'TEST_OPEN'},
    {domain:'.huoying.qq.com', name:'access_token', value:'TEST_LIVE'}
  ];
  const cookies = [
    {domain:'.qq.com', name:'uin', value:qq},
    {domain:'.qq.com', name:'skey', value:'TEST_CONFLICT'},
    {domain:'.qq.com', name:'uin', value:'o0999999999'},
    ...game
  ];
  const saved = captureSessionTicket(qq, cookies);
  assert.equal(saved.skey, undefined);
  assert.deepEqual(saved.cookies.map(c => c.name), ['openid', 'access_token']);
  const jar = cookieJar();
  assert.ok(await applySessionTicket({cookies:jar}, {cookies}, qq));
  assert.deepEqual(jar.items.map(c => c.domain), game.map(c => c.domain));
});

test('legacy skey deadline survives loading without making a session cookie persistent', async () => {
  const {validSessionTicket, applySessionTicket} = require('../app/src/main/credentials');
  const domain = '.huoying.qq.com';
  const legacy = {skey:'TEST_LEGACY', expiresAt:20, cookies:[
    {domain, name:'skey', value:'TEST_LEGACY'},
    {domain, name:'openid', value:'TEST_OPEN'},
    {domain, name:'access_token', value:'TEST_TOKEN'}
  ]};
  const loaded = validSessionTicket(legacy, qq, 10);
  assert.equal(loaded.expiresAt, 20);
  assert.equal(loaded.cookies[0].expirationDate, undefined);
  const jar = cookieJar();
  assert.ok(await applySessionTicket({cookies:jar}, loaded, qq, 20));
  assert.deepEqual(jar.items.map(c => c.name), ['openid', 'access_token']);
});

test('process loss after official confirmation keeps the remembered role, route and valid ticket', async () => {
  const f = fixture([card]);
  const first = f.open('remember', f.accounts.find(card.id));
  const {partition} = first.plan;
  const route = {source:'website',connect:'1'};
  assert.ok(f.sessions.confirm(first.ctx,qq,'1','一区',null,{},route));
  const ses = f.fromPartition(partition);
  ses.cookies = cookieJar([{domain:'.huoying.qq.com',name:'skey',value:'SYNTHETIC_SESSION'}]);
  assert.ok(await f.sessions.captureTicket(first.ctx,ses,qq));
  // No release or before-quit hook runs on a crash.
  const restart = fixture(f.vault.read(),[partition]);
  await restart.sessions.drain();
  assert.deepEqual(restart.erased,[]);
  const role = restart.accounts.find(card.id);
  assert.equal(role.browserPartition,partition);
  assert.deepEqual(role.loginRoute,route);
  const owner = {};
  const plan = restart.sessions.prepare(owner,'tab-8-1',role,role,undefined,OFFICIAL);
  assert.equal(plan.partition,partition);
  const jar = cookieJar();
  restart.fromPartition(partition).cookies = jar;
  assert.ok(await restart.sessions.restoreTicket(owner,'tab-8-1'));
  assert.deepEqual(jar.items.map(c => c.name),['skey']);
  assert.ok(restart.sessions.confirm(restart.sessions.live.get(partition),qq,'1','一区'));
  assert.equal(fixture(restart.vault.read(),[partition]).accounts.pick(card.id).deviceRemembered,true);
});

test('returning to login after confirmation guards the shared profile until the same guest confirms', async () => {
  const f = fixture([card]), guest = {}, peer = {};
  const tab = f.open('remember',f.accounts.find(card.id));
  const {partition} = tab.plan;
  assert.ok(f.sessions.confirm(tab.ctx,qq,'1','一区',null,guest));
  assert.deepEqual(f.vault.read().pendingPartitions,[]);
  f.sessions.markUnverified(tab.ctx,guest);
  assert.ok(f.sessions.confirm(tab.ctx,qq,'1','一区',null,peer));
  assert.equal(f.accounts.pick(card.id).loginNeedsReview,true);
  const crashed = fixture(f.vault.read(),[partition]);
  await crashed.sessions.drain();
  assert.deepEqual(crashed.erased,[]);
  assert.equal(crashed.accounts.pick(card.id).deviceRemembered,false);
  assert.equal(crashed.accounts.pick(card.id).loginNeedsReview,true);
  const role = crashed.accounts.find(card.id);
  assert.deepEqual(crashed.sessions.prepare({},'tab-8-2',role,role,undefined,OFFICIAL),{chooseLogin:true});
  crashed.sessions.forget(role,false);
  await crashed.sessions.drain();
  assert.deepEqual(crashed.erased,[partition]);
  assert.equal(crashed.accounts.pick(card.id).loginNeedsReview,undefined);
  assert.ok(f.sessions.confirm(tab.ctx,qq,'1','一区',null,guest));
  assert.equal(fixture(f.vault.read(),[partition]).accounts.pick(card.id).deviceRemembered,true);
});

test('a failed guard write stops a new login and prevents reuse of the active context', () => {
  const f = fixture([card]);
  const tab = f.open('remember',f.accounts.find(card.id));
  assert.ok(f.sessions.confirm(tab.ctx,qq,'1','一区'));
  f.vault.write = () => { throw Error('disk full'); };
  assert.equal(f.sessions.markUnverified(tab.ctx,{}),false);
  assert.ok(tab.ctx.revoked);
  assert.equal(f.sessions.confirm(tab.ctx,qq,'1','一区'),false);
  clearTimeout(f.sessions.retry);
});

test('unverified login is held without exposing its partition and can be replaced by a fresh verified session', async () => {
  const f = fixture([card]), guest = {};
  const tab = f.open('remember',f.accounts.find(card.id));
  const {partition} = tab.plan;
  f.sessions.confirm(tab.ctx,qq,'1','一区',null,guest);
  assert.ok(f.sessions.markUnverified(tab.ctx,guest));
  await f.sessions.release(tab.ctx,undefined,guest);
  assert.deepEqual(f.erased,[]);
  const metadata = JSON.stringify([f.accounts.all(),require('../app/src/main/vault').migrationBackup(f.vault.read())]);
  assert.ok(!metadata.includes(partition));
  assert.equal(f.accounts.pick(card.id).loginNeedsReview,true);
  const fresh = f.open('remember',f.accounts.find(card.id));
  assert.notEqual(fresh.plan.partition,partition);
  assert.ok(f.sessions.confirm(fresh.ctx,qq,'1','一区'));
  await f.sessions.drain();
  assert.deepEqual(f.erased,[partition]);
  assert.equal(f.accounts.find(card.id).browserPartition,fresh.plan.partition);
  assert.equal(f.accounts.pick(card.id).loginNeedsReview,undefined);
});

test('a confirmed mismatch still removes the held login immediately', async () => {
  const f = fixture([card]), guest = {};
  const tab = f.open('remember',f.accounts.find(card.id));
  f.sessions.confirm(tab.ctx,qq,'1','一区',null,guest);
  assert.ok(f.sessions.markUnverified(tab.ctx,guest));
  assert.equal(f.sessions.confirm(tab.ctx,'999999999','1','一区',null,guest),false);
  assert.equal(f.accounts.pick(card.id).loginNeedsReview,undefined);
  await f.sessions.release(tab.ctx,undefined,guest);
  assert.deepEqual(f.erased,[tab.plan.partition]);
});

test('a guarded direct reopen interrupted before confirmation never replays the old profile automatically', async () => {
  const f = fixture([card]);
  const tab = f.open('remember',f.accounts.find(card.id));
  const {partition} = tab.plan;
  f.sessions.confirm(tab.ctx,qq,'1','一区');
  const ses = f.fromPartition(partition);
  ses.cookies = cookieJar([{domain:'.huoying.qq.com',name:'skey',value:'SYNTHETIC_TICKET'}]);
  assert.ok(await f.sessions.captureTicket(tab.ctx,ses,qq));
  await f.sessions.release(tab.ctx);
  const role = f.accounts.find(card.id);
  f.sessions.prepare({},'tab-8-3',role,role,undefined,OFFICIAL);
  const crashed = fixture(f.vault.read(),[partition]);
  await crashed.sessions.drain();
  assert.deepEqual(crashed.erased,[]);
  assert.equal(crashed.accounts.pick(card.id).loginNeedsReview,true);
  assert.equal(crashed.accounts.pick(card.id).deviceRemembered,false);
  crashed.sessions.forget(crashed.accounts.find(card.id),true);
  await crashed.sessions.drain();
  assert.deepEqual(crashed.erased,[partition]);
});

test('unconfirmed login on a known card keeps only an isolated browser profile until manually cleared', async () => {
  const f = fixture([card]), guest = {};
  const tab = f.open('remember',f.accounts.find(card.id));
  assert.ok(f.sessions.markUnverified(tab.ctx,guest));
  await f.sessions.release(tab.ctx,undefined,guest);
  const restarted = fixture(f.vault.read(),[tab.plan.partition]);
  assert.equal(restarted.accounts.pick(card.id).loginNeedsReview,true);
  assert.equal(restarted.accounts.pick(card.id).deviceRemembered,false);
  restarted.sessions.forget(restarted.accounts.find(card.id),false);
  await restarted.sessions.drain();
  assert.deepEqual(restarted.erased,[tab.plan.partition]);
});

test('a rejected ticket is discarded while held and cannot return on role confirmation', async () => {
  const f = fixture([card]), guest = {};
  const tab = f.open('remember',f.accounts.find(card.id));
  const ses = f.fromPartition(tab.plan.partition);
  f.sessions.confirm(tab.ctx,qq,'1','一区',null,guest);
  ses.cookies = cookieJar([{domain:'.huoying.qq.com',name:'skey',value:'SYNTHETIC_OLD'}]);
  assert.ok(await f.sessions.captureTicket(tab.ctx,ses,qq));
  f.sessions.markUnverified(tab.ctx,guest);
  assert.ok(f.accounts.find(card.id).sessionTicket);
  assert.equal(f.accounts.pick(card.id).sessionTicket,undefined);
  await f.sessions.clearStaleTicket(tab.ctx,ses);
  assert.ok(f.sessions.confirm(tab.ctx,qq,'1','一区',null,guest));
  assert.equal(f.accounts.find(card.id).sessionTicket,undefined);
});

test('reopening a confirmed card restores QQ Connect alone when the old skey expired and hall identity conflicts', async () => {
  const { QQGAME } = require('../app/src/main/game-runtime');
  const f = fixture([card]);
  const first = f.open('remember', f.accounts.find(card.id));
  const { partition } = first.plan;
  const route = { source: 'qqgame', connect: '1' };
  assert.ok(f.sessions.confirm(first.ctx, qq, '1', '一区', null, {}, route));
  await f.sessions.release(first.ctx);

  // Simulate an older save containing both the original login and a stale hall identity.
  const saved = f.vault.read();
  const domain = '.huoying.qq.com';
  saved.accounts[0].sessionTicket = { skey: 'TEST_OLD', expiresAt: 1, cookies: [
    { domain, name: 'skey', value: 'TEST_OLD' },
    { domain, name: 'openid', value: 'TEST_OPEN' },
    { domain, name: 'access_token', value: 'TEST_LIVE' },
    { domain: '.minigame.qq.com', name: 'p_uin', value: '999999999' },
    { domain: '.minigame.qq.com', name: 'p_skey', value: 'TEST_OTHER' }
  ] };
  const restarted = fixture(saved, [partition]);
  const role = restarted.accounts.find(card.id);
  const owner = {}, jar = cookieJar();
  const ses = restarted.fromPartition(partition);
  ses.cookies = jar;
  const plan = restarted.sessions.prepare(owner, 'tab-9-1', role, role, undefined, QQGAME);
  assert.equal(plan.partition, partition);
  assert.equal(gameLocation(plan.url).url.searchParams.get('iUseQQConnect'), '1');
  assert.ok(await restarted.sessions.restoreTicket(owner, 'tab-9-1'));
  assert.deepEqual(jar.items.map(c => [c.domain, c.name]), [[domain, 'openid'], [domain, 'access_token']]);
  assert.ok(restarted.sessions.authorize(owner, partition, plan.url));
  const ctx = restarted.sessions.attach(owner, ses);
  assert.ok(restarted.sessions.confirm(ctx, qq, '1', '一区', null, {}, route));
  const after = restarted.vault.read();
  assert.deepEqual(after.pendingPartitions, []);
  assert.doesNotMatch(JSON.stringify(after), /TEST_OTHER|TEST_OLD/);
  assert.equal(fixture(after, [partition]).accounts.pick(card.id).deviceRemembered, true);
  await restarted.sessions.release(ctx);
});

async function pendingReentry() {
  const f = fixture([card]), guest = {}, owner = {};
  const old = f.open('remember', f.accounts.find(card.id), owner);
  const route = {source:'qqgame', connect:'1'};
  assert.ok(f.sessions.confirm(old.ctx, qq, '1', '一区', null, guest, route));
  const ses = f.fromPartition(old.plan.partition);
  ses.cookies = cookieJar([{domain:'.huoying.qq.com',name:'skey',value:'SYNTHETIC_SESSION'}]);
  assert.ok(await f.sessions.captureTicket(old.ctx, ses, qq));
  f.sessions.markUnverified(old.ctx, guest);
  const start = (id = 'tab-2000-1', origin = guest) =>
    f.sessions.prepareReentry(owner, id, f.accounts.find(card.id), old.ctx, origin);
  return {...f, guest, owner, old, start};
}

test('re-entry restores the original route into a fresh tab and changes the binding only after confirmation', async () => {
  const f = await pendingReentry();
  const plan = f.start();
  assert.notEqual(plan.partition, f.old.plan.partition);
  const url = new URL(plan.url);
  assert.equal(url.origin,'https://game.huoying.qq.com');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    sFrom:'qqgame', sServerID:'1', zone_id:'1', sServerName:'一区', iUseQQConnect:'1'
  });
  assert.doesNotMatch(JSON.stringify(plan), /SYNTHETIC_SESSION|sessionTicket/);
  assert.equal(f.sessions.authorize(f.owner,plan.partition,plan.url),false);
  const fresh = f.fromPartition(plan.partition);
  fresh.cookies = cookieJar();
  assert.ok(await f.sessions.restoreTicket(f.owner,'tab-2000-1'));
  assert.ok(f.sessions.authorize(f.owner,plan.partition,plan.url));
  const ctx = f.sessions.attach(f.owner,fresh);
  assert.equal(f.accounts.find(card.id).heldPartition, f.old.plan.partition);
  assert.equal(f.old.ctx.revoked,false);
  assert.ok(f.sessions.confirm(ctx,qq,'1','一区',null,{}));
  assert.equal(f.accounts.find(card.id).browserPartition,plan.partition);
  assert.equal(f.old.ctx.revoked,true);
});

test('wrong guest, competing opens and cancellation cannot take the held role', async () => {
  const f = await pendingReentry();
  assert.throws(() => f.start('tab-2000-2',{}), /原标签/);
  f.start();
  assert.throws(() => f.start('tab-2000-2'), /新标签/);
  f.sessions.cancel(f.owner,'tab-2000-1');
  assert.equal(f.accounts.find(card.id).heldPartition,f.old.plan.partition);
  const retry = f.start('tab-2000-3');
  f.sessions.forget(f.accounts.find(card.id),false);
  assert.equal(await f.sessions.restoreTicket(f.owner,'tab-2000-3'),false);
  assert.equal(f.sessions.authorize(f.owner,retry.partition,retry.url),false);
});

test('a late re-entry cannot replace a role already confirmed again in the original tab', async () => {
  const f = await pendingReentry();
  const plan = f.start();
  const fresh = f.fromPartition(plan.partition);
  fresh.cookies = cookieJar();
  await f.sessions.restoreTicket(f.owner,'tab-2000-1');
  assert.ok(f.sessions.authorize(f.owner,plan.partition,plan.url));
  const ctx = f.sessions.attach(f.owner,fresh);
  assert.ok(f.sessions.confirm(f.old.ctx,qq,'1','一区',null,f.guest));
  assert.equal(f.sessions.confirm(ctx,qq,'1','一区',null,{}),false);
  assert.equal(f.accounts.find(card.id).browserPartition,f.old.plan.partition);
});

test('source login during preparation prevents an obsolete re-entry navigation', async () => {
  const f = await pendingReentry();
  const plan = f.start();
  f.fromPartition(plan.partition).cookies = cookieJar();
  await f.sessions.restoreTicket(f.owner,'tab-2000-1');
  assert.ok(f.sessions.confirm(f.old.ctx,qq,'1','一区',null,f.guest));
  assert.equal(f.sessions.authorize(f.owner,plan.partition,plan.url),false);
  f.sessions.cancel(f.owner,'tab-2000-1');
  assert.equal(f.accounts.find(card.id).browserPartition,f.old.plan.partition);
});

test('re-entry timeout cancels only the replacement and permits a fresh attempt', async () => {
  const f = await pendingReentry();
  const first = f.start();
  f.sessions.restoreTicket = () => new Promise(()=>{});
  await assert.rejects(f.sessions.restoreReentry(f.owner,'tab-2000-1',5),/超时/);
  assert.equal(f.sessions.authorize(f.owner,first.partition,first.url),false);
  assert.equal(f.old.ctx.revoked,false);
  assert.notEqual(f.start('tab-2000-2').partition,first.partition);
  f.sessions.cancel(f.owner);
});

test('role confirmation diagnostics distinguish rejection from timeout without identity details', async () => {
  for (const ready of [false,true]) {
    const guest = new EventEmitter();
    guest.isDestroyed = () => false;
    guest.session = {cookies:{get:async ({name}) => [{name,domain:'.qq.com',value:qq}]}};
    const issue = new Promise(resolve => attachLoginMemory(guest,()=>false,()=>{},{
      confirmLogin:()=>ready,delay:0,maxAttempts:1,onLoginIssue:(...args)=>resolve(args)
    }));
    guest.emit('did-navigate',{},'https://game.huoying.qq.com/main.html?sServerID=1');
    assert.deepEqual(await issue,[ready?'loginRejected':'loginTimeout']);
    guest.emit('destroyed');
  }
});

test('multi-account legacy migration isolates each role and retains only confirmed new sessions on reopen', async () => {
  const accounts = Array.from({length:30},(_,i)=>({...card,id:'card-'+i,qq:String(100000000+Math.floor(i/2)),zoneId:String(i%2+1)}));
  const legacy = {format:4,accounts,groups:[group],passwords:{},qqLogins:{}};
  for (const a of accounts) legacy.qqLogins[a.qq]={savedAt:1,marker:'DEMO_ONLY'};
  const f=fixture(legacy);
  assert.equal(f.accounts.legacyMigration,true);
  assert.equal(f.accounts.all().length,30);
  assert.ok(!JSON.stringify(f.vault.read()).includes('DEMO_ONLY'));
  const active=f.open('remember',f.accounts.find('card-0')),guest={};
  f.sessions.markUnverified(active.ctx,guest);
  assert.equal(f.accounts.all().filter(a=>a.loginNeedsReview).length,1);
  const second=f.open('remember',f.accounts.find('card-1'));
  assert.ok(f.sessions.confirm(second.ctx,accounts[1].qq,'2','二区'));
  await f.sessions.release(active.ctx,undefined,guest);
  await f.sessions.release(second.ctx);
  const restart=fixture(f.vault.read(),[active.plan.partition,second.plan.partition]);
  assert.equal(restart.accounts.legacyMigration,false);
  assert.deepEqual(restart.accounts.all().filter(a=>a.deviceRemembered).map(a=>a.id),['card-1']);
  assert.equal(restart.accounts.all().length,30);
  const next=restart.open('remember',restart.accounts.find('card-0'));
  assert.equal(next.plan.url,OFFICIAL);
  assert.notEqual(next.plan.partition,active.plan.partition);
  assert.ok(restart.sessions.confirm(next.ctx,accounts[0].qq,'1','一区'));
  await restart.sessions.release(next.ctx);
  assert.deepEqual(restart.accounts.all().filter(a=>a.deviceRemembered).map(a=>a.id),['card-0','card-1']);
});
