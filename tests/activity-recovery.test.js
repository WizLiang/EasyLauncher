'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runPass}=require('../app/src/main/activity-pass');
const {ActivityPriority}=require('../app/src/main/activity-priority');
const {awaitVillage}=require('../app/src/main/fox-schedule');
const {names}=require('../app/src/main/activity-modes');

function setup(key){
 const log=[],q={profile:{key:'role'},day:()=>1,add:m=>log.push(m)};
 const c={dailyQueue:q};
 const ui={read:async()=>'village',checkEscort:async()=>'free:1'};
 const p=new ActivityPriority(c,ui,()=>true,async()=>{});
 const skip=p.recovery={key,token:1,profile:q.profile,day:1};
 const value={activityOrder:[key],activities:{[names[key]]:{mode:'run'}}};
 const b={priority:p,token:1,key:'role',value};
 const run=()=>runPass(c,b,()=>true,skip);
 return {p,q,b,ui,run,log};
}
for(const key of Object.keys(names)){
 test(key+' recovery requires stable village and consumes one exception',async()=>{
  const {ui,run,log}=setup(key);
  let reads=0;
  ui.read=async()=>{reads++;return 'village';};
  assert.equal(await run(),true);
  assert.equal(reads,2);
  assert.match(log[0],/本轮跳过/);
  assert.equal(await run(),false);
  const other=setup(key);
  other.ui.read=async()=>++reads===3?'village':'busy';
  assert.equal(await other.run(),false);
 });
}
test('skip cannot override in-flight escort, role switch or an outstanding war request',async()=>{
 const escort=setup('autoEscort');
 escort.ui.checkEscort=async()=>'ongoing';
 assert.equal(await escort.run(),false);
 const war=setup('autoWar');
 war.b.gvg={attempt:{}};
 assert.equal(await war.run(),false);
 const fox=setup('fox');
 fox.p.sleep=async()=>{fox.q.profile={key:'other'};};
 assert.equal(await fox.run(),false);
});
test('failed listener check offers a one-use recovery bound to that profile',async t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-12-26T20:00:00+08:00'));
 const {p,q,b}=setup('autoWar');
 p.recovery=null;
 assert.equal(await runPass(p.c,b,()=>true),false);
 assert.equal(p.recovery.key,'autoWar');
 assert.equal(p.recovery.profile,q.profile);
 assert.match(q.passStopReason,/忍界大战/);
});
for(const fox of [true,false]){
 test('unconfirmed village return times out safely '+fox,async()=>{
  const {p,ui,log}=setup('fox');
  p.owner={title:fox?'九尾':'仙界'};
  ui.read=async()=>'unknown';
  let waits=0;
  p.sleep=async()=>{assert.ok(++waits<=1800);};
  assert.equal(await (fox?awaitVillage(p,()=>true):p.untilVillage(()=>true)),false);
  assert.equal(p.needsVillage,true);
  assert.match(log[0],/回村超时/);
 });
}

for(const scenario of ['empty','disabled','timed','unsafe','busy','already','off','retry']){
 test('empty daily handoff: '+scenario,async()=>{
  const {DailyQueue}=require('../app/src/main/daily-queue');
  const log=[],tasks=[];
  const trust={state:()=>({summary:'已进入游戏托管'}),start:()=>log.push('trust'),stop:()=>{}};
  const q=new DailyQueue({trusteeship:trust},{now:Date.now,setTimeout:fn=>tasks.push(fn),clearTimeout(){}});
  q.trustAfter=scenario!=='off';
  if(scenario==='disabled')q.items=[{enabled:false,type:'survival',options:{}}];
  q.priority={pending:new Map(),live:()=>true,foreground:()=>true,
   ui:{read:async()=>scenario==='already'?'trust':scenario==='busy'?'busy':'village'},
   hasTimed:()=>['timed','unsafe'].includes(scenario),runPass:async()=>{log.push('pass');return scenario!=='unsafe';}};
  if(scenario==='off'||scenario==='retry'){
   assert.throws(()=>q.start(undefined,undefined,scenario==='retry'));
   return;
  }
  q.start();
  for(let i=0;i<5&&tasks.length;i++){
   tasks.shift()();
   await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal(q.active,false);
  assert.deepEqual(log,scenario==='unsafe'?['pass']:scenario==='timed'?['pass','trust']:
   ['already','busy'].includes(scenario)?[]:['trust']);
 });
}
