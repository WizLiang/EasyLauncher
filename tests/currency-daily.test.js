'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createCurrencyGainLog,
  createCurrencyLogReader,
  normalizeChange,
  currentDayKey
} = require('../app/src/main/currency-gain-log');
const { startCurrencyMonitor, foregroundCurrency } = require('../app/src/main/currency-monitor');

function temporaryRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-currency-'));
}

test('currency changes are normalized and ignore unchanged or invalid balances', () => {
  const at = Date.parse('2026-12-24T10:30:45+08:00');
  assert.deepEqual(normalizeChange('money', 1000, 1250, at), {
    time: '2026-12-24 10:30:45',
    timestamp: at,
    currency: 'money',
    label: '铜币',
    oldValue: 1000,
    newValue: 1250,
    delta: 250
  });
  assert.equal(normalizeChange('money', 10, 10), null);
  assert.equal(normalizeChange('unknown', 10, 20), null);
  assert.equal(normalizeChange('dianquan', '10', 20), null);
  assert.equal(normalizeChange('dianquan', 1.5, 2), null);
});

test('currency journal records by Beijing day and reader summarizes income and spending', async t => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const log = createCurrencyGainLog(root);
  const at = Date.parse('2026-12-24T10:30:45+08:00');

  assert.ok(await log.record('2010198423-25区', {
    currency: 'money', oldValue: 1000, newValue: 1300, timestamp: at
  }));
  await log.record('2010198423-25区', {
    currency: 'money', oldValue: 1300, newValue: 900, timestamp: at + 60000
  });
  await log.record('2010198423-25', {
    currency: 'dianquan', oldValue: 80, newValue: 120, timestamp: at + 120000
  });
  assert.equal(await log.record('bad-key', {
    currency: 'money', oldValue: 1, newValue: 2
  }), null);

  const reader = createCurrencyLogReader(root);
  const identities = await reader.identities();
  assert.deepEqual(identities, [{ qq: '2010198423', zone: '25' }]);
  assert.deepEqual(await reader.dates('2010198423', '25'), ['2026-12-24']);

  const day = await reader.readDay('2010198423', '25', '2026-12-24');
  assert.equal(day.records.length, 3);
  const latest = await reader.readDay('2010198423', '25', '2026-12-24', 1);
  assert.deepEqual(latest.records, day.records.slice(-1));
  assert.equal(latest.total, 3);
  assert.deepEqual(latest.summary, day.summary);
  assert.equal(log.revision, 3);
  assert.equal(day.summary.money.gains, 300);
  assert.equal(day.summary.money.spent, 400);
  assert.equal(day.summary.money.net, -100);
  assert.deepEqual([day.summary.money.opening, day.summary.money.closing], [1000, 900]);
  assert.equal(day.summary.dianquan.gains, 40);
  assert.equal(day.summary.dianquan.spent, 0);

  const file = path.join(root, '货币变化日志', '2010198423-25-2026-12-24.jsonl');
  assert.ok(fs.existsSync(file));
  assert.equal(currentDayKey(new Date(at)), '2026-12-24');
});

test('moving the journal folder while running recreates it on the next change without duplicate appends', async t => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const warnings = [];
  const log = createCurrencyGainLog(root, message => warnings.push(message));
  const at = Date.parse('2026-12-24T10:30:45+08:00');
  const record = n => log.record('1-2', {
    currency: 'money', oldValue: n, newValue: n + 1, timestamp: at + n
  });
  await record(1);
  fs.renameSync(log.directory, path.join(root, 'archive'));
  await Promise.all([record(2), record(3)]);
  const { records } = await createCurrencyLogReader(root).readDay('1', '2', '2026-12-24');
  assert.deepEqual(records.map(item => item.oldValue), [2, 3]);
  assert.equal(log.revision, 3);
  assert.deepEqual(warnings, []);
});

function monitorFixture(samples, key = '2010198423-25区') {
  let poll;
  const controller = {
    readyContexts: new Set([1]),
    combatPowerKey: () => key,
    api: {
      async sendCommand() {
        const sample = samples.shift();
        if (sample instanceof Error) throw sample;
        return { result: { value: sample } };
      }
    }
  };
  const changes = [];
  const stop = startCurrencyMonitor({
    controller,
    now: () => 1234567890000,
    eligible: () => true,
    schedule: fn => { poll = fn; },
    onChange: async (roleKey, change) => changes.push([roleKey, change])
  });
  return { poll: () => poll(), changes, stop };
}

test('currency monitor establishes a baseline and reports only later balance changes', async () => {
  const fixture = monitorFixture([
    { uin: '2010198423', money: 1000, dianquan: 80 },
    { uin: '2010198423', money: 1250, dianquan: 80 },
    { uin: '2010198423', money: 1250, dianquan: 60 }
  ]);

  await fixture.poll();
  assert.deepEqual(fixture.changes, []);
  await fixture.poll();
  assert.deepEqual(fixture.changes, [[
    '2010198423-25区',
    { currency: 'money', oldValue: 1000, newValue: 1250, timestamp: 1234567890000 }
  ]]);
  await fixture.poll();
  assert.equal(fixture.changes.length, 2);
  assert.deepEqual(fixture.changes[1][1], {
    currency: 'dianquan', oldValue: 80, newValue: 60, timestamp: 1234567890000
  });
  fixture.stop();
});

test('one balance sample stays on one Beijing date when the first write crosses midnight', async t => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const log = createCurrencyGainLog(root), reader = createCurrencyLogReader(root);
  const sampled = Date.parse('2026-12-24T23:59:59.900+08:00');
  let time = sampled, poll, value = 10;
  const stop = startCurrencyMonitor({
    now: () => time, eligible: () => true, schedule: fn => { poll = fn; },
    controller: {
      readyContexts: new Set([1]), currencyKey: () => '1-2区',
      api: { async sendCommand() { return { result: { value: { money: value, dianquan: value } } }; } }
    },
    onChange: async (key, change) => {
      const written = await log.record(key, change);
      time += 200;
      return written;
    }
  });
  t.after(stop);
  await poll();
  value++;
  await poll();
  const day = await reader.readDay('1', '2', '2026-12-24');
  assert.deepEqual(day.records.map(record => record.timestamp), [sampled, sampled]);
  assert.equal((await reader.readDay('1', '2', '2026-12-25')).total, 0);
});

test('failed journal writes retain the previous balance for a later retry', async () => {
  let fail = true;
  const samples = [100, 130, 130, 140];
  const writes = [];
  let notifications = 0;
  let poll;
  const controller = {
    readyContexts: new Set([1]),
    combatPowerKey: () => '2010198423-25区',
    api: {
      async sendCommand() {
        return { result: { value: { money: samples.shift(), dianquan: 1 } } };
      }
    }
  };
  const stop = startCurrencyMonitor({
    controller,
    eligible: () => true,
    schedule: fn => { poll = fn; },
    onRecorded: () => { notifications++; },
    onChange: async (_key, change) => {
      writes.push(change.newValue);
      if (fail) throw new Error('disk locked');
    }
  });

  await poll();
  await poll();
  await poll();
  fail = false;
  await poll();
  assert.deepEqual(writes, [130, 130, 140]);
  assert.equal(notifications, 1);
  stop();
});

test('first read is immediate, manual reads join a poll and notify once after both balances are saved', async t => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const log = createCurrencyGainLog(root);
  let active = 7, time = Date.now(), next, reads = 0;
  const events = [];
  const monitor = foregroundCurrency(() => active);
  const stop = monitor.bind({
    guest: { id: 7 }, eligible: () => active === 7, now: () => time,
    schedule: (fn, delay) => { next = { fn, delay }; },
    controller: {
      readyContexts: new Set([1]), combatPowerKey: () => '1-2区',
      api: { async sendCommand() {
        reads++;
        return { result: { value: reads === 1 ? { money: 0, dianquan: 80 } : { money: 70, dianquan: 0 } } };
      } }
    },
    onChange: (key, change) => log.record(key, change),
    onRecorded: (...args) => events.push([log.revision, args])
  });
  assert.equal(next.delay, 0);
  await next.fn();
  assert.equal(next.delay, 3000);
  assert.deepEqual(events, []);
  await monitor.refresh(8);
  assert.equal(reads, 1);
  await Promise.all([monitor.refresh(7), monitor.refresh(7), next.fn()]);
  assert.equal(reads, 2);
  assert.deepEqual(events, [[2, []]]);
  assert.equal((await createCurrencyLogReader(root).readDay('1', '2',currentDayKey(new Date(time)))).total, 2);
  time += 100;
  await monitor.refresh(7);
  assert.equal(reads, 2);
  time += 500;
  await monitor.refresh(7);
  assert.equal(reads, 3);
  assert.equal(events.length, 1);
  active = null;
  await monitor.refresh(7);
  active = 7;
  stop();
  await monitor.refresh(7);
  assert.equal(reads, 3);
});

test('returning to a role waits for its unfinished write and never counts a change twice', async () => {
  let active = 1, poll, money = 100, finish;
  const writes = [];
  const monitor = foregroundCurrency(() => active);
  const stop = monitor.bind({
    guest: { id: 1 }, eligible: () => active === 1,
    schedule: fn => { poll = fn; },
    controller: { readyContexts: new Set([1]), combatPowerKey: () => '1-2区',
      api: { sendCommand: async () => ({ result: { value: { money } } }) } },
    onChange: async (_key, change) => {
      writes.push([change.oldValue, change.newValue]);
      if (writes.length === 1) await new Promise(resolve => { finish = resolve; });
    }
  });
  await poll();
  money = 130;
  const writing = poll();
  await new Promise(resolve => setImmediate(resolve));
  active = null;
  monitor.sync();
  active = 1;
  monitor.sync();
  money = 160;
  const returning = poll();
  finish();
  await Promise.all([writing, returning]);
  stop();
  assert.deepEqual(writes, [[100, 130], [130, 160]]);
});

function currencyTabs(t, beforeWrite = async () => {}) {
  const root = temporaryRoot();
  const log = createCurrencyGainLog(root);
  const reader = createCurrencyLogReader(root);
  const time = Date.parse('2026-12-24T12:00:00+08:00');
  let active = null;
  const monitor = foregroundCurrency(() => active);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  function tab(id, zone = '2') {
    let poll, money;
    const stop = monitor.bind({
      guest: { id }, roleKey: '1:' + zone, now: () => time,
      eligible: () => active === id,
      schedule: fn => { poll = fn; },
      controller: {
        readyContexts: new Set([1]), combatPowerKey: () => '1-' + zone + '区',
        api: { sendCommand: async () => ({ result: { value: { money, dianquan: 80 } } }) }
      },
      async onChange(key, change) {
        await beforeWrite(id, change);
        return log.record(key, change);
      }
    });
    t.after(stop);
    return {
      stop,
      sample(value) {
        active = id;
        monitor.sync();
        money = value;
        return poll();
      }
    };
  }

  return {
    tab,
    disable() { active = null; monitor.sync(true); },
    day: (zone = '2') => reader.readDay('1', zone, currentDayKey(new Date(time)))
  };
}

test('two tabs for the same verified role record one change, independently of other zones', async t => {
  const { tab, day } = currencyTabs(t);
  const a = tab(1), b = tab(2), other = tab(3, '3');
  await a.sample(100);
  await b.sample(100);
  await other.sample(900);
  await a.sample(130);
  await b.sample(130);
  await other.sample(870);
  const changes = await day();
  assert.deepEqual(changes.records.map(record => record.delta), [30]);
  assert.equal(changes.summary.money.net, 30);
  assert.equal((await day('3')).summary.money.net, -30);
});

function tabsWithDelayedWrite(t) {
  let release, started;
  const writing = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const tabs = currencyTabs(t, async id => {
    if (id === 1) { started(); await gate; }
  });
  return { ...tabs, writing, release };
}

test('a second tab waits for an unfinished write even after the source tab closes', async t => {
  const { tab, day, writing, release } = tabsWithDelayedWrite(t);
  const a = tab(1), b = tab(2);
  await a.sample(100);
  await b.sample(100);
  const first = a.sample(130);
  await writing;
  a.stop();
  const second = b.sample(160);
  release();
  await Promise.all([first, second]);
  assert.deepEqual((await day()).records.map(r => [r.oldValue, r.newValue]), [[100, 130], [130, 160]]);
});

test('opt-out resets shared balances and closing the last tab drops the role baseline', async t => {
  const { tab, disable, day } = currencyTabs(t);
  const a = tab(1), b = tab(2);
  await a.sample(100);
  await b.sample(100);
  disable();
  await a.sample(700);
  await b.sample(740);
  await a.sample(780);
  b.stop();
  a.stop();
  const fresh = tab(3);
  await fresh.sample(900);
  await fresh.sample(880);
  assert.deepEqual((await day()).records.map(r => r.delta), [40, 40, -20]);
});

test('a write that finishes after opt-out cannot restore a previous role balance', async t => {
  const { tab, day, disable, writing, release } = tabsWithDelayedWrite(t);
  const a = tab(1), b = tab(2);
  await a.sample(100);
  const first = a.sample(130);
  await writing;
  disable();
  const resumed = b.sample(500);
  release();
  await Promise.all([first, resumed]);
  await b.sample(507);
  assert.deepEqual((await day()).records.map(r => r.delta), [30, 7]);
});

test('currency IPC, preload, toolbar and Flash bridge are wired into the game window', () => {
  const read = relative => fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
  const application = read('app/src/main/application.js');
  const preload = read('app/src/preload/bridge.js');
  const html = read('app/src/renderer/game.html');
  const game = read('app/src/renderer/game.js');
  const settingsHtml = read('app/src/renderer/launcher.html');
  const bridge = JSON.parse(read('app/src/main/combat-power-bridge.json'));
  const abc = Buffer.from(bridge.abc, 'base64');

  assert.match(application, /handle\('currency-log'/);
  assert.match(application, /currency\.bind\(\{\s*guest, controller, roleKey: qq \+ ':' \+ zoneId/);
  assert.match(application, /selectedGuests\.set\(win,guest\.id\)[^}]+currency\.sync\(\)/);
  assert.match(application, /recordCurrencyChanges/);
  assert.match(preload, /invoke\.add\('currency-log'\)/);
  assert.match(preload, /receive\.add\('currency-log-changed'\)/);
  assert.match(application, /onRecorded: \(\) => broadcast\('currency-log-changed'\)/);
  assert.match(game, /on\('currency-log-changed', \(\) => window\.EasyCurrencyPanel\.changed\(\)\)/);
  assert.match(html, /id="btn-currency-log"/);
  assert.match(html, /src="currency-panel\.js"/);
  assert.match(game, /EasyCurrencyPanel\.open/);
  assert.match(game, /EasyCurrencyPanel\.dismiss/);
  assert.match(settingsHtml, /id="recordCurrencyChanges"/);
  assert.ok(abc.includes(Buffer.from('currencySnapshot')));
  assert.ok(abc.includes(Buffer.from('dianquan')));
});

test('foreground switches retain independent balances and opt-out clears them', async () => {
  let active = 1;
  const monitor = foregroundCurrency(() => active);
  const changes = [];
  function bind(id) {
    let poll, money;
    monitor.bind({
      guest: { id },
      controller: { readyContexts: new Set([1]), combatPowerKey: () => id,
        api: { sendCommand: async () => ({ result: { value: { money } } }) } },
      eligible: () => active === id,
      schedule: fn => { poll = fn; },
      onChange: (key, event) => changes.push([key, event.newValue - event.oldValue])
    });
    return value => { money = value; return poll(); };
  }
  const a = bind(1), b = bind(2);
  await a(100);
  active = 2;
  monitor.sync();
  await b(800);
  await b(700);
  active = null;
  monitor.sync();
  active = 2;
  monitor.sync();
  await b(750);
  active = 1;
  monitor.sync();
  await a(101);
  active = null;
  monitor.sync(true);
  active = 1;
  monitor.sync();
  await a(0);
  assert.deepEqual(changes, [[2, -100], [2, 50], [1, 1]]);
});

test('an interrupted line cannot consume the next complete change', async t => {
  const root = temporaryRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const log = createCurrencyGainLog(root);
  fs.mkdirSync(log.directory);
  fs.writeFileSync(path.join(log.directory, '1-2-2026-12-24.jsonl'), '{"time":');
  await log.record('1-2', { currency: 'money', oldValue: 2, newValue: 0, timestamp: Date.parse('2026-12-24T09:00:00Z') });
  const day = await createCurrencyLogReader(root).readDay('1', '2', '2026-12-24');
  assert.equal(day.summary.money.closing, 0);
  assert.equal(day.summary.dianquan.closing, null);
  assert.equal(day.records.length, 1);
});

test('Flash currency expression calls only the balance command and ignores battle snapshots', async () => {
  const { readCurrency } = require('../app/src/main/currency-monitor');
  const url = 'https://game.huoying.qq.com/main.html?sServerID=2';
  let raw = JSON.stringify({ money: 123, dianquan: 0, uin: '1' });
  const movie = { easyCombatPower(action, arg) {
    assert.deepEqual([action, arg], ['currency', '']);
    return raw;
  } };
  const controller = { readyContexts: new Set([7]), api: { async sendCommand(method, params) {
    assert.equal(method, 'Runtime.evaluate');
    assert.equal(params.contextId, 7);
    const value = require('node:vm').runInNewContext(params.expression, {
      URL, location: { href: url + '&ignored=1' }, document: { querySelectorAll: () => [movie] }
    });
    return { result: { value } };
  } } };
  assert.deepEqual({ ...await readCurrency(controller) }, { money: 123, dianquan: 0, uin: '1', url });
  raw = '';
  assert.equal(await readCurrency(controller), null);
});

test('repeated Flash failures log once until recovery without exposing the exception', async () => {
  let poll, warnings = 0;
  const samples = [false, false, true, false];
  const stop = startCurrencyMonitor({
    controller: { readyContexts: new Set([1]), combatPowerKey: () => '1-2',
      api: { sendCommand: async () => samples.shift() ? { result: { value: { money: 1 } } } : { exceptionDetails: {} } } },
    eligible: () => true, schedule: fn => { poll = fn; },
    onError: (...args) => { assert.equal(args.length, 0); warnings++; }
  });
  while (samples.length) await poll();
  stop();
  assert.equal(warnings, 2);
});

test('display unknown balances separately from zero and render sampled values as text', () => {
  const source = fs.readFileSync(path.join(__dirname, '../app/src/renderer/currency-panel.js'), 'utf8');
  const window = {};
  require('node:vm').runInNewContext(source.replace('return { open,', 'return { formatNumber, open,'), { window });
  assert.equal(window.EasyCurrencyPanel.formatNumber(null), '—');
  assert.equal(window.EasyCurrencyPanel.formatNumber(0), '0');
  assert.doesNotMatch(source.slice(source.indexOf('function render(data)')), /\.innerHTML\s*=/);
});
