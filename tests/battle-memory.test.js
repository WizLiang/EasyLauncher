'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const { createBudget } = require('../app/src/main/resource-budget');
const { BattleReplayCapture } = require('../app/src/main/battle-replay-capture');

test('slots expire, cancel by guest and release exactly once', async () => {
  const budget = createBudget(1, 15);
  const release = await budget.acquire(1);
  assert.equal(await budget.acquire(2), null);
  const cancelled = budget.acquire(3);
  const next = budget.acquire(4);
  budget.cancel(3);
  budget.cancel(1);
  assert.equal(await cancelled, null);
  assert.equal(budget.stats().waiting, 1);
  release();
  release();
  assert.equal(budget.stats().active, 1);
  (await next)();
  assert.deepEqual(budget.stats(), { active:0, waiting:0, peak:1, queued:3, expired:1 });
});

// Keep only the resource routing predicates used in this concurrency test.
function loadResource(budgets) {
  const source = fs.readFileSync(require.resolve('../app/src/main/visibility-resource'), 'utf8');
  const stubs = new Proxy({
    FlashAssetError: require("../app/src/main/flash-assets").FlashAssetError,
    MAX_MOVIE: 4194304, MADARA_EFFECT_MAX: 33554432,
    isMadaraEffectResource: url => url === 'large',
    isPeinEffectResource: url => url === 'small'
  }, { get: (obj, key) => obj[key] || (() => false) });
  const sandbox = { module: {}, Buffer, require: name => name === './resource-budget' ? budgets : stubs };
  require('node:vm').runInNewContext(source, sandbox);
  return sandbox.module.exports.VisibilityResource;
}

test('multiple guests share limits before reading bodies, skipping destroyed guests and recovering from failure', async () => {
  const effects = createBudget(1), movies = createBudget(2);
  const Resource = loadResource({effects, movies});
  const reads = [], resumed = [], fulfilled = [];
  let unblock;
  const barrier = new Promise(resolve => { unblock = resolve; });
  function guest(id, url) {
    const contents = new EventEmitter();
    contents.isDestroyed = () => false;
    contents.debugger = new EventEmitter();
    contents.debugger.sendCommand = async method => {
      if (method === 'Fetch.getResponseBody') {
        reads.push(id);
        await barrier;
        if (id === 1) throw Error('failed');
        return { body:'data' };
      }
      if (method === 'Fetch.continueRequest') resumed.push(id);
      if (method === 'Fetch.fulfillRequest') fulfilled.push(id);
    };
    const handler = new Resource(contents, () => {}, {patterns:[], target:()=>true, patch:bytes=>bytes});
    const result = handler.respond({ requestId:'1', request:{url}, responseStatusCode:200 });
    return {contents,result};
  }
  const guests = ['large','large','large','small','small','small','entry'].map((url,i)=>guest(i+1,url));
  guests[1].contents.emit('destroyed');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reads.sort(), [1,4,5,7]);
  unblock();
  await Promise.all(guests.map(g=>g.result));
  assert.deepEqual(resumed, [1]);
  assert.deepEqual(fulfilled.sort(), [3,4,5,6,7]);
  assert.equal(effects.stats().active + movies.stats().active, 0);
});

test('invalid frozen replay is released in its original context', async () => {
  const replay = new BattleReplayCapture();
  const calls = [];
  replay.call = async (...args) => { calls.push(args); };
  await assert.rejects(replay.read({status:'ok',bytes:16777217},9), /长度无效/);
  assert.deepEqual(calls, [['release',undefined,9]]);
});

test('memory-only log omits identifiers and graphics details', async t => {
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'el-sample-'));
  const stop = require('../app/src/main/performance-log')({
    getAppMetrics:()=>[{pid:42,type:'Tab',name:'secret',memory:{workingSetSize:2048,privateBytes:3072}}],
    getGPUInfo:()=>{throw Error('unexpected GPU info');}
  },dir,()=>({daily:2}),true);
  t.after(()=>{stop();fs.rmSync(dir,{recursive:true,force:true});});
  const file = path.join(dir,'memory.jsonl');
  for(let i=0;i<100 && (!fs.existsSync(file)||!fs.statSync(file).size);i++) await new Promise(resolve=>setTimeout(resolve,10));
  const row = JSON.parse(fs.readFileSync(file,'utf8'));
  assert.deepEqual(row.processes,[{type:'Tab',workingSetMiB:2,privateMiB:3}]);
  assert.equal(row.daily,2);
});

test('diagnostics stop and notify once if metrics fail', () => {
  let failures = 0;
  const stop = require('../app/src/main/performance-log')({
    getAppMetrics(){throw Error('unavailable');}
  },'.',()=>({}),true,()=>{failures++;});
  stop();
  assert.equal(failures,1);
});
