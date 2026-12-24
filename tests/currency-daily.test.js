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
const { startCurrencyMonitor } = require('../app/src/main/currency-monitor');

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

test('currency journal records by Beijing day and reader summarizes income and spending', async () => {
  const root = temporaryRoot();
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
    { currency: 'money', oldValue: 1000, newValue: 1250 }
  ]]);
  await fixture.poll();
  assert.equal(fixture.changes.length, 2);
  assert.deepEqual(fixture.changes[1][1], {
    currency: 'dianquan', oldValue: 80, newValue: 60
  });
  fixture.stop();
});

test('failed journal writes retain the previous balance for a later retry', async () => {
  let fail = true;
  const samples = [100, 130, 130, 140];
  const writes = [];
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
  stop();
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
  assert.match(application, /currency\.bind\(/);
  assert.match(application, /recordCurrencyChanges/);
  assert.match(preload, /invoke\.add\('currency-log'\)/);
  assert.match(html, /id="btn-currency-log"/);
  assert.match(html, /src="currency-panel\.js"/);
  assert.match(game, /EasyCurrencyPanel\.open/);
  assert.match(game, /EasyCurrencyPanel\.dismiss/);
  assert.match(settingsHtml, /id="recordCurrencyChanges"/);
  assert.ok(abc.includes(Buffer.from('currencySnapshot')));
  assert.ok(abc.includes(Buffer.from('dianquan')));
});
