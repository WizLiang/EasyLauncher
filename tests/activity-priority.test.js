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
test('a busy beast map can resume only after the beast bridge confirms the current role',async()=>{
 for(const [inside,switchRole,expected] of [[true,false,true],[false,false,false],[true,true,false]]){
  const {priority,ui}=fixture();
  let active=true,ran=false;
  ui.read=async()=>'busy';
  ui.insideBeast=async()=>{if(switchRole)active=false;return inside;};
  await priority.run('组织通灵兽',()=>active,async()=>{ran=true;return false;});
  assert.equal(ran,expected);
 }
});
test('a stale guild booking cannot leave the spring, stop hosting or start a capture',async()=>{
 for(const state of ['spring','trust','daily']){
  const {q,log,tasks,priority,ui}=fixture();
  if(state==='daily'){
   q.start();
   await tasks.shift()();
  }else{
   ui.read=async()=>state;
   ui.click=assert.fail;
   if(state==='trust')q.services.trusteeship={active:true,stop:assert.fail};
  }
  let checks=0;
  const result=await priority.run('组织通灵兽',()=>true,assert.fail,{confirm:async valid=>{
   assert.ok(valid());
   checks++;
   return false;
  }});
  assert.equal(result,false);
  assert.equal(checks,1);
  assert.equal(priority.owner,null);
  while(tasks.length)await tasks.shift()();
  assert.deepEqual(log,state==='daily'?['wanted','survival']:[]);
 }
});
test('restore hosting if a guild booking expires after stopping, only in a verified village',async()=>{
 for(const scene of ['village','busy']){
  const {q,log,priority,ui}=fixture();
  let open=true;
  q.services.trusteeship={active:true,async stop(){
   log.push('stop');this.active=false;open=false;
  }};
  let reads=0;
  ui.read=async()=>!reads++?'village':scene;
  await priority.run('组织通灵兽',()=>true,async alive=>{
   assert.equal(open,false);
   return await ui.read()==='village'&&alive();
  },{confirm:async()=>open});
  assert.deepEqual(log,scene==='village'?['stop','restore']:['stop']);
  assert.equal(priority.owner,null);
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
test('spring waits through transient loading and requires a confirmed village before dispatch',async()=>{
 const {priority,ui,log}=fixture();
 const path=['trust','stop','spring','spring','blocked','leave','leave','home','exit','busy','busy','busy','ready','village'];
 ui.read=async()=>path.shift()||'village';
 ui.click=async name=>{log.push(name);return true;};
 assert.equal(await priority.run('押镖',()=>true,async()=>{
  assert.deepEqual(path,[]);
  log.push('escort');
  return true;
 }),true);
 assert.deepEqual(log,['trust','stop','spring','leave','home','exit','escort','restore']);
});
// The eligibility adapters may poll more than once. Only a successful click
// advances a dialog, and a map load is not proof of arrival in the village.
function inSpring(key){
 const {c,ui,priority,log}=fixture();
 const route=['spring','leave','home','exit'];
 let index=0,arrived=false,resume;
 ui.read=async()=>{
  if(index<route.length)return route[index];
  if(index++===route.length)return 'ready';
  arrived=true;
  return 'village';
 };
 ui.click=async scene=>{
  assert.equal(scene,route[index++]);
  log.push(scene);
  return true;
 };
 const turn=()=>new Promise(resolve=>setImmediate(resolve));
 priority.order=[key];
 priority.sleep=()=>priority.owner?.ready?new Promise(resolve=>{resume=resolve;}):Promise.resolve();
 return {c,priority,log,arrived:()=>arrived,
  async admit(){
   assert.equal(priority.pending.has(key),true);
   priority.choose();
   await turn();
   assert.deepEqual(log,route);
   assert.equal(arrived,true);
   assert.equal(priority.owner?.key,key);
   assert.equal(priority.owner.ready,true);
  },
  async released(){
   resume();
   await turn();
   assert.equal(priority.owner,null);
   assert.deepEqual(log,route);
  }};
}
test('ordinary, mixed and cross-server war recheck eligibility after leaving the spring before entering',async()=>{
 const {Gvg}=require('../app/src/main/gvg');
 for(const [mode,key,route] of [['war','autoWar','war'],['war','autoWar','mix'],['cross','autoCross','cross']]){
  const t=inSpring(key),calls=[];
  t.c.readyContexts=new Set([1]);
  t.c.api={async sendCommand(_,args){
   const [,action,actual]=args.expression.match(/\("([^"]+)","[^"]+","([^"]+)"\)$/);
   calls.push(action);
   assert.equal(actual,action==='enter'?route:mode);
   const value=action==='query'?'pending':action==='poll'?'ready:1:'+route:'inside:'+actual;
   return {result:{value}};
  }};
  const gvg=new Gvg(t.c,mode,{now:()=>hour(20),setTimeout(){},clearTimeout(){}});
  gvg.priority=t.priority;
  await gvg.tick();await gvg.tick();
  assert.deepEqual(calls,['query','poll']);
  await t.admit();
  await gvg.tick();await gvg.tick();
  assert.deepEqual(calls,['query','poll','query','poll','enter']);
  await t.released();
 }
});
test('both fairy events can leave a busy spring, but must query again before entering',async()=>{
 const {FairyActivity}=require('../app/src/main/fairy-activity');
 for(const [key,at] of [['battlefield','2026-12-15T19:42'],['arena','2026-12-19T15:42']]){
  const t=inSpring(key),calls=[];
  const clock={now:()=>Date.parse(at+':00+08:00'),setTimeout(){},clearTimeout(){}};
  const fairy=new FairyActivity({async sendCommand(_,args){
   const [,kind,action]=args.expression.match(/\("([^"]+)","([^"]+)","[^"]+"\)$/);
   assert.equal(kind,key);
   calls.push(action);
   const state={phase:2,player:1,camp:0,auto:false,entered:false,now:1100,open:1090,enterEnd:1400,
    reconnectTimes:0,busy:!t.arrived(),signupPresent:false,reconnectTooLate:false};
   return {result:{value:action==='enter'?{status:'entered'}:{status:'ok',state}}};
  }},()=>[1],()=>{},clock);
  fairy.priority=t.priority;
  fairy.start();
  await fairy.tick();
  assert.deepEqual(calls,['query']);
  await t.admit();
  await fairy.tick();await fairy.tick();
  assert.deepEqual(calls,['query','query','enter']);
  await t.released();
 }
});
test('scheduled beast and manual fox preparation both wait for the village after a spring',async()=>{
 for(const [label,key] of [['组织通灵兽','beast'],['九尾','fox']]){
  const t=inSpring(key);
  let entries=0;
  const work=t.priority.run(label,()=>true,async()=>{
   assert.ok(t.arrived());
   entries++;
   return true;
  },{key:key==='beast'?key:undefined});
  if(key==='beast')t.priority.choose();
  assert.equal(await work,true);
  assert.equal(entries,1);
  assert.deepEqual(t.log,['spring','leave','home','exit']);
 }
});
test('spring failure does not reserve an escort or confirm a prompt it did not open',async()=>{
 for(const state of ['missing','no-change','unrelated','empty']){
  const {q,c,priority,ui,log}=fixture();
  q.profile={key:'a',store:{hasCompleted:()=>false}};
  const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:()=>false,recordEscort:()=>assert.fail('reserved')};
  c.escort={start:()=>assert.fail('dispatched')};
  ui.checkEscort=async()=>state==='empty'?'empty':'free:3';
  ui.read=async()=>state==='unrelated'?'leave':'spring';
  ui.click=async scene=>{log.push(scene);return state!=='missing';};
  await runEscort(c,b,()=>true,()=>hour(11));
  if(state==='missing'){
   assert.ok(log.length>0&&log.every(s=>s==='spring'));
   assert.match(b.escortStatus,/未找到可用的温泉关闭按钮/);
  }else if(state==='no-change'){
   assert.deepEqual(log,['spring']);
   assert.match(b.escortStatus,/尚未确认离开/);
  }else assert.deepEqual(log,[]);
 }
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
  }}},()=>eligible);
  assert.equal(await ui.insideFox(()=>valid),change==='none',change);
 }
});
test('missing Flash control, stale role or changing context never fall back to screen input',async()=>{
 const {sceneUI}=require('../app/src/main/priority-scene');
 const vm=require('node:vm');
 for(const change of ['missing','context','role','cancelled','different scene']){
  const readyContexts=new Set([1]);
  let eligible=true,valid=true,calls=0;
  const movie={easyPriorityScene:()=>'trust'};
  if(change!=='missing')movie.easyPriorityExit=()=>{calls++;return change==='context'?'sent':'blocked';};
  const ui=sceneUI({readyContexts,api:{sendCommand:async(_,params)=>{
   const value=vm.runInNewContext(params.expression,{document:{querySelectorAll:()=>[movie]}});
   if(change==='context'){readyContexts.clear();readyContexts.add(2);}
   return {result:{value}};
  }}},()=>eligible);
  if(change==='role')eligible=false;
  if(change==='cancelled')valid=false;
  assert.equal(await ui.click('trust',()=>valid),false);
  assert.equal(calls,['different scene','context'].includes(change)?1:0);
 }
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

test('escort timer at Beijing opening yields running daily or exits hosting, then resumes once',async()=>{
 const {watchEscort}=require('../app/src/main/timed-escort');
 for(const hosting of [false,true]){
  const {q,log,tasks,c,priority,ui}=fixture();
  let time=hour(hosting?18:11)-10000,reserved,scheduled;
  const clock={now:()=>time,clearTimeout(){},setTimeout(fn,delay){scheduled={fn,delay};}};
  const done=new Set();
  q.profile={key:'a',store:{readProfile:()=>q.profileData,hasCompleted:(k,d,i)=>done.has(i.type),markCompleted:(k,d,i)=>done.add(i.type)}};
  const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:d=>reserved===d,recordEscort:d=>{reserved=d;}};
  c.escort={start(){assert.equal(time,hour(hosting?18:11));log.push('escort');},state:()=>({summary:COMPLETED})};
  const scenes=hosting?['trust','stop','spring','leave','home','exit','village']:[];
  ui.read=async()=>scenes.shift()||'village';
  ui.click=async name=>{log.push(name);return true;};
  watchEscort(c,b,()=>true,clock);
  time+=scheduled.delay;await scheduled.fn();
  assert.equal(scheduled.delay,7000);
  if(!hosting){q.start();await tasks.shift()();}
  time+=scheduled.delay;await scheduled.fn();
  while(tasks.length)await tasks.shift()();
  time+=scheduled.delay;await scheduled.fn();
  assert.deepEqual(log,hosting?['trust','stop','spring','leave','home','exit','escort','restore']:['wanted','escort','survival']);
  assert.equal(b.escortStatus,'今日已完成');
 }
});
test('ineligible escort never claims a daily boundary or leaves trust',async()=>{
 for(const state of ['empty','closed','busy','guild','unknown','coins:2','free:4']){
  const {q,c,priority,ui}=fixture();
  q.profile={key:'a',store:{hasCompleted:()=>false}};
  ui.checkEscort=async()=>state;
  ui.read=()=>assert.fail();
  const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:()=>false};
  await runEscort(c,b,()=>true,()=>hour(11));
  assert.ok(b.escortStatus);
  assert.ok(!priority.owner);
 }
});
test('simultaneous eligible activities use role order and skip invalid candidates',async()=>{
 const {priority}=fixture();
 priority.order=['autoWar','beast','autoEscort'];
 const replies=['autoEscort','beast','autoWar'].map(key=>priority.offer(key,()=>key!=='autoWar'));
 priority.choose();
 assert.deepEqual(await Promise.all(replies),[false,true,false]);
});

function stopPayload(q,scope){
 const {timed,epoch,queued}=q.controlState();
 return {scope,id:timed?.id??null,epoch,queued};
}
test('starting during a timed activity queues once, starts after verification and precedes trust restoration',async()=>{
 const {q,priority,log,tasks}=fixture();
 await priority.run('押镖',()=>true,async()=>{
  priority.owner.restore=true;
  const state=q.start();
  assert.ok(state.queued&&!state.active);
  assert.equal(state.timed.title,'押镖');
  assert.match(state.summary,/等待押镖完成后开始/);
  assert.equal(q.start().activity.filter(e=>e.message.includes('已加入队列')).length,1);
  assert.equal(tasks.length,0);
  assert.throws(()=>q.save([]),/停止队列/);
  return true;
 });
 assert.equal(q.active,true);
 assert.equal(q.state().timed,null);
 while(tasks.length)await tasks.shift()();
 assert.deepEqual(log,['wanted','survival']);
});
test('queued daily is discarded after failure, changed plan, disabled daily or role release',async()=>{
 for(const why of ['failed','changed','disabled','logout','scene','cancel']){
  const {q,priority,ui,log,tasks}=fixture();
  await priority.run('忍战',()=>true,async()=>{
   q.start();
   if(why==='changed')q.planRevision++;
   if(why==='disabled')priority.allowDaily=()=>false;
   if(why==='logout')priority.close();
   if(why==='scene')ui.read=async()=>'unknown';
   if(why==='cancel')await q.stop();
   return why!=='failed';
  });
  assert.equal(q.active,false,why);
  assert.equal(q.state().queued,false);
  assert.equal(tasks.length,0);
  assert.deepEqual(log,[]);
 }
});
test('one stop control targets only the chosen work, both before and after the first daily task',async()=>{
 for(const paused of [false,true])for(const scope of ['daily','activity','all']){
  const {q,priority,ui,c,tasks,log}=fixture();
  const a=new Activities('',()=>false);
  a.bindings.set(c,{priority});
  if(paused){q.start();await tasks.shift()();}
  let stops=0;
  await priority.run('九尾',()=>true,async alive=>{
   if(paused)assert.ok(q.paused);
   else q.start();
   await a.stop(c,stopPayload(q,scope),()=>{stops++;});
   assert.equal(alive(),scope==='daily');
   const scenes=['busy','village'];
   ui.read=async()=>scenes.shift()||'village';
   return true;
  });
  while(tasks.length)await tasks.shift()();
  const expected=paused?['wanted']:[];
  if(scope==='activity')expected.push(...(paused?['survival']:['wanted','survival']));
  assert.deepEqual(log,expected,scope);
  assert.equal(stops,scope==='daily'?0:1);
  assert.equal(priority.owner,null);
 }
});
test('a stale stop dialog cannot stop the next run or cancel newly queued daily work',async()=>{
 const {q,priority}=fixture();
 let stale;
 await priority.run('押镖',()=>true,async()=>{
  stale=stopPayload(q,'activity');
  q.start();
  await assert.rejects(priority.stopControl(stale,assert.fail),/状态已变化/);
  await q.stop();
  return true;
 });
 await priority.run('押镖',()=>true,async alive=>{
  await assert.rejects(priority.stopControl(stale,assert.fail),/状态已变化/);
  assert.equal(alive(),true);
  return true;
 });
});
test('manual stop interrupts an escort, preserves preferences and blocks another automatic attempt',async()=>{
 const {q,c,priority,ui}=fixture();
 let reserved,starts=0,stops=0;
 const plan={activeId:'default',configurations:[{id:'default',items:[]}]};
 await q.bindProfile({readProfile:()=>plan,hasCompleted:()=>false},'a');
 const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:d=>reserved===d,recordEscort:d=>{reserved=d;}};
 const a=new Activities('',()=>false);
 a.bindings.set(c,b);
 ui.checkEscort=async()=>'free:3';
 c.escort={start(){starts++;this.active=true;},stop(){stops++;this.active=false;},state:()=>({summary:'押送中'})};
 priority.sleep=async()=>{await a.stop(c,stopPayload(q,'activity'),assert.fail);};
 await runEscort(c,b,()=>true,()=>hour(11));
 await runEscort(c,b,()=>true,()=>hour(12));
 assert.deepEqual([starts,stops,reserved],[1,1,q.day()]);
 assert.equal(b.value.autoEscort,true);
 assert.match(b.escortStatus,/手动停止/);
 assert.equal(priority.owner,null);
});
test('priority order must be a complete permutation and survives a role-specific save',t=>{
 const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'el-order-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=dir+'/timed.json',a=new Activities(file,()=>false);
 const {c}=fixture();
 c.fairyActivity={stop(){}};
 c.updateFairyActivity=()=>{};
 a.bind(c,'a');
 t.after(()=>a.release(c));
 const s=a.state(c);
 const order=['autoEscort','battlefield','arena','autoWar','autoCross','beast','fox'];
 assert.deepEqual(s.value.activityOrder,order);
 for(const bad of [order.slice(1),order.map(()=>order[0]),[...order,'bad']]){
  assert.throws(()=>a.state(c,{token:s.token,value:{...s.value,activityOrder:bad}}),/顺序无效/);
 }
 s.value.activityOrder.reverse();
 a.state(c,s);
 assert.deepEqual(new Activities(file,()=>false).read('a').activityOrder,s.value.activityOrder);
 assert.deepEqual(a.read('b').activityOrder,order);
});
test('daily start during ranking waits for the selected activity instead of racing it',async()=>{
 const {q,priority,log,tasks}=fixture();
 priority.order=['battlefield','autoEscort'];
 const activity=priority.run('押镖',()=>true,async()=>{log.push('escort');return true;},{key:'autoEscort'});
 q.start();
 await tasks.shift()();
 assert.deepEqual(log,[]);
 priority.choose();
 await activity;
 while(tasks.length)await tasks.shift()();
 assert.deepEqual(log,['escort','wanted','survival']);
});
test('recheck quota after waiting for a daily task and skip an exhausted evening without leaving trust',async()=>{
 const {q,c,priority,ui,log,tasks}=fixture();
 const plan={activeId:'default',configurations:[{id:'default',items:q.items}]};
 await q.bindProfile({readProfile:()=>plan,hasCompleted:()=>false},'a');
 const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:()=>false,recordEscort:assert.fail};
 const answers=['free:1','empty'];
 ui.checkEscort=async valid=>{assert.equal(valid(),true);assert.ok(answers.length);return answers.shift();};
 let reads=0;
 ui.read=()=>{reads++;return 'village';};
 ui.click=assert.fail;
 q.start();
 await tasks.shift()();
 await runEscort(c,b,()=>true,()=>hour(11));
 while(tasks.length)await tasks.shift()();
 assert.deepEqual(log,['wanted','survival']);
 assert.deepEqual(answers,[]);
 assert.equal(reads,1);
 assert.match(b.escortStatus,/0\/3/);
 await runEscort(c,b,()=>true,()=>hour(18));
 assert.equal(priority.owner,null);
});
test('a completed role refreshes quota once without repeating the escort or reserving a boundary',async()=>{
 const {q,c,priority,ui}=fixture();
 q.profile={key:'a',store:{hasCompleted:()=>true}};
 const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:assert.fail,recordEscort:assert.fail};
 let checks=0;
 ui.checkEscort=async()=>{checks++;return 'empty';};
 for(const n of [11,12,18,19])await runEscort(c,b,()=>true,()=>hour(n));
 assert.equal(checks,1);
 assert.match(b.escortStatus,/0\/3/);
});
test('escort verifies quota before formation changes, even when a last delivery is awaiting reward',async()=>{
 const {Escort}=require('../app/src/main/escort');
 for(const [remaining,free,open,tasks,expected] of [
  [0,0,true,[],'finish'],[2,0,true,[],'finish'],[2,1,false,[],'stop'],
  [0,0,true,[{id:7,state:2}],'reward'],[1,1,true,[],'formation']
 ]){
  const escort=new Escort({},()=>[],()=>{});
  Object.assign(escort,{active:true,options:{formation:1,afterFree:'stop'},phase:'query',deadline:Infinity});
  escort.call=async()=>({status:'ok',command:'ok',remaining,free,open,tasks});
  const actions=[];
  escort.schedule=()=>actions.push('pending');
  escort.request=action=>actions.push(action);
  escort.finish=()=>actions.push('finish');
  escort.stop=()=>actions.push('stop');
  await escort.tick();
  assert.deepEqual(actions,[expected]);
 }
});
test('native Flash callback handles leaving home without consulting viewport size or capturing input',async()=>{
 const {sceneUI}=require('../app/src/main/priority-scene');
 const vm=require('node:vm');
 const calls=[];
 const movie={easyPriorityScene:()=>'home',easyPriorityExit:state=>{calls.push(state);return 'sent';}};
 const c={readyContexts:new Set([1]),api:{sendCommand:async(_,params)=>({result:{
  value:vm.runInNewContext(params.expression,{document:{querySelectorAll:()=>[movie]}})
 }})}};
 const ui=sceneUI(c,()=>true);
 assert.equal(await ui.click('home',()=>true),true);
 assert.deepEqual(calls,['home']);
});
test('a paused queue never advances behind an unrecognized or blocked scene',async()=>{
 for(const scene of ['unknown','blocked','busy']){
  const {q,priority,ui,tasks,log}=fixture();
  let reads=0;
  ui.read=async()=>{reads++;return scene;};
  q.start();
  await tasks.shift()();
  await priority.run('押镖',()=>true,assert.fail);
  while(tasks.length)await tasks.shift()();
  assert.equal(reads,3);
  assert.equal(q.active,false);
  assert.match(q.summary,/状态未确认/);
  assert.deepEqual(log,['wanted']);
 }
});
test('an uncertain or failed second escort check cannot resume a daily queue on an unverified map',async()=>{
 for(const result of ['unknown','error']){
  const {q,c,priority,ui,log,tasks}=fixture();
  const plan={activeId:'default',configurations:[{id:'default',items:q.items}]};
  await q.bindProfile({readProfile:()=>plan,hasCompleted:()=>false},'a');
  const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:()=>false,recordEscort:assert.fail};
  let checks=0;
  ui.checkEscort=async()=>{
   if(!checks++)return 'free:1';
   if(result==='error')throw Error('bridge lost');
   return result;
  };
  ui.read=async()=>'unknown';
  ui.click=assert.fail;
  q.start();
  await tasks.shift()();
  const job=runEscort(c,b,()=>true,()=>hour(11));
  if(result==='error')await assert.rejects(job,/bridge lost/);
  else await job;
  while(tasks.length)await tasks.shift()();
  assert.equal(checks,2);
  assert.equal(q.active,false);
  assert.match(q.summary,/未确认/);
  assert.deepEqual(log,['wanted']);
 }
});
test('queued start during an expired admission checks the current scene before dispatch',async()=>{
 for(const scene of ['unknown','village']){
  const {q,priority,ui,log,tasks}=fixture();
  ui.read=async()=>scene;
  let requested=false;
  await priority.run('忍战',()=>{
   if(!priority.owner)return true;
   if(!requested){requested=true;q.start();}
   return false;
  },assert.fail);
  assert.ok(requested);
  while(tasks.length)await tasks.shift()();
  assert.deepEqual(log,scene==='village'?['wanted','survival']:[]);
  assert.equal(priority.owner,null);
 }
});
test('an existing escort delays a different activity without dropping the daily cursor',async()=>{
 for(const last of ['village','unknown']){
  const {q,priority,ui,log,tasks}=fixture();
  const scenes=['escort','escort','busy',last];
  ui.read=async()=>scenes.shift();
  ui.click=assert.fail;
  q.start();
  await tasks.shift()();
  const started=await priority.run('忍战',()=>true,assert.fail);
  assert.equal(started,false);
  assert.equal(scenes.length,0);
  while(tasks.length)await tasks.shift()();
  assert.deepEqual(log,last==='village'?['wanted','survival']:['wanted']);
 }
});
test('manual stops survive a save and restart, expire and stay isolated by character',async t=>{
 const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'el-stops-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=dir+'/timed.json';
 let now=hour(19);
 t.mock.method(Date,'now',()=>now);
 const {c,q,ui}=fixture();
 c.fairyActivity={stop(){},skipWindow(key){this.completed.add(key);}};
 c.updateFairyActivity=()=>{};
 const role='first',env={ui,live:()=>true,plans:{readProfile:()=>({})}};
 const setup=(key=role)=>{
  const a=new Activities(file,()=>false);
  a.bind(c,key,null,null,null,env);
  t.after(()=>a.release(c));
  return a;
 };
 const a=setup();
 const state=a.state(c);
 Object.assign(state.value,{autoWar:true,beastCapture:true,autoEscort:true});
 a.state(c,state);
 let jobsCancelled=0;
 const fairyKey='arena:'+hour(15);
 for(const [label,slot] of [['组织通灵兽'],['九尾'],['忍战','war:1'],['押镖',hour(21)],['仙界',fairyKey]]){
  const p=q.priority;
  p.sleep=async()=>{};
  await p.run(label,()=>true,async alive=>{
   await a.stop(c,stopPayload(q,'activity'),()=>{jobsCancelled++;});
   assert.equal(alive(),false);
   return false;
  },{slot});
 }
 assert.equal(jobsCancelled,2);
 a.state(c,a.state(c));
 a.release(c);
 const again=setup(),b=again.bindings.get(c);
 assert.equal(again.canCapture(b,now),false);
 assert.match(again.state(c).captureStatus,/手动停止/);
 assert.ok(b.gvg.history.get('war:1').stopped);
 assert.equal(b.gvg.history.has('war:2'),false);
 assert.equal(b.escortStoppedUntil,hour(21));
 assert.ok(c.fairyActivity.completed.has(fairyKey));
 assert.ok(b.value.autoWar&&b.value.autoEscort&&b.value.beastCapture);
 again.release(c);
 const other=setup('other');
 assert.equal(other.bindings.get(c).captureStopped,undefined);
 assert.ok(!c.fairyActivity.completed.has(fairyKey));
 other.release(c);
 now+=86400000;
 const tomorrow=setup(),next=tomorrow.bindings.get(c);
 assert.equal(tomorrow.canCapture(next,now),true);
 assert.equal(next.gvg.history.size,0);
 assert.equal(next.escortStoppedUntil,undefined);
 assert.ok(!c.fairyActivity.completed.has(fairyKey));
});
test('between windows the completed role shows the daily result, never an inferred quota or another role’s record',()=>{
 const {escortState}=require('../app/src/main/timed-escort');
 let now=hour(15);
 const b={key:'a',value:escortSettings({autoEscort:true})};
 const today=Math.floor((hour(12)+28800000)/86400000);
 const q={day:()=>Math.floor((now+28800000)/86400000),profile:{key:'a',store:{
  hasCompleted:(k,d,item)=>k==='a'&&d===today&&item.type==='escort'&&!Object.keys(item.options).length
 }}};
 const result=()=>escortState(q,b,now);
 assert.equal(result().start,hour(18));
 assert.equal(result().active,false);
 assert.equal(result().finished,true);
 assert.equal(result().status,'今日已完成');
 b.escortDay=today;
 b.escortCompleted='今日已完成，剩余 2/3';
 assert.equal(result().status,b.escortCompleted);
 q.profile.key='other';
 assert.equal(result().finished,false);
 assert.equal(result().status,'');
 q.profile.key='a';
 now+=86400000;
 assert.equal(result().finished,false);
 assert.equal(result().status,'');
 b.exhaustedDay=q.day();
 assert.match(result().status,/0\/3/);
 assert.equal(result().finished,true);
});
test('a daily start during the final trust check wins only with a verified scene',async()=>{
 for(const scene of ['unknown','error','village']){
  const {q,log,tasks,priority,ui}=fixture();
  const run=priority.run('押镖',()=>true,async()=>{
   priority.owner.restore=true;
   ui.read=async()=>{
    assert.ok(q.start().queued);
    if(scene==='error')throw Error('lost frame');
    return scene;
   };
   return true;
  });
  if(scene==='error')await assert.rejects(run,/lost frame/);
  else await run;
  while(tasks.length)await tasks.shift()();
  assert.deepEqual(log,scene==='village'?['wanted','survival']:[]);
  assert.equal(priority.owner,null);
 }
});
test('stop all while the timed activity waits for the daily trust handoff cancels that handoff once',async()=>{
 const {q,c,priority,log}=fixture();
 const trust=q.services.trusteeship={active:true,state(){return {active:this.active};},
  async stop(){this.active=false;log.push('stop');}};
 q.active=true;q.trustAfter=true;q.didRun=true;q.runItems=[];q.index=0;
 const a=new Activities('',()=>false);
 a.bindings.set(c,{priority});
 priority.sleep=async()=>{
  assert.equal(priority.owner.waiting,true);
  await a.stop(c,stopPayload(q,'all'),()=>log.push('cancel'));
 };
 await priority.run('九尾',()=>true,assert.fail);
 assert.deepEqual(log,['cancel','stop']);
 assert.equal(trust.active,false);
 assert.equal(q.active,false);
 assert.equal(priority.owner,null);
});
test('stopping before reservation also suppresses a second live tab of the same role',async()=>{
 const a=new Activities('',()=>false);
 const tabs=['a','a','b'].map(key=>{
  const {c,priority,q,ui}=fixture();
  q.profile={key,store:{readProfile:()=>q.profileData,hasCompleted:()=>false}};
  const b={key,priority,value:escortSettings({autoEscort:true}),escortReserved:()=>false,recordEscort:assert.fail};
  a.bindings.set(c,b);
  return {c,q,priority,b,ui};
 });
 const [first,second,other]=tabs;
 first.q.active=true;
 first.priority.sleep=async()=>{
  await a.stop(first.c,stopPayload(first.q,'all'),assert.fail);
 };
 await first.priority.run('押镖',()=>true,assert.fail,{slot:hour(14)});
 assert.equal(other.b.escortStoppedUntil,undefined);
 const checks=[];
 second.ui.checkEscort=async()=>{checks.push('query');return 'closed';};
 await runEscort(second.c,second.b,()=>true,()=>hour(12));
 assert.deepEqual(checks,[]);
 assert.match(second.b.escortStatus,/手动停止/);
 await runEscort(second.c,second.b,()=>true,()=>hour(18));
 assert.deepEqual(checks,['query']);
});
test('a reconnected fairy participant holds the daily boundary until a confirmed return without issuing game actions',async()=>{
 const {FairyActivity}=require('../app/src/main/fairy-activity');
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 for(const reply of [{status:'entered'},{status:'ok',state:{phase:2,player:1,camp:1,auto:true,entered:true,
  now:1100,open:1090,enterEnd:1500,reconnectTimes:0,busy:true,signupPresent:false,reconnectTooLate:false}}]){
  const {q,ui,priority,log,tasks}=fixture();
  const clock={now:()=>Date.parse('2026-12-15T19:42:00+08:00'),setTimeout(){},clearTimeout(){}};
  const actions=[];
  const fairy=new FairyActivity({async sendCommand(_,args){
   actions.push(args.expression.match(/"battlefield","([^"]+)"/)[1]);
   return {result:{value:reply}};
  }},()=>[1],()=>{},clock);
  priority.order=['battlefield'];
  fairy.priority=priority;
  fairy.start();
  q.start();
  await tasks.shift()();
  let scene='busy';
  const waits=[];
  ui.read=async()=>scene;
  ui.click=assert.fail;
  priority.sleep=()=>new Promise(resolve=>waits.push(resolve));
  await fairy.tick();
  assert.equal(priority.owner?.key,'battlefield');
  assert.equal(priority.pending.size,0);
  assert.equal(fairy.completed.has(fairy.eventKey),true);
  await tasks.shift()();
  assert.equal(q.paused,true);
  waits.shift()();
  await tick();
  await tasks.shift()();
  assert.deepEqual(log,['wanted']);
  assert.deepEqual(actions,['query']);
  scene='village';
  waits.shift()();
  await tick();
  assert.equal(priority.owner,null);
  while(tasks.length)await tasks.shift()();
  assert.deepEqual(log,['wanted','survival']);
  fairy.stop();
 }
});
test('completed quota refresh retries transient failures twice without another dispatch',async()=>{
 const {q,c,priority,ui}=fixture();
 q.profile={key:'a',store:{hasCompleted:()=>true}};
 const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:assert.fail,recordEscort:assert.fail};
 const checks=['busy','unknown','busy','unknown','empty'];
 ui.checkEscort=async()=>checks.shift();
 for(let i=0;i<5;i++)await runEscort(c,b,()=>true,()=>hour(12));
 assert.equal(b.escortStatus,'今日已完成');
 assert.equal(checks.length,2);
 for(let i=0;i<5;i++)await runEscort(c,b,()=>true,()=>hour(18));
 assert.equal(b.escortStatus,'今日已完成，剩余 0/3');
 assert.equal(b.quotaReads,2);
 assert.equal(checks.length,0);
 assert.ok(!priority.owner);
});
test('stopping an armed fairy signup in the village cannot resume daily work before the automatic entry',async()=>{
 const {FairyActivity}=require('../app/src/main/fairy-activity');
 const clock={now:()=>Date.parse('2026-12-15T19:33:00+08:00'),setTimeout(){},clearTimeout(){}};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 for(const stage of ['queued','paused','waiting']){
  const {q,priority,tasks,log,c}=fixture();
  const waits=[],actions=[];
  const state={phase:1,player:1,camp:0,auto:true,entered:false,now:1000,open:1300,enterEnd:2500,
   reconnectTimes:0,busy:false,signupPresent:false,reconnectTooLate:false};
  const f=c.fairyActivity=new FairyActivity({async sendCommand(_,args){
   actions.push(args.expression.match(/"battlefield","([^"]+)"/)[1]);
   return {result:{value:{status:'ok',state}}};
  }},()=>[1],()=>{},clock);
  const a=new Activities('',()=>false);
  a.bindings.set(c,{priority,key:'one'});
  f.priority=priority;
  priority.sleep=()=>new Promise(resolve=>waits.push(resolve));
  if(stage!=='queued')q.start();
  f.start();
  await f.tick();
  if(stage==='paused'){
   await tasks.shift()();
   waits.shift()();
  }
  await tick();
  if(stage==='queued')assert.ok(q.start().queued);
  assert.equal(q.paused===true,stage==='paused');
  await a.stop(c,stopPayload(q,'activity'),assert.fail);
  waits.shift()();
  await tick();
  while(tasks.length)await tasks.shift()();
  assert.equal(priority.owner,null);
  assert.equal(q.active,false);
  assert.equal(q.state().queued,false);
  assert.match(q.summary,/自动进入/);
  assert.deepEqual(actions,['query']);
  assert.deepEqual(log,[]);
  f.stop();
 }
});

test('start checks due activities in saved order once before daily tasks, skipping a safe failure',async t=>{
 const {runPass}=require('../app/src/main/activity-pass');
 const {q,priority,c,tasks,log}=fixture();
 t.mock.method(Date,'now',()=>Date.parse('2026-12-23T20:00:00+08:00'));
 let tick,queried=false;
 const b={priority,token:'a',value:{activityOrder:['beast','autoWar','fox','arena'],beastCapture:true,beastMode:'auto',autoWar:true,arena:true},
  capture(){log.push('beast');throw Error('failure');},
  gvg:new (require('../app/src/main/gvg').Gvg)(c,'war',{
   now:Date.now,setTimeout(fn){tick=fn;return 1;},clearTimeout(){}
  })};
 c.readyContexts=new Set([1]);
 c.api={async sendCommand(){if(!queried){queried=true;log.push('war');return {result:{value:'pending'}};}return {result:{value:'ready:1:none'}};}};
 priority.sleep=async()=>tick();
 priority.hasTimed=()=>true;
 priority.runPass=valid=>runPass(c,b,valid);
 q.start();
 await tasks.shift()();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(log,['beast','war']);
 assert.equal(priority.pass,null);
 assert.ok(q.activity.some(x=>x.message.includes('异常跳过 1')));
 await tasks.shift()();
 assert.deepEqual(log,['beast','war','wanted']);
});
test('background eligibility respects role priority and a revoked role cannot claim the queue',async()=>{
 const {priority}=fixture();
 priority.order=['autoEscort','beast'];
 let bound=true;
 priority.live=()=>bound;
 priority.foreground=priority.live;
 const escort=priority.offer('autoEscort',()=>true);
 const capture=priority.run('组织通灵兽',()=>true,async()=>true,{key:'beast'});
 priority.choose();
 assert.equal(await escort,true);
 assert.equal(await capture,false);
 bound=false;
 assert.equal(await priority.run('组织通灵兽',()=>true,async()=>true),false);
});
test('a stopped activity pass cannot start daily tasks or a second activity',async()=>{
 const {q,priority,tasks,log}=fixture();
 priority.hasTimed=()=>true;
 priority.runPass=async valid=>{await q.stop();return valid();};
 q.start();
 await tasks.shift()();
 assert.equal(q.active,false);
 assert.deepEqual(log,[]);
});
test('late trust failure does not stop a replacement or dispatch two cancellations',async()=>{
 const {Trusteeship}=require('../app/src/main/trusteeship');
 const trust=new Trusteeship(null,()=>[],()=>{});
 let reject,cancel=0;
 trust.call=action=>{
  if(action==='trustCancel'){cancel++;throw Error('plugin exited');}
  return new Promise((_,fail)=>{reject=fail;});
 };
 const pending=trust.start(),fail=reject;
 await trust.stop();
 await trust.stop();
 const replacement=trust.start();
 fail(Error('stale'));
 await pending;
 assert.equal(cancel,1);
 assert.equal(trust.active,true);
 await trust.stop();
 reject(Error('stale'));
 await replacement;
});
test('pending or in-flight war queries and unsafe no-op scenes cannot release daily start',async t=>{
 const {runPass}=require('../app/src/main/activity-pass');
 t.mock.method(Date,'now',()=>hour(20));
 for(const state of ['request','checking','unknown']){
  const {c,priority,ui}=fixture();
  const gvg={checkCount:0,answered:true};
  let reads=0;
  ui.read=async()=>{reads++;return state==='unknown'?'busy':'village';};
  priority.sleep=async()=>{gvg.checkCount++;gvg[state]={};};
  const b={priority,value:{activityOrder:['autoWar'],autoWar:true},gvg};
  assert.equal(await runPass(c,b,()=>true),false);
  assert.equal(reads,1);
 }
});
test('ambiguous escort dispatch keeps the reservation and stops daily even in village',async()=>{
 const {q,c,priority}=fixture();
 q.profile={key:'a',store:{hasCompleted:()=>false}};
 let reserved;
 const b={priority,key:'a',value:escortSettings({autoEscort:true}),escortReserved:d=>reserved===d,recordEscort:d=>{reserved=d;}};
 priority.pass={key:'autoEscort'};
 c.escort={start(){throw Error('lost receipt');}};
 await assert.rejects(runEscort(c,b,()=>true,()=>hour(12)),/lost receipt/);
 assert.equal(priority.pass.uncertain,true);
 assert.equal(reserved,q.day());
});
test('manual pass rechecks stopped escort before permitting resume, never clears unknown results',async t=>{
 const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'el-resume-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const a=new Activities(dir+'/a.json',()=>false),{c,q,ui}=fixture();
 t.mock.method(Date,'now',()=>hour(12));
 c.fairyActivity={stop(){}};
 c.updateFairyActivity=()=>{};
 a.bind(c,'a',null,null,null,{ui,live:()=>true,plans:{readProfile:()=>null}});
 t.after(()=>a.release(c));
 const b=a.bindings.get(c);
 b.recordEscort(q.day());
 b.escortStoppedUntil=escortWindow(hour(12)).end;
 a.rememberStop(b,{label:'押镖',slot:b.escortStoppedUntil,escortStarted:true},c);
 ui.checkEscort=async()=>'unknown';
 assert.equal(await b.retryStoppedEscort(()=>true),false);
 assert.ok(b.escortReserved(q.day()));
 ui.checkEscort=async()=>'ongoing';
 assert.equal(await b.retryStoppedEscort(()=>true),true);
 assert.equal(b.escortStoppedUntil,undefined);
});
