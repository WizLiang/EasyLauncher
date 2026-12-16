'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { FairyActivity, activityWindow, decide, MAX_ENTER_ATTEMPTS } = require('../app/src/main/fairy-activity');

function makeClock(initialMs) {
  let now = initialMs;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => now,
    advance(ms) { now += ms; },
    setNow(ms) { now = ms; },
    setTimeout(fn, delay) {
      const id = nextId++;
      timers.set(id, { id, fn, delay, at: now + delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    pending() {
      return [...timers.values()].sort((a, b) => a.at - b.at);
    },
    async runNext() {
      const list = this.pending();
      assert.ok(list.length > 0, 'expected a scheduled timer');
      const job = list[0];
      timers.delete(job.id);
      if (job.at > now) now = job.at;
      await job.fn();
      return job;
    }
  };
}

function makeState(overrides = {}) {
  return {
    phase: 1,
    player: 1,
    camp: 0,
    auto: true,
    now: 1000,
    open: 1300,
    enterEnd: 2500,
    signupPresent: false,
    reconnectTimes: 0,
    reconnectTooLate: false,
    entered: false,
    busy: false,
    ...overrides
  };
}

function parseAction(expression) {
  // Expression ends with )("battlefield","query","<token>")
  const match = /\("([^"]+)","([^"]+)","([^"]+)"\)$/.exec(expression);
  assert.ok(match, 'unexpected Runtime.evaluate expression: ' + expression);
  return { kind: match[1], action: match[2], token: match[3] };
}

test('decide re-enables auto even past local signupEnd skew and enforces server signup deadline', () => {
  const start = Date.parse('2026-12-15T19:30:00+08:00'); // Tuesday battlefield
  const win = activityWindow(start + 60000);

  // Registered player whose auto-enter was reset right around 19:40:00 with +15s PC clock skew
  assert.equal(
    decide(win, makeState({ phase: 1, player: 1, auto: false, now: 1295, open: 1300 }), win.signupEnd + 15000),
    'auto'
  );

  // Unregistered player: server still open within skew grace -> signup
  assert.equal(
    decide(win, makeState({ phase: 1, player: 0, auto: false, now: 1295, open: 1300 }), win.signupEnd + 15000),
    'signup'
  );

  // Unregistered player: server says registration closed -> done
  assert.equal(
    decide(win, makeState({ phase: 1, player: 0, auto: false, now: 1300, open: 1300 }), win.signupEnd - 5000),
    'done'
  );

  // Unregistered player: local clock far past skew grace -> done
  assert.equal(
    decide(win, makeState({ phase: 1, player: 0, auto: false, now: 1295, open: 1300 }), win.signupEnd + 125000),
    'done'
  );

  // Phase 2 eligibility guards remain intact
  assert.equal(decide(win, makeState({ phase: 2, player: 1, signupPresent: true }), win.signupEnd + 5000), 'done');
  assert.equal(decide(win, makeState({ phase: 2, player: 1, enterEnd: 1000, now: 1000 }), win.signupEnd + 5000), 'done');
  assert.equal(decide(win, makeState({ phase: 2, player: 1, reconnectTimes: 1 }), win.signupEnd + 5000), 'done');
  assert.equal(decide(win, makeState({ phase: 2, player: 1, busy: true }), win.signupEnd + 5000), 'wait');
  assert.equal(decide(win, makeState({ phase: 2, player: 1, busy: false }), win.signupEnd + 5000), 'enter');
});

test('phase 1 guards against silent auto-enter reset and reconnect/reload reset with tightened cadence', async () => {
  const base = Date.parse('2026-12-15T19:31:00+08:00');
  const clock = makeClock(base);
  const logs = [];
  const actions = [];
  let serverState = makeState({ phase: 1, player: 1, auto: true, now: 1000, open: 1540 });

  const api = {
    async sendCommand(_method, params) {
      const call = parseAction(params.expression);
      actions.push(call.action);
      if (call.action === 'query') return { result: { value: { status: 'ok', state: { ...serverState } } } };
      if (call.action === 'auto') {
        serverState = { ...serverState, auto: true };
        return { result: { value: { status: 'ok' } } };
      }
      return { result: { value: { status: 'error' } } };
    }
  };

  const fairy = new FairyActivity(api, () => [1], msg => logs.push(msg), clock);
  fairy.start();

  // Initial query sees auto=true with 540s remaining -> rechecks in 15s (not 60s)
  await clock.runNext();
  assert.equal(clock.pending()[0].delay, 15000);

  // Simulate silent in-Flash disconnect clearing autoPoll
  serverState = { ...serverState, auto: false, now: 1015 };
  await clock.runNext(); // query -> schedules 'auto' in 1s
  assert.equal(clock.pending()[0].delay, 1000);
  await clock.runNext(); // auto -> re-enables and logs reset recovery
  assert.ok(actions.includes('auto'));
  assert.ok(logs.some(line => line.includes('检测到自动进入已重置')));

  // Simulate page reload (stop + start) while keeping the same role's completed Set
  logs.length = 0;
  fairy.stop();
  serverState = { ...serverState, auto: false, now: 1510, open: 1540 }; // 30s left before opening
  fairy.start();
  await clock.runNext(); // query
  await clock.runNext(); // auto
  assert.ok(logs.some(line => line.includes('检测到自动进入已重置')));

  // Confirm near-open cadence tightens to 3s when <= 45s left
  await clock.runNext(); // query with auto=true, 30s left
  assert.equal(clock.pending()[0].delay, 3000);

  fairy.stop();
});

test('role switch isolates autoArmed and enterAttempts across roles on the same tab', async () => {
  const base = Date.parse('2026-12-15T19:40:10+08:00');
  const clock = makeClock(base);
  const logs = [];
  let roleState = makeState({ phase: 2, player: 1, auto: true, now: 1610, open: 1600, enterEnd: 2500 });

  const api = {
    async sendCommand(_method, params) {
      const call = parseAction(params.expression);
      if (call.action === 'query') return { result: { value: { status: 'ok', state: { ...roleState } } } };
      return { result: { value: { status: 'ok' } } };
    }
  };

  const fairy = new FairyActivity(api, () => [1], msg => logs.push(msg), clock);
  const roleA = new Set();
  const roleB = new Set();
  fairy.completed = roleA;
  fairy.start();

  // Role A tries entering once
  await clock.runNext(); // query -> enter
  await clock.runNext(); // enter #1
  assert.equal(fairy.progressFor(activityWindow(clock.now()).key).enterAttempts, 1);

  // Switch tab to Role B (different completed Set)
  fairy.stop();
  fairy.completed = roleB;
  roleState = makeState({ phase: 1, player: 1, auto: false, now: 1550, open: 1600 });
  clock.setNow(Date.parse('2026-12-15T19:39:10+08:00'));
  fairy.start();
  await clock.runNext(); // query -> auto
  await clock.runNext(); // auto
  assert.equal(fairy.progressFor(activityWindow(clock.now()).key).enterAttempts, 0);
  // Role B's first auto-enable should not log a false reset message
  assert.ok(!logs.some(line => line.includes('检测到自动进入已重置')));
  fairy.stop();
});

test('phase 2 retries congested entries quickly, polls busy every 3s, and stops at MAX_ENTER_ATTEMPTS', async () => {
  const base = Date.parse('2026-12-15T19:40:05+08:00');
  const clock = makeClock(base);
  const logs = [];
  let enterCount = 0;
  let busy = true;
  let failOnce = false;

  const api = {
    async sendCommand(_method, params) {
      const call = parseAction(params.expression);
      if (failOnce) {
        failOnce = false;
        return { result: { value: { status: 'error' } } };
      }
      if (call.action === 'query') {
        return {
          result: {
            value: {
              status: 'ok',
              state: makeState({ phase: 2, player: 1, busy, now: 1605 + enterCount * 4, open: 1600, enterEnd: 2800 })
            }
          }
        };
      }
      if (call.action === 'enter') {
        enterCount++;
        return { result: { value: { status: 'ok' } } };
      }
      return { result: { value: { status: 'error' } } };
    }
  };

  const fairy = new FairyActivity(api, () => [1], msg => logs.push(msg), clock);
  fairy.start();

  // Busy during opening -> polls every 3s (not 15s)
  await clock.runNext();
  assert.equal(clock.pending()[0].delay, 3000);

  // Transient error during opening -> fast 5s backoff (not 15s/60s)
  busy = false;
  failOnce = true;
  await clock.runNext();
  assert.equal(clock.pending()[0].delay, 5000);

  // Drive all MAX_ENTER_ATTEMPTS attempts without entering -> stops cleanly at cap
  for (let i = 0; i < MAX_ENTER_ATTEMPTS; i++) {
    await clock.runNext(); // query -> schedules enter (1s)
    assert.equal(clock.pending()[0].delay, 1000);
    await clock.runNext(); // enter -> schedules query (4s)
    assert.equal(clock.pending()[0].delay, 4000);
  }
  assert.equal(enterCount, MAX_ENTER_ATTEMPTS);

  // Next query sees still not entered -> finishes with cap log and marks event completed
  await clock.runNext();
  const win = activityWindow(base);
  assert.ok(fairy.completed.has(win.key));
  assert.ok(logs.some(line => line.includes('已补试进入 ' + MAX_ENTER_ATTEMPTS + ' 次')));
  fairy.stop();
});

test('stop during in-flight evaluation ignores late response and schedules nothing', async () => {
  const base = Date.parse('2026-12-15T19:40:05+08:00');
  const clock = makeClock(base);
  let resolveEval;
  const api = {
    sendCommand() {
      return new Promise(resolve => { resolveEval = resolve; });
    }
  };
  const fairy = new FairyActivity(api, () => [1], () => {}, clock);
  fairy.start();
  const pendingTick = clock.runNext();
  fairy.stop();
  resolveEval({ result: { value: { status: 'ok', state: makeState({ phase: 2, player: 1 }) } } });
  await pendingTick;
  assert.equal(clock.pending().length, 0);
  assert.equal(fairy.completed.size, 0);
});
