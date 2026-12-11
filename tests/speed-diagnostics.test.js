'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {SpeedControl} = require('../app/src/main/speed');

for (const [responses, detail] of [
  [[], '候选 0，检查失败 0，匹配 0'],
  [[{found:false}], '候选 1，检查失败 0，匹配 0'],
  [[{found:false},{found:false}], '候选 2，检查失败 0，匹配 0'],
  [[null], '候选 1，检查失败 1，匹配 0'],
  [[{found:true},null], '候选 2，检查失败 1，匹配 1'],
  [[{found:true},{found:true}], '候选 2，检查失败 0，匹配 2']
]) {
  test(detail, async () => {
    const control = new SpeedControl({}, (...parts) => parts.join('/'), '', () => {}, true);
    const entry = {contents:{id:5}, token:'synthetic', pid:null};
    control.entries.set(5,entry);
    control.mark = async () => 1;
    control.run = async ([operation, pid]) => {
      assert.equal(operation, 'identify');
      return responses[Number(pid)-10];
    };
    const candidates = new Set(responses.map((_, index) => index+10));
    await assert.rejects(control.resolveBindings(null,candidates), error => {
      assert.ok(error.message.includes(detail));
      const detectedWithoutMatch = responses.length > 0 && responses.every(result => result?.found === false);
      assert.equal(error.message.includes('已检测到 Flash'), detectedWithoutMatch);
      assert.equal(error.message.includes('统一控制'), detectedWithoutMatch);
      return true;
    });
    assert.equal(entry.pid,null);
  });
}

test('menu and shortcut failures preserve both tab rates on Wine and native Windows', async () => {
  for (const wine of [true, false]) {
    const control = new SpeedControl({getAppMetrics: () => []}, () => '', '', () => {}, wine);
    control.mode = 'tab';
    for (const [id, rate] of [[1, 1], [2, 3.5]]) {
      control.entries.set(id, {contents: {id, isDestroyed: () => false}, rate});
    }
    control.mark = async () => 1;
    control.run = () => assert.fail('No helper should run without a Flash candidate');
    const message = wine ? /候选 0，检查失败 0，匹配 0/ : /^Error: 无法确认标签的 Flash 进程，未修改任何其他标签，请稍后重试$/;
    await assert.rejects(control.set(4, 1), message);
    await assert.rejects(control.toggle(20, 1), message);
    assert.equal(control.getRate(1), 1);
    assert.equal(control.getRate(2), 3.5);
  }
});

test('ambiguous Wine checks cannot reset a tab, and an explicit restore rechecks an unbound peer', async () => {
  const metrics = [21,22,23,24,25].map(pid => ({pid, type:'Pepper Plugin', creationTime:1000+pid}));
  const control = new SpeedControl({getAppMetrics: () => metrics}, (...parts) => parts.join('/'), '', () => {}, true);
  control.mode = 'tab';
  control.available = () => true;
  control.mark = async () => 1;
  for (const {pid, creationTime} of metrics) {
    control.entries.set(pid, {contents:{id:pid, isDestroyed:() => false}, pid, rate:2, token:'offline-'+pid});
    control.injected.set(pid, creationTime);
    control.applied.set(pid, 2);
  }
  const commands = [];
  let response = pid => pid === 22 ? null : {found:pid === 21};
  control.run = async ([op, pid, , value]) => {
    if (op === 'identify') return response(Number(pid));
    assert.equal(op, 'rate');
    assert.equal(value, '1');
    commands.push(Number(pid));
    return {rate:1};
  };
  control.updateTimer = () => {};
  control.entries.get(21).pid = null; // navigation invalidates the association
  control.entries.get(25).rate = 1;
  control.entries.delete(24);
  metrics[3] = {...metrics[3], creationTime:9000}; // same PID, different instance
  // Neither positive nor negative samples from an incomplete snapshot authorize a write.
  const scanning = control.scan();
  const restoring = control.set(1, 23);
  await Promise.all([assert.rejects(scanning, /检查失败 1，匹配 1/), assert.rejects(restoring, /检查失败/)]);
  assert.deepEqual(commands, []);
  assert.equal(control.entries.get(21).pid, null);
  assert.equal(control.applied.get(21), 2);
  assert.equal(control.applied.get(22), 2);
  response = () => ({found:false});
  await assert.rejects(control.scan(), /匹配 0/);
  control.mark = async () => 0;
  await assert.rejects(control.scan(), /尚未确认/);
  await assert.rejects(control.set(1, 23), /其他标签仍可能使用/);
  assert.deepEqual(commands, []);
  control.mark = async () => 1;
  response = pid => ({found:pid === 22});
  await assert.rejects(control.set(1, 22), /其他标签仍可能使用/);
  assert.deepEqual(commands, []);
  control.entries.get(21).pid = null;
  response = pid => ({found:pid === 21});
  assert.equal(await control.set(1, 23), 1);
  assert.deepEqual(commands, [23]);
  assert.equal(control.applied.get(21), 2);
});

test('a known 1x restore can proceed after a failed scan once no active peer is unbound', async () => {
  const control = new SpeedControl({getAppMetrics:() => [{pid:15, type:'Pepper Plugin', creationTime:1000}]}, (...parts) => parts.join('/'), '', () => {}, true);
  control.mode = 'tab';
  control.entries.set(5, {contents:{isDestroyed:() => false}, rate:2, pid:15});
  control.injected.set(15,1000); control.applied.set(15,2);
  control.updateTimer = () => {};
  control.run = async ([op, pid, , rate]) => { assert.deepEqual([op,pid,rate], ['rate','15','1']); return {rate:1}; };
  const scanning = control.scanTask = Promise.reject(new Error('unrelated check failed'));
  await Promise.all([assert.rejects(scanning), control.set(1,5)]);
  assert.equal(control.getRate(5), 1);
});

for (const rollback of ['complete', 'partial', 'throws']) {
  test('failed mode switch reports the rollback outcome: ' + rollback, async () => {
    const control = new SpeedControl({}, () => '', '', () => {}, true);
    control.mode = 'tab';
    control.entries.set(1, {rate: 2});
    control.entries.set(2, {rate: 4});
    const attempts = [];
    control.scanTargets = async () => {
      attempts.push([control.mode, control.getRate(1), control.getRate(2)]);
      if (control.mode === 'global') return false;
      if (rollback === 'throws') throw new Error('Simulated restore failure');
      return rollback === 'complete';
    };

    const expected = rollback === 'complete' ? /还原部分标签倍率失败，控制方式未切换/ : /部分标签可能尚未恢复原倍率/;
    await assert.rejects(control.setMode('global'), expected);
    assert.deepEqual(attempts, [['global', 1, 1], ['tab', 2, 4]]);
    assert.equal(control.mode, 'tab');
    assert.equal(control.getRate(1), 2);
    assert.equal(control.getRate(2), 4);
  });
}

test('a background refresh waits for the requested 1x restore before reading tab state', async () => {
  const control = new SpeedControl({getAppMetrics:() => [{pid:15, type:'Pepper Plugin', creationTime:1000}]}, (...parts) => parts.join('/'), '', () => {}, true);
  control.mode = 'tab';
  control.entries.set(5, {contents:{isDestroyed:() => false}, rate:2, pid:15});
  control.injected.set(15, 1000);
  control.updateTimer = () => {};
  const seen = [];
  control.scanTargets = async () => { seen.push(control.getRate(5)); return true; };
  let release, started;
  const restoring = new Promise(resolve => { started = resolve; });
  control.restoreKnownRate = () => { started(); return new Promise(resolve => { release = resolve; }); };
  const change = control.set(1, 5);
  await restoring;
  const refresh = control.refresh();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, []);
  release(true);
  assert.equal(await change, 1);
  await refresh;
  assert.deepEqual(seen, [1]);
});

test('native Windows keeps its existing background refresh timing', async () => {
  const control = new SpeedControl({}, (...parts) => parts.join('/'), '', () => {}, false);
  control.mode = 'tab';
  control.queue = new Promise(() => {});
  let refreshed = false;
  control.scanTargets = async () => { refreshed = true; return true; };
  await control.refresh();
  assert.equal(refreshed, true);
});

test('Wine retries a closed tab reset after the last open tab returns to 1x', {timeout: 10000}, async t => {
  const control = new SpeedControl({}, () => '', '', () => {}, true);
  t.after(() => control.stop());
  control.mode = 'tab';
  control.scanTargets = async () => true;
  const closed = Object.assign(new EventEmitter(), {id: 1, isDestroyed: () => false});
  const remaining = Object.assign(new EventEmitter(), {id: 2, isDestroyed: () => false});
  control.track(closed);
  control.track(remaining);
  await control.refresh();
  for (const [tab, pid] of [[closed, 41], [remaining, 42]]) {
    Object.assign(control.entries.get(tab.id), {pid, rate: 2});
    control.injected.set(pid, 1000 + pid);
    control.applied.set(pid, 2);
  }
  control.targets = () => new Set([41, 42]);
  control.restoreKnownRate = async pid => { control.applied.set(pid, 1); return true; };

  let firstAttempt, retry;
  const closeAttempted = new Promise(resolve => { firstAttempt = resolve; });
  const cleanupFinished = new Promise(resolve => { retry = resolve; });
  const remainingRates = [];
  control.scanTargets = async () => {
    remainingRates.push(control.getRate(remaining.id));
    if (remainingRates.length === 1) {
      firstAttempt();
      return false;
    }
    control.applied.set(41, 1);
    retry();
    return true;
  };
  closed.emit('destroyed');
  await closeAttempted;
  await control.set(1, remaining.id);
  assert.equal(control.applied.get(41), 2);
  assert.equal(control.applied.get(42), 1);
  assert.ok(control.timer, 'cleanup should still have a scheduled retry');
  control.timer.ref();
  await cleanupFinished;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(remainingRates, [2, 1]);
  assert.equal(control.applied.get(41), 1);
  assert.equal(control.timer, null);
});

test('native Windows does not start a tab timer for a recorded rate alone', () => {
  const control = new SpeedControl({}, () => '', '', () => {}, false);
  control.mode = 'tab';
  control.applied.set(41, 2);
  control.updateTimer();
  assert.equal(control.timer, null);
});
