'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {autoBattle}=require('../app/src/main/activity-battle');
function simulation({kind='beast',left=2,freeze,change,stop,modify,mutate,delayed=false}={}){
 let time=0,view=kind==='fox'?'fight':'map'+left;
 const clicks=[],receipts=[];
 let pending=false;
 let index=0;
 const controls={map1:[313,55],map2:[313,55],fight:[855,612],confirm:[701,523],reward:[441,455]};
 const api={kind,notify(){},now:()=>time,sleep:async ms=>{time+=ms;},
  check(){if(stop&&time>=stop)throw Error('已停止');},
  async read(){
   const fight=['fight','confirm'].includes(view);
   const state={battling:fight,fighting:fight,type:7,scene:change&&time>=change?4:3,contextId:9};
   return mutate?mutate(state,index,view):state;
  },
  frame:async()=>{
   if(pending){
    pending=false;
    receipts.push([left,clicks.length]);
    return {view:'reward',x:441,y:455,width:950,height:700};
   }
   const [x,y]=controls[view]||[];
   const point={view,x,y,width:950,height:700};
   return modify?modify(point,++index):point;
  },
  click(x,y){
   clicks.push([x,y,time]);
   if(view===freeze)return;
   if(view.startsWith('map'))view='fight';
   else if(view==='fight')view='confirm';
   else if(view==='confirm')view='reward';
   else if(view==='reward'){view='map'+(--left);pending=delayed;}
  }};
 return {clicks,receipts,advance:()=>api.click(),run:overrides=>autoBattle({...api,...overrides})};
}
test('background beast completes retreat, confirmation and reward via Flash only',async()=>{
 const f=simulation({left:1,modify:({view})=>({view,flash:'click'})});
 const sent=[];
 await f.run({click:assert.fail,pressControl:async(view,event)=>{
  assert.equal(event,'click');
  sent.push(view);
  f.advance();
  return 'sent';
 }});
 assert.deepEqual(sent,['map1','fight','confirm','reward']);
});
test('Flash portrait dispatch never falls through to a mouse click or repeats on ambiguous result',async()=>{
 for(const result of ['sent','unknown']){
  const f=simulation({left:1,modify:p=>({...p,direct:'mouseDown'})});
  const events=[];
  await assert.rejects(f.run({pressControl:async(view,event)=>{assert.equal(event,'mouseDown');events.push(view);return result;}}),result==='sent'?/战斗|开战/:/头像点击/);
  assert.deepEqual(events,['map1']);
  assert.deepEqual(f.clicks,[]);
 }
});
test('beast uses only remaining attempts after verifying each receipt and reduced count',async()=>{
 for(const left of [0,1,2]){
  const f=simulation({left,delayed:true});
  await f.run();
  assert.equal(f.clicks.length,left*4);
  assert.deepEqual(f.receipts,Array.from({length:left},(_,i)=>[left-i-1,4*(i+1)]));
  for(let i=0;i<left;i++){
   const attempt=f.clicks.slice(4*i,4*i+4);
   assert.deepEqual(attempt.map(([x,y])=>[x,y]),[[313,55],[855,612],[701,523],[441,455]]);
   assert.ok(attempt[1][2]-attempt[0][2]>=3000);
  }
 }
});
test('timeout, missing confirmation, stale reward, scene change or cancellation cannot repeat a click',async()=>{
 for(const [options,n] of [[{freeze:'map2'},1],[{freeze:'fight'},2],[{freeze:'confirm'},3],[{freeze:'reward'},4],[{change:700},1],[{stop:700},1]]){
  const f=simulation(options);
  await assert.rejects(f.run());
  assert.equal(f.clicks.length,n);
 }
});
test('native fox only retreats and confirms once after 3s, never clicks a reward or boss',async()=>{
 const f=simulation({kind:'fox'});
 await f.run();
 assert.deepEqual(f.clicks.map(a=>a.slice(0,2)),[[855,612],[701,523]]);
 assert.ok(f.clicks[0][2]>=3000);
});
test('beast resamples on resize before entry and during the retreat check without duplicate input',async()=>{
 let revision=0,fights=0;
 const f=simulation({left:1,modify(p,i){
  if(i===3 || (p.view==='fight'&&++fights===16))revision++;
  return {...p,x:p.x+100*revision,width:p.width+100*revision};
 }});
 await f.run({layoutRevision:()=>revision});
 assert.equal(revision,2);
 assert.deepEqual(f.clicks.map(([x])=>x),[413,1055,901,641]);
});
test('continuous resizing times out without input',async()=>{
 let revision=0;
 const f=simulation();
 await assert.rejects(f.run({layoutRevision:()=>revision++}),/持续变化/);
 assert.deepEqual(f.clicks,[]);
});
test('unknown, hidden, moved or out-of-bounds controls never authorize an input',async()=>{
 for(const modify of [()=>null,p=>({...p,x:NaN}),p=>({...p,y:p.height}),
  (p,i)=>i>=4?null:p,(p,i)=>i===4?{...p,x:p.x+9}:p,(p,i)=>i===3?{...p,width:800}:p]){
  const f=simulation({modify});
  await assert.rejects(f.run());
  assert.deepEqual(f.clicks,[]);
 }
});

test('missing portrait and missing attempts give distinct diagnostics without clicking',async()=>{
 for(const [reason,message] of [['no-portrait',/头像/],['no-count',/次数数字/],['frame',/内页位置/],['covered',/遮挡/]]){
  const f=simulation({modify:()=>({view:'unknown',reason})});
  await assert.rejects(f.run(),message);
  assert.deepEqual(f.clicks,[]);
 }
});

test('battle time starts before the retreat button loads, and Flash dispatch is not repeated',async()=>{
 let frames=0;
 const f=simulation({left:1,modify:p=>p.view!=='fight'?p:++frames<=14?
  {view:'unknown',reason:'no-retreat'}:{...p,direct:'click'}});
 const events=[],notifications=[];
 await assert.rejects(f.run({notify:s=>notifications.push(s),pressControl:async view=>{events.push(view);return 'sent';}}),/撤退提示/);
 assert.ok(notifications.some(s=>s.includes('未识别到撤退按钮')));
 assert.deepEqual(events,['fight']);
 assert.equal(f.clicks.length,1);
});
test('a fallback map uses only BattleView to confirm each retreat, even with a visual layer',async()=>{
 const sent=[];
 const f=simulation({modify:({view})=>{
  assert.notEqual(view,'confirm','no fallback hit testing while the dedicated prompt is live');
  return {view,flash:'click'};
 }});
 const answer=await f.run({click:assert.fail,pressControl:async view=>{
  sent.push(view);f.advance();return 'sent';
 },beastConfirm:async press=>{
  assert.equal(sent[sent.length-1],'fight');
  if(!press)return 'native:confirm:';
  sent.push('native');f.advance();return 'sent';
 }});
 assert.match(answer,/剩余攻击次数为 0/);
 assert.deepEqual(sent,['map2','fight','native','reward','map1','fight','native','reward']);
});
test('a fallback map closes only the active native reward after each retreat, then verifies quota',async()=>{
 const sent=[],messages=[];
 const f=simulation({modify:({view})=>{
  assert.notEqual(view,'reward','the native panel does not need hit testing on the map');
  return {view,flash:'click'};
 }});
 const answer=await f.run({click:assert.fail,notify:m=>messages.push(m),
  pressControl:async view=>{sent.push(view);f.advance();return 'sent';},
  beastReward:async press=>{
   if(sent[sent.length-1]==='native-reward')return 'missing';
   assert.equal(sent[sent.length-1],'confirm');
   if(!press)return 'native:reward:';
   sent.push('native-reward');f.advance();return 'sent';
  }});
 assert.match(answer,/剩余攻击次数为 0/);
 assert.deepEqual(sent,['map2','fight','confirm','native-reward','map1','fight','confirm','native-reward']);
 assert.equal(messages.filter(m=>m.includes('等待通灵兽奖励')).length,2);
 assert.equal(messages.filter(m=>m.includes('核对剩余攻击次数')).length,2);
});
test('a lost or obstructed native reward and uncertain closure never switch targets or repeat an attack',async()=>{
 for(const fault of ['lost','lost-blocked','reward-dialog','reward-ambiguous','reward-disabled','unknown-reply','stale-quota']){
  let probes=0,closes=0;
  const sent=[];
  const f=simulation({modify:({view})=>({view,flash:'click'})});
  await assert.rejects(f.run({click:assert.fail,
   pressControl:async view=>{sent.push(view);f.advance();return 'sent';},
   beastReward:async press=>{
    if(press){closes++;return fault==='unknown-reply'?'unknown':'sent';}
    if(fault==='lost')return ++probes===1?'native:reward:':'unknown';
    if(fault==='lost-blocked')return ++probes===1?'reward-dialog':'unknown';
    return fault.startsWith('reward-')?fault:'native:reward:';
   }}),/奖励|剩余攻击次数/);
  assert.deepEqual(sent,['map2','fight','confirm']);
  assert.equal(closes,['unknown-reply','stale-quota'].includes(fault)?1:0);
 }
});
test('a reduced counter alone cannot authorize the next fight if the native panel or quota is uncertain',async()=>{
 for(const after of ['native:reward:','portrait-dialog','unknown','control-error','no-timer:map2','hud:map2:','native:map2:','map0']){
  const f=simulation({modify:({view})=>({view,flash:'click'})});
  const sent=[];
  await assert.rejects(f.run({click:assert.fail,pressControl:async view=>{
   sent.push(view);f.advance();return 'sent';
  },beastReward:async press=>{
   if(!press)return sent.includes('reward')?after:'native:reward:';
   sent.push('reward');f.advance();return 'sent';
  }}),/奖励弹窗/);
  assert.deepEqual(sent,['map2','fight','confirm','reward']);
 }
});
test('slow beast settlement waits for the dialog and the updated quota without replaying any input',async()=>{
 for(const delay of ['panel','quota','unknown','frame']){
  let time=0,closedAt;
  const sent=[],messages=[];
  const waiting=()=>closedAt!==undefined&&time-closedAt<15000;
  const f=simulation({modify:({view})=>({view:delay==='frame'&&waiting()?'map2':view,flash:'click'})});
  const result=await f.run({now:()=>time,sleep:async ms=>{time+=ms;},notify:m=>messages.push(m),
   click:assert.fail,pressControl:async view=>{
    if(view==='map1')assert.ok(time-closedAt>=15000,'the second attack must wait for the reduced count');
    sent.push(view);f.advance();return 'sent';
   },beastReward:async press=>{
    if(press){
     if(closedAt===undefined)closedAt=time;
     sent.push('reward');f.advance();return 'sent';
    }
    if(sent.at(-1)!=='reward')return 'native:reward:';
    if(waiting())return {panel:'native:reward:',quota:'hud:map2:',unknown:'unknown',frame:'hud:map1:'}[delay];
    return sent.includes('map1')?'map0':'hud:map1:';
   }});
  assert.match(result,/剩余攻击次数为 0/);
  assert.deepEqual(sent,['map2','fight','confirm','reward','map1','fight','confirm','reward']);
  assert.equal(messages.filter(m=>m.includes('继续核对')).length,1);
 }
});
test('a late final map is accepted without closing a legacy reward twice',async()=>{
 let time=0,closedAt;
 const sent=[];
 const f=simulation({left:1,modify:({view})=>({
  view:view==='map0'&&time-closedAt<27000?'map1':view,flash:'click'
 })});
 const result=await f.run({now:()=>time,sleep:async ms=>{time+=ms;},click:assert.fail,
  pressControl:async view=>{
   if(view==='reward')closedAt=time;
   sent.push(view);f.advance();return 'sent';
  }});
 assert.match(result,/剩余攻击次数为 0/);
 assert.deepEqual(sent,['map1','fight','confirm','reward']);
});
test('beast settlement times out with a specific reason and respects stop and scene changes during the extra wait',async()=>{
 for(const [fault,reason] of [['panel',/弹窗仍未关闭/],['quota',/剩余攻击次数仍为 2/],
  ['unknown',/未能确认奖励弹窗/],['stop',/已手动停止/],['scene',/地图已变化/],
  ['role',/已变化/],['battle',/其他战斗/]]){
  let time=0,closedAt;
  const sent=[];
  const late=()=>closedAt!==undefined&&time-closedAt>=13000;
  const f=simulation({modify:({view})=>({view,flash:'click'}),mutate(s){
   if(!late())return s;
   if(fault==='scene')return {...s,scene:7};
   if(fault==='role')return {...s,contextId:10};
   if(fault==='battle')return {...s,battling:true,fighting:true};
   return s;
  }});
  await assert.rejects(f.run({now:()=>time,sleep:async ms=>{time+=ms;},click:assert.fail,
   check(){if(fault==='stop'&&late())throw Error('已手动停止');},
   pressControl:async view=>{sent.push(view);f.advance();return 'sent';},
   beastReward:async press=>{
    if(press){closedAt=time;sent.push('reward');f.advance();return 'sent';}
    if(closedAt===undefined||fault==='panel')return 'native:reward:';
    return fault==='quota'?'native:map2:':'unknown';
   }}),reason);
  const elapsed=time-closedAt;
  if(['stop','scene','role','battle'].includes(fault))assert.ok(elapsed>=13000&&elapsed<14000);
  else assert.ok(elapsed>=60000&&elapsed<62000);
  assert.deepEqual(sent,['map2','fight','confirm','reward']);
 }
});
test('only the same visible Flash reward receives spaced retries before the next fight and village return',async()=>{
 for(const native of [true,false]){
  let time=0,closedAt,retriedAt,tries=0;
  const calls=[];
  const f=simulation({modify:p=>({view:p.view==='map1'&&time-closedAt<40000?'map2':p.view,flash:'click'})});
  const result=await f.run({now:()=>time,sleep:async ms=>{time+=ms;},click:assert.fail,
   pressControl:async view=>{
    if(view==='map1')assert.ok(time-closedAt>=40000);
    calls.push(view);
    if(view==='reward')retriedAt=time;
    else f.advance();
    return 'sent';
   },
   beastReward:native?async press=>{
    if(press){calls.push('reward');retriedAt=time;return 'sent';}
    if(tries>0&&tries%2===0&&calls.at(-1)==='retry-reward:3')return tries===2?'hud:map1:':'map0';
    return 'native:reward:';
   }:null,
   beastCall:async action=>{
    calls.push(action);
    if(action==='retry-reward:3'){
     assert.ok(time-retriedAt>=2000);
     retriedAt=time;
     if(++tries%2===0){closedAt=time;f.advance();}
    }else if(action==='return-state:3')return 'village';
    else assert.equal(action,'leave:3');
    return 'sent';
   }});
  assert.match(result,/已返回木叶村/);
  assert.deepEqual(calls,[2,1].flatMap(i=>['map'+i,'fight','confirm','reward','retry-reward:3','retry-reward:3'])
   .concat('leave:3','return-state:3'));
 }
});
test('an uncertain retry, an intervening dialog or a coordinate-only result disarms further reward clicks',async()=>{
 for(const issue of ['unknown','covered','coordinates','stopped']){
  let time=0,first,attempts=0;
  const f=simulation({left:1,freeze:'reward',modify:p=>issue==='coordinates'?p:{view:p.view,flash:'click'}});
  const run=f.run({now:()=>time,sleep:async ms=>{time+=ms;},
   check(){if(issue==='stopped'&&time-first>=1900)throw Error('已停止');},
   pressControl:async view=>{assert.notEqual(view,'reward');f.advance();return 'sent';},
   beastReward:issue==='coordinates'?null:async press=>{
    if(press){assert.equal(first,undefined);first=time;return 'sent';}
    return issue==='covered'&&time-first<1000?'reward-dialog':'native:reward:';
   },
   beastCall:async action=>{assert.equal(action,'retry-reward:3');attempts++;return 'unknown';}});
  await assert.rejects(run,/超时|已停止/);
  assert.equal(attempts,issue==='unknown'?1:0);
  if(issue==='coordinates')assert.equal(f.clicks.length,4);
 }
});
test('legacy reward blockers identify the reward, never a second retreat, and are never clicked',async()=>{
 for(const reason of ['covered','reward-covered','reward-child','reward-dialog','reward-disabled']){
  const sent=[];
  const f=simulation({left:1,modify:({view})=>view==='reward'?{view:'unknown',reason}:{view,flash:'click'}});
  await assert.rejects(f.run({click:assert.fail,beastReward:async press=>{
   assert.equal(press,false);return 'unknown';
  },pressControl:async view=>{sent.push(view);f.advance();return 'sent';}}),/奖励/);
  assert.deepEqual(sent,['map1','fight','confirm']);
 }
});
test('losing a dedicated prompt, a real dialog or an unknown result cannot redirect a confirm click',async()=>{
 for(const fault of ['lost','lost-blocked','confirm-dialog','confirm-covered','confirm-child','confirm-disabled','confirm-detached','confirm-unknown','ambiguous']){
  let probes=0,presses=0;
  const sent=[];
  const f=simulation({left:1,modify:({view})=>{
   assert.notEqual(view,'confirm');
   return {view,flash:'click'};
  }});
  await assert.rejects(f.run({click:assert.fail,pressControl:async view=>{
   sent.push(view);f.advance();return 'sent';
  },beastConfirm:async press=>{
   if(press){presses++;return 'unknown';}
   if(fault==='lost')return ++probes===1?'native:confirm:':'unknown';
   if(fault==='lost-blocked')return ++probes===1?'confirm-dialog':'unknown';
   if(fault==='ambiguous')return 'native:confirm:';
   return fault;
  }}),/确认/);
  assert.deepEqual(sent,['map1','fight']);
  assert.equal(presses,fault==='ambiguous'?1:0);
 }
});
test('older bridges may use a unique prompt, and the beast probe is never run for fox',async()=>{
 for(const kind of ['beast','fox']){
  const f=simulation({kind,left:1,modify:({view})=>({view,flash:'click'})});
  const sent=[];
  await f.run({click:assert.fail,beastReward:async press=>{
   assert.equal(kind,'beast');assert.equal(press,false);return 'missing';
  },beastConfirm:async press=>{
   assert.equal(kind,'beast');assert.equal(press,false);return 'unknown';
  },pressControl:async view=>{sent.push(view);f.advance();return 'sent';}});
  assert.deepEqual(sent,kind==='beast'?['map1','fight','confirm','reward']:['fight','confirm']);
 }
});
test('a blocked beast confirmation stops after a single retreat, without replaying it',async()=>{
 for(const [reason,expected] of [['confirm-covered',/撤退确认按钮被遮挡/],['confirm-dialog',/撤退确认框上有其他弹窗/]]){
  const f=simulation({left:1,modify:p=>p.view==='confirm'?{view:'unknown',reason}:{view:p.view,flash:'click'}});
  const events=[],notifications=[];
  await assert.rejects(f.run({click:assert.fail,notify:m=>notifications.push(m),
   pressControl:async view=>{events.push(view);f.advance();return 'sent';}}),expected);
  assert.deepEqual(events,['map1','fight']);
  assert.ok(notifications.includes('已点击撤退，等待确认框'));
 }
});
test('both activities survive two missed retreat samples and never double-click',async()=>{
 for(const kind of ['fox','beast']){
  let samples=0;
  const f=simulation({kind,left:1,modify(p){
   if(p.view==='fight'&&[2,3].includes(++samples))return {view:'unknown',reason:'no-retreat'};
   return p;
  }});
  await f.run();
  assert.equal(f.clicks.length,kind==='fox'?2:4);
  assert.equal(f.clicks.filter(([x])=>x===855).length,1);
  assert.ok(f.clicks.find(([x])=>x===855)[2]>=3000);
 }
});
test('third consecutive loss stops, and a scene change during a retry stops immediately',async()=>{
 for(const change of [undefined,500]){
  let samples=0;
  const f=simulation({kind:'fox',change,modify(p){
   return ++samples===1?p:{view:'unknown',reason:'no-retreat'};
  }});
  await assert.rejects(f.run(),change?/地图已变化/:/撤退按钮.*重试 2 次/);
  assert.equal(samples,change?2:4);
  assert.deepEqual(f.clicks,[]);
 }
});
test('two misses immediately before a click recheck the original control without repeating input',async()=>{
 const samples=[];
 const f=simulation({left:1,modify(p,i){
  if(p.view==='map1')samples.push(i);
  return [4,5].includes(i)?null:{...p,x:p.x+7};
 }});
 await f.run();
 assert.deepEqual(samples,[1,2,3,4,5,6]);
 assert.deepEqual(f.clicks[0].slice(0,2),[320,55]);
 assert.equal(f.clicks.length,4);
});

test('a dialog appearing before the portrait click stops entry; an unresponsive portrait is never clicked twice',async()=>{
 const blocked=simulation({left:1,modify:(point,i)=>i>=3?{view:'unknown',reason:'portrait-dialog'}:point});
 await assert.rejects(blocked.run(),/游戏弹窗/);
 assert.deepEqual(blocked.clicks,[]);
 const stalled=simulation({left:1,freeze:'map1'});
 await assert.rejects(stalled.run(),/开战/);
 assert.equal(stalled.clicks.length,1);
});

test('fox dialog blocks retreat during final checks, with no second attempt or reward click',async()=>{
 let held=false;
 const f=simulation({kind:'fox',modify:(point,i)=>{
  if(i>=16)held=true;
  return held?{view:'unknown',reason:'retreat-dialog'}:point;
 }});
 await assert.rejects(f.run(),/九尾撤退按钮上有游戏弹窗/);
 assert.deepEqual(f.clicks,[]);
});
test('state changes during the final control sample cancel the click',async()=>{
 for(const delta of [{scene:4},{contextId:8},{type:9},{fighting:false},{battling:false}]){
  let frames=0;
  const f=simulation({kind:'fox',modify(p){frames++;return p;},
   mutate(s){return frames===17?{...s,...delta}:s;}});
  await assert.rejects(f.run(),/变化/);
  assert.equal(frames,17);
  assert.deepEqual(f.clicks,[]);
 }
});

test('通灵领奖后旧头像不可用，独立核对次数和可点击头像后再打第二场',async()=>{
 for(const stale of [false,true]){
  const sent=[];
  const f=simulation({modify:({view})=>({view:stale&&view==='map1'?'map2':view,flash:'click'})});
  const run=f.run({click:assert.fail,pressControl:async view=>{
   sent.push(view);f.advance();return 'sent';
  },beastReward:async press=>{
   if(press){sent.push('reward');f.advance();return 'sent';}
   if(sent.at(-1)!=='reward')return 'native:reward:';
   return sent.includes('map1')?'map0':'hud:map1:';
  }});
  if(stale)await assert.rejects(run,/剩余攻击次数/);
  else assert.match(await run,/剩余攻击次数为 0/);
  assert.deepEqual(sent,['map2','fight','confirm','reward',...(stale?[]:['map1','fight','confirm','reward'])]);
 }
});
