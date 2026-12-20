'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {DailyQueue}=require('../app/src/main/daily-queue');
const {DailyPlans,dailyDay}=require('../app/src/main/daily-plans');
const {SealedNinja,ROUTE}=require('../app/src/main/sealed-ninja');
const item={type:'sealed-ninja',enabled:true,options:{formation:0}};
const other={type:'ninja-quiz',enabled:true,options:{}};
const role='10001:2',noon=Date.parse('2026-03-05T04:00:00Z');

function history(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'el-sealed-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return path.join(dir,'plans.json');
}

// Exercise the real Flash call wrapper, patrol state machine, queue and disk history.
// The legacy bridge counts every fight, even when the outcome is false.
async function run(file,results=[],options={}){
 let time=options.time??noon,scene=1,ended=0,result='',watched,trust=0,quiz=0;
 const calls=[],notices=[];
 const clock={now:()=>time,setTimeout(){},clearTimeout(){}};
 const movie={
  easySealedResult(action,token,npc){
   if(action==='watch'){
    if(options.listenerFailed)return '';
    watched={token,npc};result='';return 'ready';
   }
   return watched?.token===token?result:'';
  },
  easySealedNinja(action,to,npc,token){
   calls.push(action);
   if(action==='move')scene=to;
   if(action==='home'){
    if(options.homeFailed)return '{"status":"failed"}';
    scene=1;
   }
   if(action==='fight'){
    if(!options.legacy && !options.listenerFailed)assert.deepEqual(watched,{token,npc});
    if(options.blocked)return '{"status":"blocked"}';
    const win=results[ended++];
    if(win!==null)result=JSON.stringify({npc:options.wrongNpc?9:npc,win,at:time});
   }
   if(action==='approach'&&options.gone)return '{"status":"gone"}';
   if(action==='state'){
    const npcs=scene===ROUTE[0].id?results.map((_,i)=>({id:i+100})):[];
    return JSON.stringify({status:'ok',count:options.noEnd?0:options.jump?ended*2:ended,scene,village:scene===1,
     command:options.failed&&ended?'failed':'ok',target:0,allowed:true,npcs});
   }
   return '{"status":"ok"}';
  }
 };
 if(options.legacy)delete movie.easySealedResult;
 const stale={easySealedNinja(){calls.push('stale');throw Error('stale embed');}};
 const context=vm.createContext({document:{querySelectorAll:()=>options.stale?[stale,movie]:[movie]}});
 const api={async sendCommand(_,request){
  if(request.contextId===0)throw Error('destroyed frame');
  return {result:{value:vm.runInContext(request.expression,context)}};
 }};
 const sealedNinja=new SealedNinja(api,()=>options.stale?[0,1]:[1],message=>queue.record(item.type,message),clock);
 const ninjaQuiz={start(){quiz++;},state:()=>({summary:'忍者测验已完成'})};
 const trusteeship={start(){trust++;},state:()=>({summary:'已进入游戏托管'})};
 const queue=new DailyQueue({sealedNinja,ninjaQuiz,trusteeship},clock);
 queue.onIncomplete=message=>notices.push(message);
 const store=new DailyPlans(file);
 await queue.bindProfile(store,options.role||role);
 if(options.newConfig)queue.configure('create');
 const plan={...item,options:{formation:options.formation||0}};
 queue.save(options.other?[plan,other]:[plan],!!options.trust,undefined,undefined,options.skip!==false);
 if(options.diskFull){
  const write=store.persist.bind(store);
  store.persist=(name,data)=>{
   if(options.diskFull==='settlement'&&data[role]?.sealedPending)return write(name,data);
   throw Error('full');
  };
 }
 queue.start();
 const epoch=queue.epoch;
 await queue.next(epoch);
 for(let i=0;sealedNinja.active && i<120;i++){
  time+=5000;
  await sealedNinja.tick();
  if(options.stopOnFight && ended){await queue.stop();break;}
  if(options.afterReset && ended)time=Date.parse('2026-03-06T05:00:01+08:00');
  queue.observe(epoch);
 }
 assert.equal(sealedNinja.active,false);
 for(let i=0;queue.active && i<3;i++)await queue.next(epoch);
 assert.equal(queue.active,false);
 return {queue,store,service:sealedNinja,calls,notices,trust,quiz,ended,...queue.state()};
}

test('a patrol with no battle stays incomplete, alerts once and still runs later tasks and trust',async t=>{
 const file=history(t);
 const empty=await run(file,[],{other:true,trust:true});
 assert.equal(empty.results[item.type],'incomplete');
 assert.equal(empty.ended,0);
 assert.equal(empty.calls.filter(a=>a==='query').length,ROUTE.filter(s=>!s.home).length);
 assert.match(empty.service.summary,/未检测到封印忍者，未战斗/);
 assert.equal(empty.quiz,1);
 assert.equal(empty.trust,1);
 assert.match(empty.summary,/托管.*未完成/);
 assert.equal(empty.report.today,1);
 assert.equal(empty.report.tracked,2);
 assert.equal(empty.report.incomplete,1);
 assert.equal(empty.report.retryable,0);
 assert.equal(empty.report.error,0);
 assert.deepEqual(empty.notices,[empty.report.notice]);
 assert.match(empty.queue.clearActivity().report.notice,/0\/2.*再次巡查/);
 const second=await run(file,[true,true,true],{other:true});
 assert.equal(second.ended,2);
 assert.equal(second.quiz,0);
 assert.equal(second.report.today,2);
 assert.equal(second.results[item.type],'success');
 assert.equal(second.notices.length,0);
});

test('one confirmed win survives restart, changing formation and configuration; two wins cap all runs',async t=>{
 const file=history(t);
 const first=await run(file,[true],{other:true});
 assert.match(first.report.notice,/1\/2.*只补 1 场/);
 assert.equal(first.report.sealedWins,1);
 assert.equal(first.results[item.type],'incomplete');
 assert.equal(first.store.sealedWins(role,first.queue.day()),1);
 const reopened=new DailyQueue({},{now:()=>noon});
 await reopened.bindProfile(new DailyPlans(file),role);
 assert.equal(reopened.report().sealedWins,1);
 reopened.clock.now=()=>noon+86400000;
 assert.equal(reopened.report().sealedWins,0);
 const second=await run(file,[true,true],{newConfig:true,formation:4});
 assert.ok(second.calls.includes('formation'));
 assert.equal(second.ended,1);
 assert.equal(second.results[item.type],'success');
 assert.equal(second.store.hasCompleted(role,second.queue.day(),other),true);
 const third=await run(file,[true],{skip:false,formation:1});
 assert.deepEqual(third.calls,[]);
 assert.equal(third.report.already,1);
 assert.equal((await run(file,[true,true],{role:'10001:3'})).ended,2);
 assert.equal((await run(file,[true,true],{time:noon+86400000})).ended,2);
});

test('losses do not count as rewards; each run only budgets the current shortfall',async t=>{
 const file=history(t);
 const first=await run(file,[false,true,true]);
 assert.equal(first.ended,2);
 assert.equal(first.report.today,0);
 assert.equal(first.service.completed,1);
 const retry=await run(file,[false,true]);
 assert.equal(retry.ended,1);
 assert.equal(retry.service.completed,1);
 assert.equal(retry.results[item.type],'incomplete');
 const last=await run(file,[true]);
 assert.equal(last.report.today,1);
});

test('an old patrol marker does not skip the next run or invalidate unrelated completion history',async t=>{
 const file=history(t),store=new DailyPlans(file);
 const day=dailyDay(noon);
 store.markCompleted(role,day,item);
 store.markCompleted(role,day,other);
 const next=await run(file,[true],{other:true,gone:true});
 assert.equal(next.results[item.type],'incomplete');
 assert.match(next.service.summary,/已发现封印忍者，未战斗/);
 assert.equal(next.report.today,1);
 assert.equal(next.quiz,0);
});

test('confirmed settlement survives stop or a failed trip home, without double counting',async t=>{
 const file=history(t);
 const stopped=await run(file,[true],{stopOnFight:true});
 assert.equal(stopped.results[item.type],'stopped');
 assert.equal(stopped.store.sealedWins(role,stopped.queue.day()),1);
 const cleanup=await run(file,[true],{homeFailed:true,other:true});
 assert.equal(cleanup.results[item.type],'error');
 assert.equal(cleanup.quiz,0);
 assert.equal(cleanup.notices.length,0);
 assert.equal((await run(file,[true])).ended,0);
});

test('a matching legacy END counts without a result window and records how the count was obtained',async t=>{
 for(const options of [{},{legacy:true},{listenerFailed:true}]){
  const file=history(t);
  const first=await run(file,[null],{...options,other:true,trust:true});
  assert.equal(first.ended,1);
  assert.equal(first.results[item.type],'incomplete');
  assert.equal(first.quiz,1);
  assert.equal(first.trust,1);
  assert.equal(first.service.waitingResult,false);
  assert.equal(first.report.sealedWins,0);
  assert.equal(first.report.sealedByEnd,1);
  assert.match(first.report.notice,/1\/2.*按战斗结束计.*只补 1 场/);
  assert.doesNotMatch(first.report.notice,/已领奖/);
  assert.equal(first.store.checkSealedBattle(role,first.queue.day()),1);
  const next=await run(file,[true,true],{newConfig:true,formation:2});
  assert.equal(next.ended,1);
  assert.equal(next.results[item.type],'success');
  assert.equal(next.report.sealedByEnd,1);
  assert.equal(next.report.sealedWins,1);
  assert.match(next.service.summary,/2\/2.*按战斗结束计/);
  assert.equal((await run(file,[true])).ended,0);
 }
});
test('a loss, no fight or a repeated END cannot become a second reward',async t=>{
 const file=history(t);
 const first=await run(file,[false,null,true]);
 assert.equal(first.ended,2);
 assert.equal(first.service.completed,1);
 assert.equal(first.report.sealedByEnd,1);
 assert.equal(first.report.sealedWins,0);
 const none=await run(file,[]);
 assert.equal(none.ended,0);
 assert.equal(none.service.completed,1);
 const next=await run(file,[null,null]);
 assert.equal(next.ended,1);
 assert.equal(next.report.sealedByEnd,2);
 assert.equal(next.report.sealedWins,0);
 assert.equal(next.results[item.type],'success');
 const tomorrow=await run(file,[],{time:noon+86400000});
 assert.equal(tomorrow.service.completed,0);
 assert.equal(tomorrow.report.sealedByEnd,0);
});
test('a mismatched result or missing END cannot grant a reward or trigger another fight',async t=>{
 for(const options of [{wrongNpc:true},{noEnd:true},{jump:true},{failed:true}]){
  const result=await run(history(t),[options.wrongNpc?true:null,true],options);
  assert.equal(result.ended,1);
  assert.equal(result.results[item.type],'error');
  assert.equal(result.report.today,0);
  assert.equal(result.report.retryable,1);
  assert.equal(result.report.sealedByEnd,0);
 }
});
test('an old unfinished reservation skips only the patrol and starts the next daily task',async t=>{
 const file=history(t);
 new DailyPlans(file).beginSealedBattle(role,dailyDay(noon));
 const result=await run(file,[true,true],{other:true});
 assert.equal(result.ended,0);
 assert.equal(result.quiz,1);
 assert.equal(result.results[item.type],'incomplete');
 assert.equal(result.report.retryable,0);
 assert.match(result.report.notice,/未确认.*暂停/);
 assert.equal(result.report.sealedWins,0);
 assert.throws(()=>result.store.checkSealedBattle(role,dailyDay(noon)),/结算未确认/);
});

test('a rejected challenge or explicit FAIL with no END releases the reservation and does not stop the queue',async t=>{
 for(const options of [{blocked:true},{noEnd:true,failed:true}]){
  const file=history(t);
  const attempt=await run(file,[null],{...options,other:true});
  assert.equal(attempt.ended,options.blocked?0:1);
  assert.equal(attempt.results[item.type],'incomplete');
  assert.equal(attempt.quiz,1);
  assert.equal(attempt.service.waitingResult,false);
  assert.equal(attempt.store.checkSealedBattle(role,dailyDay(noon)),0);
  assert.equal((await run(file,[true,true])).ended,2);
 }
});

test('restarting the same queue during a stopped battle skips just that patrol and keeps the late observer',async t=>{
 const file=history(t);
 const {queue,service,store,calls,notices}=await run(file,[null,true],{stopOnFight:true,other:true});
 assert.equal(service.waitingResult,true);
 assert.equal(store.sealedPatrols.has(role),true);
 queue.start();
 const epoch=queue.epoch;
 for(let i=0;queue.active && i<4;i++)await queue.next(epoch);
 assert.equal(queue.active,false);
 assert.equal(queue.results[item.type],'incomplete');
 assert.equal(queue.results[other.type],'success');
 assert.equal(queue.report().error,0);
 assert.equal(queue.report().retryable,0);
 assert.deepEqual(notices,[queue.report().notice]);
 assert.match(notices[0],/本轮跳过/);
 assert.equal(calls.filter(action=>action==='fight').length,1);
 assert.equal(calls.filter(action=>action==='start').length,1);
 assert.equal(service.waitingResult,true);
 const late={npc:service.pendingNpc,win:true,at:service.fightRequestedAt};
 service.call=async action=>action==='observe'?{status:'ok',result:late}:{status:'ok'};
 await service.observeStoppedBattle();
 assert.equal(store.sealedPatrols.size,0);
 assert.equal(service.waitingResult,false);
 assert.equal(queue.report().sealedWins,1);
 assert.match(queue.report().notice,/只补 1 场/);
 assert.equal((await run(file,[true,true])).ended,1);
});

test('a stale context and embed do not block discovery or receive a replayed fight',async t=>{
 const result=await run(history(t),[true,true],{stale:true});
 assert.equal(result.ended,2);
 assert.equal(result.calls.filter(a=>a==='stale').length,1);
 assert.equal(result.report.sealedWins,2);
});

test('a write failure before dispatch prevents the fight, without creating a completion record',async t=>{
 const file=history(t);
 const failed=await run(file,[true,true],{diskFull:true});
 assert.equal(failed.ended,0);
 assert.match(failed.service.summary,/保存失败/);
 assert.equal(fs.existsSync(failed.store.historyFile),false);
});

test('a failed settlement write keeps the known win in memory and blocks duplicate dispatch after restart',async t=>{
 const file=history(t);
 const failed=await run(file,[true,true],{diskFull:'settlement'});
 assert.equal(failed.ended,1);
 assert.equal(failed.results[item.type],'error');
 assert.match(failed.service.summary,/保存失败/);
 assert.equal(failed.store.sealedWins(role,failed.queue.day()),1);
 assert.throws(()=>failed.store.checkSealedBattle(role,failed.queue.day()),/结算未确认/);
 assert.equal((await run(file,[true,true])).ended,0);
 assert.equal((await run(file,[true,true],{time:noon+86400000})).ended,2);
});

test('an unfinished battle survives a restart and does not masquerade as an empty patrol',async t=>{
 const file=history(t);
 const failed=await run(file,[null,true],{noEnd:true});
 assert.equal(failed.ended,1);
 assert.equal((await run(file,[true,true])).ended,0);
});

test('stop with a fight in flight retains only the settlement observer until the late result',async t=>{
 for(const won of [true,false]){
  const file=history(t),store=new DailyPlans(file);
  const timers=[],commands=[];
  const clock={now:()=>noon,setTimeout(fn){timers.push(fn);},clearTimeout(){}};
  const service=new SealedNinja({},()=>[1],()=>{},clock);
  let dispatch,settled=false;
  service.call=async action=>{
   commands.push(action);
   if(action==='fight')return new Promise(done=>{dispatch=done;});
   if(action==='state')return {status:'ok',count:0,allowed:true,scene:ROUTE[0].id,command:'ok',npcs:[{id:7}]};
   if(action==='observe' && settled)return {status:'ok',result:{npc:7,win:won,at:noon}};
   return {status:'ok'};
  };
  await service.start({},{store,key:role});
  timers.length=0;
  Object.assign(service,{phase:'approach',scene:ROUTE[0].id,npc:7,deadline:noon+10000});
  const tick=service.tick();
  await Promise.resolve();
  const stop=service.stop();
  assert.throws(()=>new DailyPlans(file).checkSealedBattle(role,dailyDay(noon)),/结算未确认/);
  dispatch({status:'pending'});
  await Promise.all([tick,stop]);
  assert.equal(service.active,false);
  await assert.rejects(service.start({},{store,key:role}),/等待结算/);
  await timers.shift()();
  settled=true;
  await timers.shift()();
  assert.deepEqual(commands,['start','state','fight','stop','observe','observe','detach']);
  assert.equal(store.sealedPatrols.size,0);
  assert.equal(new DailyPlans(file).checkSealedBattle(role,dailyDay(noon)),won?1:0);
  assert.equal(timers.length,0);
 }
});

test('legacy midnight records written before 05:00 stay in the old period without blocking later daily tasks',async t=>{
 const at=Date.parse('2026-03-06T01:20:00+08:00'),period=dailyDay(at);
 const file=history(t),name=file+'.completed.json';
 fs.writeFileSync(name,JSON.stringify({[role]:{day:period+1,tasks:[JSON.stringify([other.type,other.options])]}}));
 fs.utimesSync(name,at/1000,at/1000);
 const before=await run(file,[true],{time:at,other:true});
 assert.equal(before.report.sealedWins,1);
 assert.equal(before.quiz,0);
 const after=await run(file,[true,true],{time:at+4*3600000,other:true});
 assert.equal(after.ended,2);
 assert.equal(after.quiz,1);
});

test('invalid saved dates cannot clear a recorded win or be replaced by another task',async t=>{
 const file=history(t);
 fs.writeFileSync(file+'.completed.json',JSON.stringify({[role]:{day:'bad date',sealedWins:1,tasks:[]}}));
 const result=await run(file,[true,true]);
 assert.equal(result.ended,0);
 assert.equal(result.report.unavailable,true);
 assert.throws(()=>result.store.markCompleted(role,dailyDay(noon),other),/日期无效/);
});

test('an END just before 05:00 in Beijing is not charged to the next day',async t=>{
 const file=history(t);
 const result=await run(file,[true,true],{time:Date.parse('2026-03-06T04:59:30+08:00'),afterReset:true});
 assert.equal(result.ended,1);
 assert.equal(result.store.sealedWins(role,result.queue.day()-1),1);
 assert.equal(result.store.sealedWins(role,result.queue.day()),0);
 assert.equal(result.results[item.type],'incomplete');
});

test('one patrol per role even during async start, with release on rejection and stop',async t=>{
 const store=new DailyPlans(history(t)),profile={store,key:role};
 const clock={now:()=>noon,setTimeout(){},clearTimeout(){}};
 const a=new SealedNinja({},()=>[],()=>{},clock);
 const b=new SealedNinja({},()=>[],()=>{},clock);
 let resolve;
 a.call=()=>new Promise(done=>{resolve=done;});
 b.call=async()=>({status:'ok'});
 const first=a.start({},profile);
 await assert.rejects(b.start({},profile),/其他标签页/);
 resolve({status:'blocked'});
 await assert.rejects(first,/大地图/);
 await b.start({},profile);
 await a.stop();
 assert.ok(store.sealedPatrols.has(role));
 a.call=b.call;
 await a.start({},{store,key:'10001:3'});
 await Promise.all([a.stop(),b.stop()]);
 assert.equal(store.sealedPatrols.size,0);
 await a.start({},profile);
 await a.stop();
});

test('corrupt history stops before a fight without changing anyone’s records',async t=>{
 const file=history(t);
 fs.writeFileSync(file+'.completed.json','broken');
 const failed=await run(file,[true,true]);
 assert.equal(failed.report.unavailable,true);
 assert.equal(failed.results[item.type],'error');
 assert.deepEqual(failed.calls,[]);
 assert.equal(fs.readFileSync(file+'.completed.json','utf8'),'broken');
});

test('a legacy END from a patrol started before the reset does not use a new-day slot',async t=>{
 const file=history(t);
 const result=await run(file,[null,true],{time:Date.parse('2026-03-06T04:59:30+08:00'),afterReset:true});
 assert.equal(result.ended,1);
 assert.equal(result.store.sealedProgress(role,result.queue.day()-1).byEnd,1);
 assert.equal(result.store.sealedProgress(role,result.queue.day()).total,0);
 assert.equal(result.results[item.type],'incomplete');
});

test('reject invalid fallback counts before spending a fight',async t=>{
 for(const byEnd of [-1,1.5,2,'1',null]){
  const file=history(t);
  fs.writeFileSync(file+'.completed.json',JSON.stringify({[role]:{day:dailyDay(noon),sealedWins:1,sealedByEnd:byEnd,tasks:[]}}));
  const result=await run(file,[true,true]);
  assert.equal(result.ended,0);
  assert.equal(result.report.unavailable,true);
  assert.equal(result.report.today,0);
 }
});

test('compiled result observer corresponds to the checked-in source',()=>{
 const {source,abc}=require('../app/src/main/sealed-adapter.json');
 const bytes=fs.readFileSync(path.join(__dirname,'../scripts/activity/EasySealed.hx'));
 assert.equal(source,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
 assert.ok(Buffer.from(abc,'base64').includes(Buffer.from('easySealedResult')));
});
