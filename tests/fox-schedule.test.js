'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {phase,checkFox,eligible,awaitVillage,watchFox,dailyDay}=require('../app/src/main/fox-schedule');
const {autoBattle}=require('../app/src/main/activity-battle');
const {model}=require('../app/src/main/activity-modes');
const {validate}=require('../app/src/main/timed-activities');
const at=time=>Date.parse('2026-12-24T'+time+':00+08:00');
test('Thursday Beijing probe and admission use different windows and the game resets at 05:00',()=>{
 for(const [time,state] of Object.entries({'20:09':'closed','20:10':'probe','20:14':'probe','20:15':'enter','20:34':'enter','20:35':'closed'})){
  assert.equal(phase(at(time)),state);
  assert.equal(phase(at(time)+86400000),'closed');
 }
 assert.equal(dailyDay(at('04:59'))+1,dailyDay(at('05:00')));
});
function setup(mode){
 const v=model({});
 v.activities.fox.mode=mode;
 const calls=[];
 const b={priority:{live:()=>true},value:validate({...v,foxRetreat:true}),token:'t',
  foxRecord:()=>null,fox:(...args)=>calls.push(args)};
 const c={readyContexts:new Set([1]),api:{sendCommand:async(_,params)=>{
  assert.match(params.expression,/"fox","query"/);
  calls.push('query');return {result:{value:'open'}};
 }}};
 return {b,c,calls};
}
test('no timer for run-only, no early dispatch, manual pass keeps the saved retreat preference',async()=>{
 const {b,c,calls}=setup('run');
 watchFox(c,b,()=>true,{clearTimeout(){},setTimeout:assert.fail});
 assert.equal(eligible(b,at('20:15'),false),false);
 b.priority.pass={key:'fox'};
 for(const t of ['20:10','20:15'])await checkFox(c,b,()=>true,true,()=>at(t));
 assert.deepEqual(calls,['query','query',['t',true,true]]);
 for(const status of ['completed','uncertain','stopped']){
  b.foxRecord=()=>status;
  assert.equal(eligible(b,at('20:21'),true),false);
 }
});
test('late login admits an open fox once and role change removes the timer',async()=>{
 const {b,c,calls}=setup('timed');
 let timer;
 watchFox(c,b,()=>true,{now:()=>at('20:22'),clearTimeout(){},setTimeout(fn){timer=fn;}});
 await timer();assert.deepEqual(calls,['query',['t',true,false]]);
 b.token='new';await timer();assert.equal(calls.length,2);
});
test('hold through preparation, leave once and require a verified village',async()=>{
 const states=['busy','busy','ready','village'];
 let leaves=0;
 const p={ui:{read:async()=>states.shift()},sleep:async()=>{}};
 assert.equal(await awaitVillage(p,()=>true,async()=>{leaves++;return 'sent';}),true);
 assert.equal(leaves,1);
 assert.equal(states.length,0);
});
test('scheduled full battle only presses the free Flash toggle, no fallback mouse or retreat',async()=>{
 let view='foxOff2',time=0;
 const events=[];
 const args={kind:'fox',stay:true,flashOnly:true,read:async()=>({contextId:1,scene:2,battling:false,fighting:false}),
  check(){},notify(){},now:()=>time,sleep:async ms=>{time+=ms;},click:assert.fail,frame:async()=>({view,flash:'click'}),
  pressControl:async (v,event)=>{events.push([v,event]);view='foxOn2';return 'sent';}};
 assert.match(await autoBattle(args),/保持免费自动战斗/);
 assert.deepEqual(events,[['foxOff2','click']]);
 await assert.rejects(autoBattle({...args,frame:async()=>({view:'foxOff2',x:10,y:12,width:100,height:90})}),/Flash/);
});

test('a late read cannot transfer admission to a different role',async()=>{
 const {b,c,calls}=setup('timed');
 c.api.sendCommand=async()=>{b.token='new';return {result:{value:'open'}};};
 await assert.rejects(checkFox(c,b,()=>true,false,()=>at('20:15')),/停止/);
 assert.deepEqual(calls,[]);
});
test('ambiguous leave reply is not repeated and cannot resume before village',async()=>{
 let sends=0,reads=0;
 const p={q:{add(){}},ui:{read:async()=>++reads>6?'village':'ready'},sleep:async()=>{}};
 assert.equal(await awaitVillage(p,()=>true,async()=>{sends++;throw Error('timeout');}),true);
 assert.equal(sends,1);assert.equal(reads,7);
});
test('reservation and manual stop persist across relaunch and expire at 05:00',t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const {Activities}=require('../app/src/main/timed-activities');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fox-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 t.mock.method(Date,'now',()=>at('20:15'));
 const c={fairyActivity:{stop(){}},updateFairyActivity(){},hasAuthenticatedPlayer:()=>true,dailyQueue:{}};
 const env={plans:{readProfile(){}},live:()=>true,ui:{}};
 function bind(){
  const a=new Activities(path.join(dir,'activities.json'),()=>false);
  a.bind(c,'role',null,null,null,env);
  t.after(()=>a.release(c));
  return a.bindings.get(c);
 }
 const first=bind();
 first.value=validate({...model({}),activities:{...model({}).activities,fox:{mode:'timed'}},foxRetreat:true});
 first.markFox('uncertain');
 const second=bind();
 assert.equal(second.value.activities.fox.mode,'timed');
 assert.equal(second.value.foxRetreat,true);
 assert.throws(()=>second.markFox('uncertain'),/今日九尾/);
 second.markFox('stopped');
 second.markFox('completed');
 const third=bind();
 assert.equal(third.foxRecord(at('04:59')+86400000),'stopped');
 assert.equal(third.foxRecord(at('05:00')+86400000),null);
});

test('joining an ongoing fight requests free auto once without retreat or mouse',async()=>{
 const events=[];
 let time=0,view='foxOff1';
 const args={kind:'fox',stay:true,flashOnly:true,check(){},notify(){},click:assert.fail,
  now:()=>time,sleep:async ms=>{time+=ms;},
  frame:async()=>({view,flash:'click'}),
  pressControl:async (v,e)=>{events.push([v,e]);view='foxOn1';return 'sent';},
  read:async()=>({contextId:1,scene:42,battling:time<1800,fighting:time<1800,type:37}),
  enableBattle:async()=>{events.push('auto');return 'sent';}};
 assert.match(await autoBattle(args),/保持免费自动战斗/);
 assert.deepEqual(events,['auto',['foxOff1','click']]);
 time=0;view='fox0';
 assert.match(await autoBattle(args),/剩余次数为 0/);
 assert.deepEqual(events,['auto',['foxOff1','click'],'auto']);
 time=0;
 await assert.rejects(autoBattle({...args,enableBattle:async()=>'missing'}),/未确认/);
});
test('fox uses the two battle controls once, three seconds from confirmed combat',async()=>{
 let time=0,view='foxOn2',start;
 const seen=[];
 await autoBattle({kind:'fox',flashOnly:true,check(){},notify(){},click:assert.fail,
  sleep:async ms=>{time+=ms;if(time>=1000&&!start){view='fight';start=time;}},now:()=>time,
  read:async()=>({contextId:1,scene:42,battling:!!start,fighting:!!start,type:37}),
  frame:async()=>({view,flash:'click'}),
  pressControl:async (v,e)=>{
   assert.equal(v,view);assert.ok(time-start>=3000);
   seen.push([v,e]);view=v==='fight'?'confirm':'done';return 'sent';
  }});
 assert.deepEqual(seen,[['fight','click'],['confirm','click']]);
});

function probe(replies){
 const {c,b,calls}=setup('timed');
 const log=[];
 c.log=message=>log.push(message);
 c.api.sendCommand=async(_,params)=>{
  const action=/"fox","(query|state)"\)$/.exec(params.expression)?.[1];
  assert.ok(action);
  calls.push(action);
  return {result:{value:replies.shift()}};
 };
 const run=(time='20:15',sleep=async()=>{})=>checkFox(c,b,()=>true,false,()=>at(time),sleep);
 return {c,b,calls,run,log};
}
test('delayed open reads the same Flash model without repeating the request',async()=>{
 const p=probe(['closed','closed','open']);
 await p.run();
 assert.deepEqual(p.calls,['query','state','state',['t',true,false]]);
});
test('manual map entry while waiting is handed to the existing battle flow, but never before 20:15',async()=>{
 const p=probe(['inside:42','closed','inside:42']);
 await p.run('20:14');
 assert.deepEqual(p.calls,['query']);
 assert.match(p.b.foxMessage,/已在九尾地图/);
 await p.run();
 assert.deepEqual(p.calls,['query','query','state',['t',true,false]]);
});
test('late status cannot start an activity after a role change, stop or window end',async()=>{
 for(const why of ['role','stop','end']){
  const p=probe(['closed','open']);
  let time=at('20:34');
  await checkFox(p.c,p.b,()=>true,false,()=>time,async()=>{
   if(why==='role')p.b.token='new';
   if(why==='stop')p.b.foxRecord=()=> 'stopped';
   if(why==='end')time=at('20:35');
  });
  assert.deepEqual(p.calls,['query']);
 }
});
test('the panel distinguishes not ready, no bridge, unknown and closed without raw Flash text',async()=>{
 const p=probe(['missing','missing','PRIVATE','closed','closed','closed','closed']);
 const status=()=>require('../app/src/main/activity-status').monitor(p.b,
  {escort:{},windows:{arena:{},battlefield:{}}},at('20:15')).statuses.fox;
 assert.equal(status().label,'等待首次检查');
 p.b.priority.live=()=>false;
 await p.run();
 assert.equal(status().label,'等待角色就绪');
 assert.deepEqual(p.calls,[]);
 p.b.priority.live=()=>true;
 await p.run();
 await p.run();
 assert.match(status().label,/未找到九尾/);
 assert.equal(p.log.length,2);
 await p.run();
 assert.equal(status().label,'未识别九尾状态');
 await p.run();
 assert.equal(status().label,'尚未确认开放');
 assert.doesNotMatch(p.log.join(''),/PRIVATE/);
 assert.deepEqual(p.calls,['query','query','query','query','state','state','state']);
});
test('a timed-out Flash read holds its slot until settlement, never entering on late replies',async()=>{
 const p=probe(['open']);
 const send=p.c.api.sendCommand;
 let finish,expire;
 p.c.api.sendCommand=()=>new Promise(resolve=>{finish=resolve;});
 const original=global.setTimeout;
 try{
  global.setTimeout=fn=>{expire=fn;};
  const first=p.run();
  expire();
  await first;
 }finally{global.setTimeout=original;}
 assert.equal(p.b.foxMessage,'查询超时');
 p.c.api.sendCommand=send;
 await p.run();
 assert.equal(p.b.foxMessage,'等待上次查询返回');
 finish({result:{value:'open'}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(p.calls,[]);
 await p.run();
 assert.deepEqual(p.calls,['query',['t',true,false]]);
});
test('losing priority while reading Flash cancels quietly',async()=>{
 const p=probe([]);
 p.c.api.sendCommand=async()=>{p.b.priority.owner={};return {result:{value:'open'}};};
 await p.run();
 assert.deepEqual(p.log,[]);
 assert.deepEqual(p.calls,[]);
});
