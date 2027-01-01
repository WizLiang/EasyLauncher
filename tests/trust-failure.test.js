'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Trusteeship}=require('../app/src/main/trusteeship');

function setup(responses){
 const logs=[],calls=[],notices=[],jobs=new Set();
 const trust=new Trusteeship(null,()=>[],message=>logs.push(message),{
  now:()=>0,setTimeout(fn){jobs.add(fn);return fn;},clearTimeout(fn){jobs.delete(fn);}
 });
 trust.onFailure=message=>notices.push(message);
 trust.call=async action=>{
  calls.push(action);
  if(action==='trustCancel')return {status:'stopped'};
  const result=responses.shift();
  if(result instanceof Error)throw result;
  return result;
 };
 return {logs,trust,calls,notices,jobs};
}
for(const phase of ['start','poll','throw']){
 test('1014 stops locally with one notice, no cancellation call or restart: '+phase,async()=>{
  const failure={status:'error',message:'VerifyError: Error #1014'};
  const x=setup(phase==='start'?[failure]:[{status:'pending'},phase==='throw'?Error(failure.message):failure]);
  if(phase==='start')await assert.rejects(x.trust.start(),/1014/);
  else {await x.trust.start();await x.trust.tick();}
  await x.trust.stop();
  await assert.rejects(x.trust.start(),/1014/);
  assert.deepEqual(x.calls,phase==='start'?['trustStart']:['trustStart','trustState']);
  assert.equal(x.notices.length,1);
  assert.match(x.notices[0],/手动托管/);
  assert.equal(x.jobs.size,0);
  assert.equal(x.trust.state().active,false);
 });
}
test('ordinary rejection allows manual retry and immediate success',async()=>{
 const x=setup([{status:'blocked',message:'没有托管卡'},{status:'done'}]);
 await assert.rejects(x.trust.start(),/没有托管卡/);
 assert.equal((await x.trust.start()).summary,'已进入游戏托管');
 assert.equal(x.notices.length,1);
 assert.deepEqual(x.calls,['trustStart','trustCancel','trustStart','trustCancel']);
});

test('trust logs elapsed phases without raw Flash messages',async()=>{
 const x=setup([{status:'pending'},{status:'error',message:'private-data'}]);
 let now=100;
 x.trust.clock.now=()=>now;
 await x.trust.start();
 now+=800;
 await x.trust.tick();
 assert.match(x.logs.join(' '),/启动 pending.*状态检查 error 耗时 800ms.*失败清理 stopped 耗时 800ms/);
 assert.doesNotMatch(x.logs.join(' '),/private-data/);
});
test('confirmed trusteeship retains crash protection until observed exit or navigation',async()=>{
 const x=setup([{status:'pending'},{status:'done'}]);
 await x.trust.start();
 await x.trust.tick();
 assert.equal(x.trust.active,false);
 x.trust.observeScene('unknown');
 assert.equal(x.trust.protectCrash,true);
 x.trust.observeScene('village');
 assert.equal(x.trust.protectCrash,false);
 x.trust.observeScene('trust');
 assert.equal(x.trust.protectCrash,true);
 x.trust.resetPage();
 assert.equal(x.trust.protectCrash,false);
});
for(const rejected of [true,false]){
 test('cleanup #1014 pauses further starts and notifies once, throw='+rejected,async()=>{
  const x=setup([]);
  x.trust.call=async action=>{
   if(action==='trustStart')return {status:'blocked'};
   if(rejected)throw Error('#1014');
   return {status:'error',message:'VerifyError #1014'};
  };
  await assert.rejects(x.trust.start());
  await assert.rejects(x.trust.start(),/1014/);
  assert.equal(x.notices.length,1);
  assert.match(x.notices[0],/1014/);
 });
}
test('a manual exit is detected without starting another activity',async()=>{
 const x=setup([{status:'done'}]);
 const scenes=['unknown','trust','ready'];
 x.trust.bindScene(async()=>scenes.shift());
 await x.trust.start();
 for(const protectedTab of [true,true,false]){
  assert.equal(x.jobs.size,1);
  const [job]=x.jobs;
  x.jobs.delete(job);
  await job();
  assert.equal(x.trust.protectCrash,protectedTab);
 }
 assert.equal(x.jobs.size,0);
 assert.deepEqual(x.calls,['trustStart','trustCancel']);
});
test('release discards an outstanding scene and cannot clear verifier protection',async()=>{
 const x=setup([{status:'done'}]);
 let resolve;
 x.trust.bindScene(()=>new Promise(done=>{resolve=done;}));
 await x.trust.start();
 const [job]=x.jobs;
 const pending=job();
 x.trust.verifyFailed=true;
 x.trust.bindScene(null);
 resolve('trust');
 await pending;
 assert.equal(x.jobs.size,0);
 assert.equal(x.trust.entered,false);
 assert.equal(x.trust.verifyFailed,true);
});
