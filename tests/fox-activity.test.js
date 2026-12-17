'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {autoBattle}=require('../app/src/main/activity-battle');

// A clock and Flash display states, no real role, network or window.
function simulate({on=false,left=2,delay=600000,stall,change,blocked,restore=true,modify}={}){
 let time=0,pressed=0,started=null,confirmed=null,samples=0;
 let view=left?'fox'+(on?'On':'Off')+left:'fox0';
 const clicks=[],messages=[];
 const advance=()=>{
  if(time>=delay+1800&&view==='foxOn'+left&&started===null&&stall!=='start'){
   view='fight';started=time;
  }
  if(view==='confirm'&&confirmed!==null&&time-confirmed>=500&&stall!=='return'){
   left--;
   view=left?'fox'+(restore?'On':'Off')+left:'fox0';
  }
 };
 const io={kind:'fox',untilStart:()=>Math.max(0,delay-time),now:()=>time,
  notify:s=>messages.push(s),sleep:async ms=>{time+=ms;advance();},
  check(){if(time>700000)throw Error('unbounded loop');},
  read:async()=>{
   advance();
   const battle=['fight','confirm'].includes(view);
   return {scene:change&&time>=change?9:42,contextId:11,battling:battle,fighting:battle,type:37};
  },
  frame:async()=>{
   samples++;
   if(blocked&&samples<=blocked)return {view:'unknown',reason:'auto-dialog'};
   const result={view,x:view==='confirm'?770:view==='fight'?910:421,y:200,width:1040,height:680};
   return modify?modify(result,samples):result;
  },
  click(x,y,width,height){
   assert.deepEqual([x,y,width,height],[view==='confirm'?770:view==='fight'?910:421,200,1040,680]);
   clicks.push({view,time,x,y});
   if(view===stall)return;
   if(view.startsWith('foxOff')){pressed++;view='foxOn'+left;}
   else if(view.startsWith('foxOn'))view='foxOff'+left;
   else if(view==='fight')view='confirm';
   else if(view==='confirm')confirmed=time;
   else throw Error('unexpected input');
  }
 };
 return {run:()=>autoBattle(io),clicks,messages,views:()=>clicks.map(c=>c.view),
  state:()=>({started,confirmed,time,pressed,samples,view})};
}
test('10-minute fox preparation enables once, starts timing at battle, confirms once and restores the checkbox',async()=>{
 const f=simulate({blocked:2});
 assert.match(await f.run(),/自动战斗已关闭/);
 assert.deepEqual(f.views(),['foxOff2','fight','confirm','foxOn1']);
 assert.ok(f.clicks[0].time<5000);
 assert.ok(f.state().started>=600000);
 assert.ok(f.clicks[1].time-f.state().started>=3000);
 assert.ok(f.clicks[1].time-f.state().started<4000);
 assert.ok(f.clicks[3].time>f.state().confirmed);
 assert.ok(f.state().samples<70,'no display-tree polling over the 10-minute countdown');
});
test('initially selected, zero attempts, last attempt and native switch reset never trigger extra inputs',async()=>{
 for(const [options,expected] of [
  [{on:true},['fight','confirm']],[{left:0},[]],
  [{left:1},['foxOff1','fight','confirm']],[{restore:false},['foxOff2','fight','confirm']]
 ]){
  const f=simulate({...options,delay:0});
  await f.run();
  assert.deepEqual(f.views(),expected);
 }
});
test('a stale switch, loss of map, stalled battle and return timeout never repeat the toggle or a failed action',async()=>{
 for(const [options,expected] of [
  [{stall:'foxOff2'},['foxOff2']],[{change:4300},['foxOff2']],
  [{stall:'start'},['foxOff2']],[{stall:'return'},['foxOff2','fight','confirm']],
  [{stall:'foxOn1'},['foxOff2','fight','confirm','foxOn1']]
 ]){
  const f=simulate(options);
  await assert.rejects(f.run(),/手动核对九尾自动战斗/);
  assert.deepEqual(f.views(),expected);
 }
});
test('alternating readable toggle states never keep the waiting loop alive indefinitely',async()=>{
 const f=simulate({modify:(p,n)=>({...p,view:n%2?'foxOn2':'foxOff2'})});
 await assert.rejects(f.run(),/九尾自动战斗/);
 assert.ok(f.state().time<7000);
 assert.deepEqual(f.views(),[]);
});
test('ambiguous, changed or covered auto switches stop with zero clicks',async()=>{
 for(const modify of [
  ()=>({view:'unknown',reason:'auto-unknown'}),
  (p,n)=>n>2?{...p,view:'foxOn2'}:p,
  (p,n)=>n>2?{...p,view:'foxOff1'}:p,
  (p,n)=>n>2?{...p,x:p.x+7}:p,
  (p,n)=>n>2?{view:'unknown',reason:'auto-dialog'}:p
 ]){
  const f=simulate({modify});
  await assert.rejects(f.run(),/自动战斗|画面已变化|位置已变化/);
  assert.deepEqual(f.views(),[]);
 }
});
