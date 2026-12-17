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
test('busy transport permits only a verified in-map fox job, with a fresh eligibility check',async()=>{
 for(const [label,inside,switchRole,expected] of [
  ['九尾',true,false,true],['九尾',false,false,false],['九尾',true,true,false],['组织通灵兽',true,false,false]
 ]){
  const {priority,ui}=fixture();
  let active=true,ran=false;
  ui.read=async()=>'busy';
  ui.insideFox=async()=>{if(switchRole)active=false;return inside;};
  await priority.run(label,()=>active,async()=>{ran=true;return false;});
  assert.equal(ran,expected);
 }
});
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
 log.length=0;
 ui.read=async()=>'exit';
 assert.equal(await priority.run('押镖',()=>true,()=>assert.fail()),false);
 assert.deepEqual(log,[]);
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
 let open=true;
 assert.equal(priority.claim('忍战',()=>open),false);
 await tick();
 assert.equal(priority.claim('忍战',()=>true),true);
 assert.equal(priority.claim('仙界',()=>true),false);
 ui.read=async()=>'busy';
 priority.finish('忍战','entered');
 open=false;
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
test('manual battle cancellation stops paused and pending daily work even in the village',async()=>{
 for(const label of ['组织通灵兽','九尾']){
  const {q,priority,tasks,log}=fixture();
  q.start();
  const result=await priority.run(label,()=>true,async alive=>{
   assert.equal(q.paused,true);
   priority.cancelBattle();
   assert.equal(alive(),false);
   return true;
  });
  assert.equal(result,false);
  while(tasks.length)await tasks.shift()();
  assert.equal(q.active,false);
  assert.deepEqual(log,[]);
 }
});
test('losing foreground stops a live escort without clearing its daily reservation',async()=>{
 const {q,c,priority}=fixture();
 let reserved,foreground=true,stops=0;
 priority.live=()=>foreground;
 q.profile={key:'a',store:{hasCompleted:()=>false}};
 const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:d=>reserved===d,recordEscort:d=>{reserved=d;}};
 c.escort={start(){this.active=true;foreground=false;},stop(){stops++;this.active=false;}};
 await runEscort(c,b,()=>true,()=>hour(12));
 assert.equal(stops,1);
 assert.equal(reserved,q.day());
 foreground=true;
 await runEscort(c,b,()=>true,()=>hour(18));
 assert.equal(stops,1);
});
test('failure to load legacy daily preferences does not break activity binding',t=>{
 const a=new Activities('',()=>false),c={dailyQueue:new DailyQueue({}),fairyActivity:{stop(){}},
  updateFairyActivity(){},hasAuthenticatedPlayer:()=>true};
 a.bind(c,'role',null,null,null,{plans:{readProfile(){throw Error('invalid daily plan');}},ui:{},live:()=>true});
 t.after(()=>a.release(c));
 assert.equal(a.state(c).value.autoEscort,false);
 assert.ok(a.state(c).token);
});
test('priority always releases its owner if stopping the queue fails',async()=>{
 const {q,priority}=fixture();
 q.start();
 q.stop=async()=>{throw Error('cleanup');};
 await assert.rejects(priority.run('押镖',()=>true,async()=>false),/cleanup/);
 assert.equal(priority.owner,null);
});
test('foreground loss while waiting for the boundary prevents daily resumption',async()=>{
 const {q,priority,tasks,log}=fixture();
 q.start();
 priority.sleep=async()=>{await tasks.shift()();priority.foreground=()=>false;};
 await priority.run('押镖',()=>true,()=>assert.fail());
 assert.equal(q.active,false);
 assert.deepEqual(log,[]);
});
test('a queued trust handoff yields before starting trusteeship again',async()=>{
 const {q,priority,log,tasks}=fixture();
 const trust=q.services.trusteeship={active:true,state(){return {active:this.active,summary:'已进入游戏托管'};},
  async stop(){this.active=false;log.push('stop');},async start(){log.push('trust');}};
 q.active=true;q.trustAfter=true;q.didRun=true;q.runItems=[];q.index=0;
 q.schedule(()=>q.waitForTrust(q.epoch));
 await priority.run('仙界',()=>true,async()=>{assert.equal(trust.active,false);log.push('event');return true;});
 while(tasks.length)await tasks.shift()();
 assert.deepEqual(log,['stop','event','trust']);
});
test('only a definite non-dispatch releases the escort reservation',async()=>{
 for(const notDispatched of [true,false]){
  const {q,c,priority}=fixture();
  let day;
  q.profile={key:'a',store:{hasCompleted:()=>false}};
  const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:d=>day===d,recordEscort:d=>{day=d;}};
  c.escort={start(){throw Object.assign(Error('start'),{notDispatched});}};
  const task=runEscort(c,b,()=>true,()=>hour(12));
  if(notDispatched)await task;
  else await assert.rejects(task,/start/);
  assert.equal(day,notDispatched?null:q.day());
 }
});
test('fox scene check rejects stale contexts and role changes during the Flash read',async()=>{
 const {sceneUI}=require('../app/src/main/priority-scene');
 for(const change of ['none','context','role','invalid']){
  const readyContexts=new Set([2]);
  let eligible=true,valid=true;
  const ui=sceneUI({readyContexts,api:{sendCommand:async()=>{
   if(change==='context'){readyContexts.clear();readyContexts.add(3);}
   if(change==='role')eligible=false;
   if(change==='invalid')valid=false;
   return {result:{value:'inside:12'}};
  }}},{},()=>eligible);
  assert.equal(await ui.insideFox(()=>valid),change==='none',change);
 }
});
test('viewport changing during scene confirmation prevents input',async()=>{
 const {sceneUI,target}=require('../app/src/main/priority-scene');
 const data=Buffer.alloc(1440*810*4);
 function fill(x,y,w,h,colour){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.writeUInt32LE(colour,4*(1440*j+i));
 }
 fill(20,467,79,34,0x0066ff);fill(117,467,81,34,0x0066ff);fill(126,474,30,10,0xffffff);
 assert.deepEqual(target('trust',data),[159,486]);
 const size={width:1440,height:810};
 let checks=0;
 const guest={getZoomFactor:()=>1,executeJavaScript:async()=>++checks===1?{width:720,height:405}:size,
  capturePage:async()=>({getSize:()=>size,isEmpty:()=>false,resize:()=>({toBitmap:()=>data})}),
  sendInputEvent:()=>assert.fail('stale coordinates')};
 const ui=sceneUI({readyContexts:new Set([1]),api:{sendCommand:async()=>({result:{value:'trust'}})}},guest,()=>true);
 assert.equal(await ui.click('trust',()=>true),false);
 assert.equal(checks,2);
});
test('a rejected final scene check cannot resume the daily queue',async()=>{
 const {q,priority,ui,tasks,log}=fixture();
 q.start();
 await assert.rejects(priority.run('押镖',()=>true,async()=>{
  assert.equal(q.paused,true);
  ui.read=async()=>{throw Error('detached frame');};
  return true;
 }),/detached frame/);
 while(tasks.length)await tasks.shift()();
 assert.equal(priority.owner,null);
 assert.equal(q.active,false);
 assert.deepEqual(log,[]);
});
