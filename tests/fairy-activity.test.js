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
  const match = /\("([^"]+)","([^"]+)","([^"]+)"\)$/.exec(expression);
  assert.ok(match, 'unexpected Runtime.evaluate expression: ' + expression);
  return { kind: match[1], action: match[2], token: match[3] };
}

test('fairy activity never leaves on an ineligible, unrelated busy or cancelled spring read', async () => {
  for (const reason of ['ineligible', 'battle', 'stop']) {
    const clock = makeClock(Date.parse('2026-12-15T19:42:00+08:00'));
    const state = makeState({phase:2, player:reason==='ineligible'?0:1, busy:true, auto:false});
    const fairy = new FairyActivity({async sendCommand() {
      return {result:{value:{status:'ok', state}}};
    }}, () => [1], () => {}, clock);
    let reads = 0, claims = 0;
    fairy.priority = {
      ui:{async read(){
        reads++;
        if (reason==='stop') fairy.stop();
        return reason==='battle'?'busy':'spring';
      }},
      claim(){ claims++; },
      finish(){}
    };
    fairy.start();
    await fairy.tick();
    assert.equal(reads, reason==='ineligible'?0:1);
    assert.equal(claims, 0);
    if (reason==='stop') assert.equal(clock.pending().length, 0);
  }
});

test('decide re-enables auto across local signupEnd skew and phase-1 reconnect, while strictly enforcing signup cutoff', () => {
  const start = Date.parse('2026-12-15T19:30:00+08:00'); // Tuesday battlefield
  const win = activityWindow(start + 60000);

  // Registered player whose auto-enter was reset right around 19:40:00 with +15s PC clock skew
  assert.equal(
    decide(win, makeState({ phase: 1, player: 1, auto: false, now: 1295, open: 1300 }), win.signupEnd + 15000),
    'auto'
  );

  // Registered player in phase 1 after reconnect (reconnectTimes > 0) still re-arms auto-enter
  assert.equal(
    decide(win, makeState({ phase: 1, player: 1, auto: false, reconnectTimes: 1, now: 1100, open: 1300 }), win.start + 120000),
    'auto'
  );

  // Unregistered player before signupEnd & server open -> signup
  assert.equal(
    decide(win, makeState({ phase: 1, player: 0, auto: false, now: 1200, open: 1300 }), win.signupEnd - 5000),
    'signup'
  );

  // Unregistered player at/past local signupEnd -> done (never sends late signup)
  assert.equal(
    decide(win, makeState({ phase: 1, player: 0, auto: false, now: 1295, open: 1300 }), win.signupEnd),
    'done'
  );

  // Unregistered player when server open already reached -> done
  assert.equal(
    decide(win, makeState({ phase: 1, player: 0, auto: false, now: 1300, open: 1300 }), win.signupEnd - 5000),
    'done'
  );

  // Phase 2 eligibility guards remain intact (including reconnectTimes > 0)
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

test('role switch isolates both autoArmed and enterAttempts across roles on the same tab', async () => {
  const base = Date.parse('2026-12-15T19:35:00+08:00');
  const clock = makeClock(base);
  const logs = [];
  let roleState = makeState({ phase: 1, player: 1, auto: false, now: 1300, open: 1600 });

  const api = {
    async sendCommand(_method, params) {
      const call = parseAction(params.expression);
      if (call.action === 'query') return { result: { value: { status: 'ok', state: { ...roleState } } } };
      if (call.action === 'auto') {
        roleState = { ...roleState, auto: true };
        return { result: { value: { status: 'ok' } } };
      }
      return { result: { value: { status: 'ok' } } };
    }
  };

  const fairy = new FairyActivity(api, () => [1], msg => logs.push(msg), clock);
  const roleA = new Set();
  const roleB = new Set();
  fairy.completed = roleA;
  fairy.start();

  // Role A arms autoArmed in phase 1
  await clock.runNext(); // query -> auto
  await clock.runNext(); // auto -> sets Role A autoArmed = true
  const winKey = activityWindow(clock.now()).key;
  assert.equal(fairy.progressFor(winKey).autoArmed, true);

  // Role A advances to phase 2 and attempts entering once
  clock.setNow(Date.parse('2026-12-15T19:40:10+08:00'));
  roleState = makeState({ phase: 2, player: 1, auto: true, now: 1610, open: 1600, enterEnd: 2500 });
  await clock.runNext(); // query -> enter
  await clock.runNext(); // enter #1
  assert.equal(fairy.progressFor(winKey).enterAttempts, 1);

  // Switch tab to Role B (different completed Set) during phase 1
  logs.length = 0;
  fairy.stop();
  fairy.completed = roleB;
  clock.setNow(Date.parse('2026-12-15T19:36:00+08:00'));
  roleState = makeState({ phase: 1, player: 1, auto: false, now: 1360, open: 1600 });
  fairy.start();
  await clock.runNext(); // query -> auto
  await clock.runNext(); // auto -> Role B's first arm must NOT inherit Role A's autoArmed or enterAttempts
  assert.equal(fairy.progressFor(winKey).enterAttempts, 0);
  assert.equal(fairy.progressFor(winKey).autoArmed, true);
  assert.ok(!logs.some(line => line.includes('检测到自动进入已重置')));
  assert.ok(logs.some(line => line.includes('已请求开启游戏自动进入')));
  fairy.stop();
});

test('multiple tabs sharing the same role share the MAX_ENTER_ATTEMPTS cap', async () => {
  const base = Date.parse('2026-12-15T19:40:05+08:00');
  const clockA = makeClock(base);
  const clockB = makeClock(base);
  const sharedCompleted = new Set();
  let totalEnters = 0;

  const makeApi = () => ({
    async sendCommand(_method, params) {
      const call = parseAction(params.expression);
      if (call.action === 'query') {
        return {
          result: {
            value: {
              status: 'ok',
              state: makeState({ phase: 2, player: 1, busy: false, now: 1605 + totalEnters * 2, open: 1600, enterEnd: 2800 })
            }
          }
        };
      }
      if (call.action === 'enter') {
        totalEnters++;
        return { result: { value: { status: 'ok' } } };
      }
      return { result: { value: { status: 'error' } } };
    }
  });

  const tabA = new FairyActivity(makeApi(), () => [1], () => {}, clockA);
  const tabB = new FairyActivity(makeApi(), () => [2], () => {}, clockB);
  tabA.completed = sharedCompleted;
  tabB.completed = sharedCompleted;
  tabA.start();
  tabB.start();

  // Interleave enter attempts across both tabs until cap is reached
  for (let i = 0; i < MAX_ENTER_ATTEMPTS / 2; i++) {
    await clockA.runNext(); // query
    await clockA.runNext(); // enter
    await clockB.runNext(); // query
    await clockB.runNext(); // enter
  }
  assert.equal(totalEnters, MAX_ENTER_ATTEMPTS);

  // Next query on either tab stops without exceeding MAX_ENTER_ATTEMPTS
  await clockA.runNext();
  assert.equal(totalEnters, MAX_ENTER_ATTEMPTS);
  assert.ok(sharedCompleted.has(activityWindow(base).key));
  tabA.stop();
  tabB.stop();
});

test('failed, thrown, and pending-polled enter attempts count once each toward MAX_ENTER_ATTEMPTS and busy cannot bypass cap', async () => {
  const base = Date.parse('2026-12-15T19:40:05+08:00');
  const clock = makeClock(base);
  const logs = [];
  let dispatchedEnters = 0;
  let statePolls = 0;
  let busy = false;

  const api = {
    async sendCommand(_method, params) {
      const call = parseAction(params.expression);
      if (call.action === 'query') {
        return {
          result: {
            value: {
              status: 'ok',
              state: makeState({ phase: 2, player: 1, busy, now: 1605 + dispatchedEnters * 5, open: 1600, enterEnd: 2800 })
            }
          }
        };
      }
      if (call.action === 'enter') {
        dispatchedEnters++;
        if (dispatchedEnters === 1) return { result: { value: { status: 'pending' } } };
        if (dispatchedEnters === 2) throw new Error('transient eval failure');
        return { result: { value: { status: 'error' } } };
      }
      if (call.action === 'state') {
        statePolls++;
        // Poll 3 times as pending, then fail with error — must NOT increment enterAttempts again
        return { result: { value: { status: statePolls < 3 ? 'pending' : 'error' } } };
      }
      return { result: { value: { status: 'error' } } };
    }
  };

  const fairy = new FairyActivity(api, () => [1], msg => logs.push(msg), clock);
  fairy.start();

  // Attempt 1: enter -> pending -> 3 state polls -> error (counts as 1, NOT 4)
  await clock.runNext(); // query -> enter
  await clock.runNext(); // enter #1 -> pending
  await clock.runNext(); // state poll 1 -> pending
  await clock.runNext(); // state poll 2 -> pending
  await clock.runNext(); // state poll 3 -> error -> retry(5s)
  assert.equal(dispatchedEnters, 1);
  assert.equal(fairy.progressFor(activityWindow(base).key).enterAttempts, 1);
  assert.equal(clock.pending()[0].delay, 5000);

  // Remaining attempts (including thrown #2 and error #3..#24) all count toward cap
  for (let i = 1; i < MAX_ENTER_ATTEMPTS; i++) {
    await clock.runNext(); // query -> enter
    await clock.runNext(); // enter #i+1 -> throws or error -> retry
  }
  assert.equal(dispatchedEnters, MAX_ENTER_ATTEMPTS);
  assert.equal(fairy.progressFor(activityWindow(base).key).enterAttempts, MAX_ENTER_ATTEMPTS);

  // Even if game now reports busy=true on phase 2, cap still terminates immediately
  busy = true;
  await clock.runNext(); // query -> phase 2 & enterAttempts >= MAX_ENTER_ATTEMPTS -> finish
  assert.ok(fairy.completed.has(activityWindow(base).key));
  assert.ok(logs.some(line => line.includes('已补试进入 ' + MAX_ENTER_ATTEMPTS + ' 次')));
  fairy.stop();
});

test('phase 2 retries congested entries quickly and polls busy every 3s before cap', async () => {
  const base = Date.parse('2026-12-15T19:40:05+08:00');
  const clock = makeClock(base);
  let busy = true;

  const api = {
    async sendCommand(_method, params) {
      const call = parseAction(params.expression);
      if (call.action === 'query') {
        return {
          result: {
            value: {
              status: 'ok',
              state: makeState({ phase: 2, player: 1, busy, now: 1605, open: 1600, enterEnd: 2800 })
            }
          }
        };
      }
      return { result: { value: { status: 'ok' } } };
    }
  };

  const fairy = new FairyActivity(api, () => [1], () => {}, clock);
  fairy.start();

  // Busy during opening -> polls every 3s (not 15s)
  await clock.runNext();
  assert.equal(clock.pending()[0].delay, 3000);

  // Once idle -> enters and rechecks in 4s (not 10s)
  busy = false;
  await clock.runNext(); // query -> schedules enter (1s)
  assert.equal(clock.pending()[0].delay, 1000);
  await clock.runNext(); // enter -> schedules query (4s)
  assert.equal(clock.pending()[0].delay, 4000);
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

test('stopping this fairy window disarms a pending action but continues monitoring the next event',async()=>{
 const clock=makeClock(Date.parse('2026-12-15T19:30:00+08:00'));
 const actions=[];
 const f=new FairyActivity({async sendCommand(_,args){
  actions.push(parseAction(args.expression).action);
  return {result:{value:{status:'ok',state:makeState({player:0})}}};
 }},()=>[1],()=>{},clock);
 f.allowed=()=>true;
 f.start();
 await clock.runNext();
 assert.equal(f.nextAction,'signup');
 f.skipWindow(f.eventKey);
 await clock.runNext();
 assert.deepEqual(actions,['query']);
 assert.ok(f.active);
 assert.ok(clock.pending()[0].at>activityWindow(clock.now()).end);
 await clock.runNext();
 assert.deepEqual(actions,['query','query']);
 f.stop();
});
test('game-side auto entry reserves the daily boundary even when no signup or enter action is needed',async()=>{
 const clock=makeClock(Date.parse('2026-12-15T19:30:00+08:00'));
 const claims=[],actions=[];
 const f=new FairyActivity({async sendCommand(_,args){
  actions.push(parseAction(args.expression).action);
  return {result:{value:{status:'ok',state:makeState()}}};
 }},()=>[1],()=>{},clock);
 f.priority={claim(label,valid,key,slot){claims.push({label,valid,key,slot});return false;},finish(){}};
 f.start();
 await clock.runNext();
 assert.deepEqual(actions,['query']);
 assert.equal(claims.length,1);
 assert.equal(claims[0].key,'battlefield');
 assert.equal(claims[0].slot,activityWindow(clock.now()).key);
 assert.ok(claims[0].valid());
 f.skipWindow(f.eventKey);
 assert.equal(claims[0].valid(),false);
 f.stop();
});
test('a stop during a delayed fairy admission reports the outstanding request and ignores its late reply',async()=>{
 const clock=makeClock(Date.parse('2026-12-15T19:42:00+08:00'));
 const actions=[];
 let reply;
 const f=new FairyActivity({async sendCommand(_,args){
  const {action}=parseAction(args.expression);
  actions.push(action);
  if(action==='enter')return new Promise(resolve=>{reply=resolve;});
  return {result:{value:{status:'ok',state:makeState({phase:2})}}};
 }},()=>[1],()=>{},clock);
 f.start();
 await clock.runNext();
 await clock.runNext();
 assert.deepEqual(actions,['query','enter']);
 assert.equal(f.skipWindow(f.eventKey),true);
 reply({result:{value:{status:'entered'}}});
 await new Promise(resolve=>setImmediate(resolve));
 await clock.runNext();
 assert.deepEqual(actions,['query','enter']);
 assert.ok(clock.pending()[0].at>activityWindow(clock.now()).end);
 f.stop();
});
test('a late game auto-enable reply cannot make a stopped fairy signup safe to resume',async()=>{
 const clock=makeClock(Date.parse('2026-12-15T19:31:00+08:00'));
 const actions=[];
 let reply;
 const f=new FairyActivity({async sendCommand(_,args){
  const {action}=parseAction(args.expression);
  actions.push(action);
  if(action==='auto')return new Promise(resolve=>{reply=resolve;});
  return {result:{value:{status:'ok',state:makeState({auto:false})}}};
 }},()=>[1],()=>{},clock);
 f.start();
 await clock.runNext();
 await clock.runNext();
 assert.deepEqual(actions,['query','auto']);
 assert.equal(f.skipWindow(f.eventKey),true);
 reply({result:{value:{status:'ok'}}});
 await new Promise(resolve=>setImmediate(resolve));
 await clock.runNext();
 assert.deepEqual(actions,['query','auto']);
 f.stop();
});
