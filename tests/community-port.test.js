'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {capture,damaged}=require('../app/src/main/beast-controls');
const {choose,Treasure}=require('../app/src/main/treasure');
const {installCrewRefresh}=require('../app/src/preload/flash-quality');
const {isCrew,patchCrew}=require('../app/src/main/crew-refresh');
const {tag}=require('../app/src/main/visibility-swf');
const {schedule}=require('../app/src/main/beast-schedule');
const {enterBoss}=require('../app/src/main/boss-entry');

test('only damaged living beasts meet a selected retreat condition',()=>{
 for(const bad of ['0/450000','450000/450000','-1/450000','x','450001/450000'])
  assert.equal(damaged(bad,'damage'),false);
 assert.ok(damaged('449999/450000','damage'));
 assert.ok(!damaged('447000/450000','below447'));
 assert.ok(damaged('446999/450000','below447'));
 assert.ok(damaged('446999999/450000000','below447'));
 assert.throws(()=>schedule({beastFormation:9}));
 assert.throws(()=>schedule({beastRetreat:'unknown'}));
});

test('formation must be confirmed before a single entry',async()=>{
 const actions=[];
 const result=await enterBoss({kind:'beast',formation:3,notify(){},now:()=>0,sleep:async()=>{},
  call:async a=>{actions.push(a);return ['open','sent','ready','open','sent','inside:5'][actions.length-1];}});
 assert.equal(result.scene,5);
 assert.deepEqual(actions,['state','formation:3','selected:3','state','enter','state']);
});

test('native retreat reports a disabled or detached confirmation without replaying the request',async()=>{
 for(const blockedAt of ['inspect','dispatch']){
  let t=0,frame='map1';
  const messages=[],sent=[];
  await assert.rejects(capture({scene:7,now:()=>t,sleep:async ms=>{t+=ms;},check(){},notify:m=>messages.push(m),
   read:async()=>({scene:7,contextId:1,type:1,battling:frame!=='map1',fighting:frame!=='map1'}),
   call:async action=>{
    if(action==='inspect:7'){
     if(frame==='confirm'&&blockedAt==='inspect')return 'confirm-disabled';
     return 'native:'+frame+':'+(frame==='fight'?'100/200':'');
    }
    sent.push(action);
    if(action==='activate:7:map1')frame='fight';
    if(action==='activate:7:fight')frame='confirm';
    if(action==='activate:7:confirm')return 'confirm-detached';
    return 'sent';
   }}),blockedAt==='dispatch'?/不在当前战斗面板/:/未确认/);
  assert.equal(messages.filter(m=>m.includes('按钮当前不可用')).length,blockedAt==='inspect'?1:0);
  assert.deepEqual(sent,['activate:7:map1','auto:7','activate:7:fight',...(blockedAt==='dispatch'?['activate:7:confirm']:[])]);
 }
});

test('a reward left open before starting cannot authorize a new beast attack or a close',async()=>{
 for(const observed of ['native:reward:','reward-ambiguous','reward-dialog','reward-disabled']){
  const calls=[];
  await assert.rejects(capture({scene:7,call:async action=>{calls.push(action);return observed;}}),/上一次通灵兽奖励/);
  assert.deepEqual(calls,['inspect:7']);
 }
});
test('native controls confirm HP, retreat, reward and reduced quota before next attempt',async()=>{
 for(const stale of [false,true]){
  let t=0,n=2,frame='map2',hp=4500;
  const actions=[];
  const opts={scene:7,now:()=>t,sleep:async ms=>{t+=ms;},check(){},notify(){},
   read:async()=>({scene:7,contextId:1,type:1,battling:['fight','confirm'].includes(frame),fighting:['fight','confirm'].includes(frame)}),
   call:async action=>{
    if(action==='inspect:7')return frame==='map0'?'map0':'native:'+frame+':'+(frame==='fight'?hp+'/4500':'');
    actions.push(action);
    if(action==='auto:7'){hp=4400;return 'sent';}
    assert.equal(action,'activate:7:'+frame);
    if(frame==='reward'){if(!stale)n--;frame='map'+n;}
    else if(frame==='fight'){assert.equal(hp,4400);frame='confirm';}
    else if(frame==='confirm')frame='reward';
    else {hp=4500;frame='fight';}
    return 'sent';
   }};
  if(stale)await assert.rejects(capture(opts),/次数未确认/);
  else assert.match(await capture(opts),/剩余攻击次数为 0/);
  assert.equal(actions.length,stale?5:10);
 }
});
test('a late native beast reward has time to settle even near the fight deadline',async()=>{
 let t=0,phase='map1',closedAt;
 const commands=[];
 const result=await capture({scene:7,check(){},notify(){},now:()=>t,sleep:async ms=>{t+=ms;},
  read:async()=>({scene:7,contextId:1,battling:phase==='fight'||phase==='confirm',fighting:phase==='fight'||phase==='confirm',type:1}),
  call:async action=>{
   if(action==='inspect:7'){
    if(phase==='fight')return t<88000?'native:fight:20/20':'native:fight:18/20';
    if(phase==='settling')return t-closedAt<15000?'native:map1:':'map0';
    return 'native:'+phase+':';
   }
   commands.push(action);
   if(action==='auto:7')return 'sent';
   assert.equal(action,'activate:7:'+phase);
   if(phase==='reward')closedAt=t;
   phase={map1:'fight',fight:'confirm',confirm:'reward',reward:'settling'}[phase];
   return 'sent';
  }});
 assert.match(result,/剩余攻击次数为 0/);
 assert.ok(closedAt<90000&&t>90000);
 assert.deepEqual(commands,['activate:7:map1','auto:7','activate:7:fight','activate:7:confirm','activate:7:reward']);
});
test('treasure quota exhaustion schedules the next daily task',()=>{
 const {DailyQueue}=require('../app/src/main/daily-queue');
 const q=new DailyQueue({treasure:{state:()=>({summary:'奖励次数已用完'})}});
 q.active=true;q.current={type:'treasure',options:{}};
 let continued=false;
 q.schedule=fn=>fn();
 q.next=()=>{continued=true;};
 q.observe(q.epoch);
 assert.equal(q.results.treasure,'success');
 assert.equal(continued,true);
});
test('only leave a map entered by this run, with zero attacks confirmed',async()=>{
 for(const enteredHere of [true,false]){
  const calls=[];
  await capture({scene:5,enteredHere,check(){},call:async a=>{calls.push(a);return 'map0';}});
  assert.deepEqual(calls,enteredHere?['inspect:5','leave:5']:['inspect:5']);
 }
});
test('treasure validates all four quotas and never buys stamina',()=>{
 const rows=[4501,4502,4503,4504].map(id=>({id,cost:10,cooldown:0,remaining:1}));
 rows[0].cooldown=10;rows[1].remaining=0;
 assert.equal(choose(rows,10).target,4503);
 assert.match(choose(rows,9).blockedReason,/体力不足/);
 assert.throws(()=>choose(rows.slice(1),100));
 assert.throws(()=>choose(rows.map(r=>({...r,id:4501})),100));
 for(const r of rows)r.remaining=0;
 assert.equal(choose(rows,0).today,0);
});
test('treasure stops if a different stage loses a quota',async()=>{
 const rows=[4501,4502,4503,4504].map(id=>({id,cost:10,cooldown:0,remaining:1}));
 const api={sendCommand:async()=>({result:{value:{status:'ok',rows,strength:50,command:'ok'}}})};
 const runner=new Treasure(api,()=>[1],()=>{});
 runner.options=runner.prepareOptions({});runner.phase='list';
 await runner.call('state');await runner.call('enter');
 rows[1].remaining=0;
 assert.equal((await runner.call('state')).status,'error');
 rows[0].remaining=0;
 assert.equal((await runner.call('state')).target,4503);
});
test('crew accepts equivalent zone aliases but rejects duplicate or conflicting parameters',()=>{
 for(const [query,ok] of [['sServerID=44&zone_id=44',true],['zone_id=44',true],['sServerID=44&zone_id=45',false],['zone_id=44&zone_id=44',false],['sServerID=44&sServerID=44',false],['',false]]){
  const events=[];
  const page={location:{href:'https://game.huoying.qq.com/main.html?'+query,reload(){events.push('reload');}},
   setTimeout:fn=>fn(),addEventListener(){},reLoginGame(){events.push('fallback');}};
  installCrewRefresh(page);page.elCrewAgain();
  assert.deepEqual(events,[ok?'reload':'fallback'],query);
 }
});
test('transfer callback reloads only once on an unchanged game page',()=>{
 for(const change of [false,true]){
  let calls=0;
  const timers=[];
  const page={location:{href:'https://game.huoying.qq.com/main.html?sServerID=44',reload(){calls++;}},
   setTimeout:fn=>timers.push(fn),addEventListener(){},reLoginGame:assert.fail};
  installCrewRefresh(page);page.elCrewAgain();page.elCrewAgain();
  if(change)page.location.href+='&zone_id=45';
  assert.equal(timers.length,1);timers[0]();
  assert.equal(calls,change?0:1);
  assert.equal(page.reLoginGame,assert.fail);
 }
});
test('crew optional resource skips unknown formats and ambiguous callbacks',()=>{
 assert.ok(isCrew('https://res.huoying.qq.com/NarutoBeta11.43Build301/flash/crew/CrewPlugin.swf'));
 assert.ok(!isCrew('https://example.org/NarutoBeta11/flash/crew/CrewPlugin.swf'));
 const words=['reLoginGame','TransferRoleExecuter','respondTransferRole','refreshHtml','relogin','ExternalInterface','call','com.tencent.morefun.naruto.plugin.crew.exec'];
 function fixture(copies){
  const payload=Buffer.concat([Buffer.from([0,0,0,0,0,16,0,46,0,1,1,1,words.length+1]),
   ...words.map(w=>Buffer.concat([Buffer.from([w.length]),Buffer.from(w)])),
   ...Array(copies).fill(Buffer.from([44,1,79,2,1]))]);
  const raw=Buffer.concat([Buffer.alloc(5),tag(82,payload),Buffer.alloc(2)]);
  const header=Buffer.alloc(8);header.write('FWS');header[3]=11;header.writeUInt32LE(raw.length+8,4);
  return Buffer.concat([header,raw]);
 }
 assert.equal(patchCrew(fixture(2)),null);
 assert.equal(patchCrew(Buffer.alloc(10)),null);
 const original=fixture(1),patched=patchCrew(original);
 assert.ok(patched.includes('elCrewAgain'));
 assert.equal(patched.length,original.length);
 assert.ok(original.includes('reLoginGame'));
 assert.equal(patchCrew(patched),null);
});
