'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {SpeedControl} = require('../app/src/main/speed');

for (const [responses, detail] of [
  [[], '候选 0，检查失败 0，匹配 0'],
  [[{found:false}], '候选 1，检查失败 0，匹配 0'],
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
    await assert.rejects(control.resolveBindings(null,candidates), new RegExp(detail));
    assert.equal(entry.pid,null);
  });
}

test('a failed Wine binding still restores only previously changed instances that no tab needs', async () => {
  const metrics = [21,22,23,24].map(pid => ({pid, type:'Pepper Plugin', creationTime:1000+pid}));
  const control = new SpeedControl({getAppMetrics: () => metrics}, (...parts) => parts.join('/'), '', () => {}, true);
  control.mode = 'tab';
  control.available = () => true;
  control.mark = async () => 1;
  for (const {pid} of metrics) control.entries.set(pid, {contents:{id:pid, isDestroyed:() => false}, pid, rate:2, token:'offline-'+pid});
  const commands = [];
  control.run = async ([op, pid, , value]) => {
    if (op === 'identify') return Number(pid) === 22 ? null : {found:Number(pid) === 21};
    commands.push([op, Number(pid), value]);
    return {rate:op === 'rate' ? Number(value) : 1};
  };
  await control.scan();
  commands.length = 0;
  control.entries.get(21).pid = null; // navigation invalidates the association
  control.entries.get(22).rate = 1;   // an independent instance needs restoring
  control.entries.delete(24);
  metrics[3] = {...metrics[3], creationTime:9000}; // same PID, different instance
  await assert.rejects(control.scan(), /检查失败 1，匹配 1/);
  assert.deepEqual(commands, [['rate',21,'1'], ['rate',22,'1']]);
  assert.equal(control.entries.get(21).pid, null);
  commands.length = 0;
  await assert.rejects(control.scan(), /检查失败/);
  assert.deepEqual(commands, []);
  control.updateTimer = () => {};
  assert.equal(await control.change(1, 23), 1);
  assert.deepEqual(commands, [['rate',23,'1']]);
});

test('a background refresh waits for the requested 1x restore before reading tab state', async () => {
  const control = new SpeedControl({}, (...parts) => parts.join('/'), '', () => {}, true);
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
