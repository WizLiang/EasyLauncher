'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Activities}=require('../app/src/main/timed-activities');
const {runEscort,escortWindow}=require('../app/src/main/timed-escort');
const {COMPLETED}=require('../app/src/main/escort');
const now=Date.parse('2026-12-20T13:00:00+08:00'),day=Math.floor(now/86400000);
const end=escortWindow(now).end;
function setup(t,settings={},lastWrite=now){
 t.mock.method(Date,'now',()=>now);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'el-escort-restart-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'activities.json');
 const role={autoEscort:true,battlefield:false,arena:false,escortDay:day,escortAfterFree:'coins',
  stops:{day:'2026-12-20',escortUntil:end,capture:true},...settings};
 fs.writeFileSync(file,JSON.stringify({a:role,b:role}));
 fs.utimesSync(file,new Date(lastWrite),new Date(lastWrite));
 const a=new Activities(file,()=>false);
 const log=[];
 const store={hasCompleted:()=>false,markCompleted(){}};
 const q={profile:{key:'a',store},day:()=>day,services:{},epoch:0,add(){}};
 const c={dailyQueue:q,hasAuthenticatedPlayer:()=>true,fairyActivity:{stop(){}},updateFairyActivity(){},
  escort:{start:options=>log.push('dispatch '+options.afterFree),state:()=>({summary:COMPLETED})}};
 const ui={checkEscort:async()=>{log.push('query');return 'free:2';},
  read:async()=>{log.push('scene');return 'village';}};
 a.bind(c,'a',null,null,null,{ui,live:()=>true,plans:{readProfile:()=>({})}});
 t.after(()=>a.release(c));
 const b=a.bindings.get(c);
 const save=(value={},extra={})=>{const state=a.state(c);return a.state(c,{token:state.token,value:{...state.value,...value},...extra});};
 const run=()=>{clearTimeout(b.escortTimer);b.priority.order=null;return runEscort(c,b,()=>true);};
 return {a,b,c,save,run,log,ui,store,saved:()=>JSON.parse(fs.readFileSync(file))};
}

test('only an explicit re-enable releases the manual escort stop and its reservation',async t=>{
 const {a,b,c,save,run,log,saved}=setup(t);
 assert.ok(a.state(c).escort.canRestart);
 save({escortFormation:3});
 await run();
 assert.deepEqual(log,[]);
 assert.equal(b.escortStoppedUntil,end);
 save({autoEscort:false});
 assert.equal(saved().a.escortDay,day);
 const state=save({autoEscort:true});
 assert.equal(state.escort.canRestart,false);
 assert.equal(b.escortStoppedUntil,undefined);
 assert.equal(saved().a.escortDay,undefined);
 assert.equal(saved().a.stops.capture,true);
 assert.equal(saved().b.stops.escortUntil,end);
 await run();
 assert.deepEqual(log,['query','scene','dispatch coins']);
 assert.equal(saved().a.escortDay,day);
});
test('retry button rechecks quota before leaving the spring and ignores a repeated request',async t=>{
 const {a,c,save,run,log,ui}=setup(t);
 const old=a.state(c);
 save({},{restartEscort:end});
 assert.throws(()=>a.state(c,{...old,restartEscort:end}),/变化/);
 assert.throws(()=>save({},{restartEscort:end}),/变化/);
 ui.checkEscort=async()=>{log.push('query');return 'empty';};
 await run();await run();
 assert.deepEqual(log,['query']);
 assert.match(a.state(c).escort.status,/0\/3/);
});
test('retry honors the after-free policy and waits for a verified task state',async t=>{
 const {save,run,log,ui}=setup(t);
 save({escortAfterFree:'stop'},{restartEscort:end});
 const responses=['unknown','coins:1','ongoing'];
 ui.checkEscort=async()=>{log.push('query');return responses.shift();};
 await run();await run();
 assert.deepEqual(log,['query','query']);
 await run();
 assert.deepEqual(log,['query','query','query','scene','dispatch stop']);
});
test('settings cannot bypass an ambiguous run without a manual stop',async t=>{
 const {save,run,log,saved}=setup(t,{stops:{}});
 assert.throws(()=>save({},{restartEscort:end}),/变化/);
 save({autoEscort:false});save({autoEscort:true});
 await run();
 assert.deepEqual(log,[]);
 assert.equal(saved().a.escortDay,day);
});
test('retry waits until a pending stop has finished, preserving completed tasks',async t=>{
 const {c,save,run,log,store,saved}=setup(t);
 c.escort.stopCount=1;
 assert.throws(()=>save({},{restartEscort:end}),/停止中/);
 assert.equal(saved().a.stops.escortUntil,end);
 c.escort.stopCount=0;
 store.hasCompleted=()=>true;
 save({autoEscort:false});save({autoEscort:true});
 await run();
 assert.ok(!log.includes('scene')&&!log.some(x=>x.startsWith('dispatch')));
});
test('a saved re-enable schedules a fresh listener tick and a single priority offer',async t=>{
 const jobs=new Set();
 t.mock.method(global,'setTimeout',(fn,ms)=>{
  const job={fn,ms};
  jobs.add(job);
  return job;
 });
 t.mock.method(global,'clearTimeout',job=>jobs.delete(job));
 const {save,b,log}=setup(t);
 const stale=b.escortTimer;
 save({autoEscort:false});
 assert.equal(jobs.has(stale),false);
 save({autoEscort:true});
 await stale.fn();
 assert.deepEqual(log,[]);
 const next=b.escortTimer;
 assert.ok(jobs.delete(next));
 assert.equal(next.ms,3000);
 const tick=next.fn();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(log,['query']);
 assert.equal(jobs.size,1);
 const [offer]=jobs;
 assert.equal(offer.ms,2200);
 offer.fn();
 await tick;
 assert.deepEqual(log,['query','scene','dispatch coins']);
 assert.equal(b.escortTimer.ms,30000);
});
test('an earlier manual stop cannot clear a reservation in a different escort window',t=>{
 const evening=Date.parse('2026-12-20T18:30:00+08:00');
 const {a,c,save,saved}=setup(t,{},evening);
 const request=a.state(c);
 Date.now.mock.mockImplementation(()=>evening);
 assert.equal(a.state(c).escort.canRestart,false);
 assert.throws(()=>a.state(c,{...request,restartEscort:end}),/变化/);
 save({autoEscort:false});save({autoEscort:true});
 assert.equal(saved().a.escortDay,day);
});
test('a legacy reservation saved in the stopped slot can be explicitly rechecked before the next start',async t=>{
 const {a,c,save,run,log,saved}=setup(t,{},Date.parse('2026-12-20T13:08:00+08:00'));
 const afternoon=Date.parse('2026-12-20T14:10:00+08:00');
 Date.now.mock.mockImplementation(()=>afternoon);
 const current=a.state(c);
 assert.ok(current.escort.canRestart);
 assert.equal(current.escort.active,false);
 assert.equal(saved().a.stops.escortRunDay,undefined);
 save({},{restartEscort:current.escort.end});
 await run();
 assert.deepEqual(log,[]);
 Date.now.mock.mockImplementation(()=>afternoon+4*3600000);
 await run();
 assert.deepEqual(log,['query','scene','dispatch coins']);
});
test('a later window only rechecks a manually stopped dispatch after a fresh opt-in',async t=>{
 const {a,b,c,save,run,log,saved}=setup(t);
 b.recordEscort(day);
 a.rememberStop(b,{label:'押镖',slot:end,escortStarted:true},c);
 const old=a.state(c);
 assert.equal(saved().a.stops.escortRunDay,day);
 const evening=Date.parse('2026-12-20T18:30:00+08:00');
 Date.now.mock.mockImplementation(()=>evening);
 await run();
 assert.deepEqual(log,[]);
 assert.throws(()=>a.state(c,{...old,restartEscort:old.escort.end}),/变化/);
 const current=a.state(c);
 assert.ok(current.escort.canRestart);
 save({},{restartEscort:current.escort.end});
 await run();
 assert.deepEqual(log,['query','scene','dispatch coins']);
 assert.equal(saved().a.stops.escortRunDay,undefined);
 assert.ok(!a.state(c).escort.canRestart);
});
test('re-enabling a confirmed stop between windows waits until the next opening',async t=>{
 const {a,b,c,save,run,log}=setup(t);
 b.recordEscort(day);
 a.rememberStop(b,{label:'押镖',slot:end,escortStarted:true},c);
 const afternoon=Date.parse('2026-12-20T15:00:00+08:00');
 Date.now.mock.mockImplementation(()=>afternoon);
 save({autoEscort:false});save({autoEscort:true});
 await run();
 assert.deepEqual(log,[]);
 Date.now.mock.mockImplementation(()=>afternoon+3*3600000);
 await run();
 assert.deepEqual(log,['query','scene','dispatch coins']);
});

for(const answer of ['free:2','coins:1','empty','ongoing','unknown','pending','coins:0','busy']){
 test('manual reconciliation without new dispatch: '+answer,async t=>{
  const {b,c,ui,log,saved,run}=setup(t,{stops:{}});
  b.priority.sleep=async()=>{};
  ui.checkEscort=async()=>{log.push('check');return answer;};
  const safe=['free:2','coins:1','empty'].includes(answer);
  assert.equal(await b.priority.runPass(()=>true),safe);
  assert.deepEqual(log,safe?['check','check','scene']:['check']);
  await run();
  assert.equal(saved().a.escortDay,day);
  assert.equal(log.some(x=>x.startsWith('dispatch')),false);
  assert.equal(b.exhaustedDay===day,answer==='empty');
  if(answer==='ongoing')assert.match(c.dailyQueue.passStopReason,/仍在途/);
 });
}
for(const change of ['quota','role','scene','stop','active','interrupted']){
 test('manual reconciliation fails closed on '+change,async t=>{
  const {b,c,ui,store,saved,log}=setup(t,{stops:{}});
  let valid=true,calls=0;
  b.priority.sleep=async()=>{};
  ui.checkEscort=async()=>{
   if(change==='role')c.dailyQueue.profile={...c.dailyQueue.profile};
   if(change==='stop')valid=false;
   if(change==='active')c.escort.active=true;
   if(change==='interrupted')store.interrupted=new Map([['a',{day,type:'escort'}]]);
   return ++calls===2&&change==='quota'?'free:1':'free:2';
  };
  if(change==='scene')ui.read=async()=>'unknown';
  assert.equal(await b.priority.runPass(()=>valid),false);
  assert.equal(saved().a.escortDay,day);
  assert.deepEqual(log,[]);
 });
}
