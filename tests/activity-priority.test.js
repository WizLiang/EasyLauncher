'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {DailyQueue}=require('../app/src/main/daily-queue');
const {ActivityPriority}=require('../app/src/main/activity-priority');
const {Activities}=require('../app/src/main/timed-activities');
const {escortWindow,escortSettings,runEscort}=require('../app/src/main/timed-escort');
const {COMPLETED,CLOSED}=require('../app/src/main/escort');
const midnight=Date.parse('2026-12-16T00:00:00+08:00');
const hour=n=>midnight+n*3600000;
test('escort uses both Beijing windows with exclusive ends and typed settings',()=>{
 for(const h of [11,13,18,20])assert.equal(escortWindow(hour(h)).active,true);
 for(const h of [0,10,14,17,21,23])assert.equal(escortWindow(hour(h)).active,false);
 assert.equal(escortWindow(hour(21)).start,hour(35));
 assert.equal(escortSettings({}).autoEscort,false);
 for(const bad of [{autoEscort:1},{escortFormation:9},{escortAfterFree:'paid'}])
  assert.throws(()=>escortSettings(bad),/押镖/);
});
test('legacy escort leaves the queue and seeds only the active configuration without opting in',async t=>{
 const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'el-priority-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=dir+'/settings.json',a=new Activities(file,()=>false);
 const old={type:'escort',enabled:true,options:{formation:3,afterFree:'coins'}};
 const plans={readProfile:()=>({activeId:'b',configurations:[{id:'a',items:[]},{id:'b',items:[old]}]})};
 const q=new DailyQueue({});
 const c={dailyQueue:q,fairyActivity:{stop(){}},updateFairyActivity(){},hasAuthenticatedPlayer:()=>true};
 a.bind(c,'role',null,null,null,{plans,ui:{},live:()=>true});
 t.after(()=>a.release(c));
 await q.bindProfile(plans,'role');
 assert.deepEqual(q.items,[]);
 assert.throws(()=>q.save([old]),/无效/);
 const state=a.state(c);
 assert.deepEqual(escortSettings(state.value),{autoEscort:false,escortFormation:3,escortAfterFree:'coins'});
 const b=a.bindings.get(c);
 b.recordEscort(12);
 state.value.escortFormation=5;
 a.state(c,state);
 a.reserveCapture(b,false);
 assert.ok(b.escortReserved(12));
 assert.equal(new Activities(file,()=>false).read('role').escortFormation,5);
});
function fixture(){
 const tasks=[],log=[];
 const service=(type,summary)=>({start(){log.push(type);},state:()=>({summary})});
 const q=new DailyQueue({wanted:service('wanted','通缉任务已完成，已返回木叶村'),
  survival:service('survival','生存演习已完成')},{now:()=>hour(12),setTimeout:fn=>tasks.push(fn),clearTimeout(){}});
 q.save(['wanted','survival'].map(type=>({type,enabled:true})));
 const c={dailyQueue:q,hasAuthenticatedPlayer:()=>true,trusteeship:{start(){log.push('restore');}}};
 const ui={read:async()=>'village'};
 const priority=new ActivityPriority(c,ui,()=>true,async()=>{if(tasks.length)await tasks.shift()();});
 return {q,log,tasks,c,priority,ui};
}
test('a pending activity pauses only at next(), retains the cursor and resumes once',async()=>{
 const {q,log,tasks,priority}=fixture();
 q.start();
 await tasks.shift()();
 await priority.run('押镖',()=>true,async()=>{
  assert.equal(q.paused,true);
  assert.equal(q.index,0);
  assert.equal(q.results.wanted,'success');
  assert.equal(await priority.run('忍战',()=>true,()=>assert.fail()),false);
  log.push('escort');
  return true;
 });
 while(tasks.length)await tasks.shift()();
 assert.deepEqual(log,['wanted','escort','survival']);
 assert.equal(q.active,false);
});
test('manual stop, uncertain outcome and role release never restart a paused queue',async()=>{
 for(const how of ['stop','unknown','switch']){
  const {q,log,tasks,priority}=fixture();
  q.start();
  await priority.run('押镖',()=>true,async()=>{
   if(how==='stop')await q.stop();
   if(how==='switch')priority.close();
   return how!=='unknown';
  });
  while(tasks.length)await tasks.shift()();
  assert.equal(q.active,false);
  assert.deepEqual(log,[]);
 }
});
test('only confirm our own exit prompts and restore hosting after a verified return',async()=>{
 const {ui,priority,log}=fixture();
 const scenes=['trust','stop','spring','leave','home','exit','village'];
 ui.read=async()=>scenes.shift()||'village';
 ui.click=async name=>{log.push(name);return true;};
 await priority.run('押镖',()=>true,async()=>true);
 assert.deepEqual(log,['trust','stop','spring','leave','home','exit','restore']);
 ui.read=async()=>'exit';
 assert.equal(await priority.run('押镖',()=>true,()=>assert.fail()),false);
});
test('closed permits a later retry, success skips evening, unknown result blocks repetition',async()=>{
 for(const reason of [COMPLETED,'领取结果未知']){
  const {q,c,priority}=fixture();
  let reserved,runs=0;
  const completed=new Set();
  q.profile={key:'a',store:{hasCompleted:(k,d,i)=>completed.has(JSON.stringify(i)),markCompleted:(k,d,i)=>completed.add(JSON.stringify(i))}};
  const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:d=>reserved===d,recordEscort:d=>{reserved=d;}};
  c.escort={start(){runs++;},state:()=>({summary:runs===1?CLOSED:reason})};
  for(const h of [9,11,12,18,20])await runEscort(c,b,()=>true,()=>hour(h));
  assert.equal(runs,2);
  assert.equal(completed.size,reason===COMPLETED?2:0);
 }
});
test('priority Flash adapter is built from the committed source',()=>{
 const source=fs.readFileSync(require.resolve('../scripts/priority/EasyPriority.hx'));
 const adapter=require('../app/src/main/priority-adapter.json');
 assert.equal(adapter.source,require('crypto').createHash('sha256').update(source).digest('hex'));
 assert.ok(Buffer.from(adapter.abc,'base64').includes('easyPriorityScene'));
});
test('polling ownership releases only after an admitted player returns to the village',async()=>{
 const {priority,ui}=fixture();
 const wait=[];
 priority.sleep=()=>new Promise(resolve=>wait.push(resolve));
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 assert.equal(priority.claim('忍战',()=>true),false);
 await tick();
 assert.equal(priority.claim('忍战',()=>true),true);
 assert.equal(priority.claim('仙界',()=>true),false);
 ui.read=async()=>'busy';
 priority.finish('忍战','entered');
 wait.shift()();
 await tick();
 assert.equal(priority.owner.label,'忍战');
 ui.read=async()=>'village';
 wait.shift()();
 await tick();
 assert.equal(priority.owner,null);
});
test('a stale eligibility check does not interrupt the next daily task',async()=>{
 const {priority,q,log,tasks}=fixture();
 q.start();
 let open=true;
 priority.sleep=async()=>{open=false;};
 await priority.run('押镖',()=>open,()=>assert.fail());
 while(tasks.length)await tasks.shift()();
 assert.deepEqual(log,['wanted','survival']);
});
