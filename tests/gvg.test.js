'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {Gvg,windowAt}=require('../app/src/main/gvg');
const {Activities,validate}=require('../app/src/main/timed-activities');
const start=Date.parse('2026-12-12T19:30:00+08:00');

function fixture(mode='both',history) {
  const events=[],logs=[],toasts=[];
  let now=start,delay=0;
  const clock={now:()=>now,setTimeout(fn,ms){delay=ms;},clearTimeout(){}};
  const c={hasAuthenticatedPlayer:()=>true,readyContexts:new Set([7]),api:{}};
  c.log=m=>logs.push(m);
  const g=new Gvg(c,mode,clock,history,m=>toasts.push(m.message));
  async function step(...replies) {
    now+=delay;
    const expected=events.length+replies.length;
    const movie={easyWarScreen(action){
      events.push({action,now});
      const result=replies.shift();
      return typeof result==='function'?result():result;
    },easyGvg(action,id,kind){
      events.push({action,id,kind,now});
      const result=replies.shift();
      return typeof result==='function'?result():result;
    }};
    c.api.sendCommand=async(_,params)=>({result:{value:await vm.runInNewContext(params.expression,
      {document:{querySelectorAll:()=>[movie]}})}});
    await g.tick();
    assert.equal(events.length,expected);
    assert.equal(replies.length,0);
  }
  return {events,c,g,step,logs,toasts,advance:ms=>{now+=ms;}};
}
test('Beijing 19:30–23:00 only, legacy reminder settings never enable auto-entry',()=>{
  assert.equal(windowAt(start-1).active,false);
  assert.equal(windowAt(start).active,true);
  assert.equal(windowAt(start+12600000).active,false);
  const a=new Activities('',()=>false),c={fairyActivity:{stop(){}},updateFairyActivity(){}};
  const old=validate({...a.read('a'),war:'19:30'});
  assert.equal(old.autoWar,false);
  assert.throws(()=>validate({...old,autoCross:'true'}),/忍战/);
  a.bind(c,'a');
  const b=a.bindings.get(c);
  a.apply(c,b,{...old,autoCross:true});
  const first=b.gvg;
  a.bind(c,'b');
  assert.equal(first.stopped,true);
  assert.equal(a.bindings.get(c).gvg,undefined);
  a.release(c);
});
test('prefer eligible cross, retry unconfirmed entry and only deduplicate confirmed rounds',async()=>{
  const {step,events}=fixture();
  await step('pending');
  await step('ready:1:11','sent');
  assert.equal(events[2].kind,'cross');
  assert.equal(events[2].id,events[0].id);
  for(let i=0;i<10;i++)await step('pending');
  await step('pending');
  await step('ready:1:11','sent');
  await step('inside:cross');
  await step('pending');
  await step('ready:1:11');
  await step('pending');
  await step('ready:2:10','sent');
  assert.deepEqual(events.filter(e=>e.action==='enter').map(e=>e.kind),['cross','cross','war']);
});
test('a late battlefield opening after timeout completes only the matching round',async()=>{
  for(const kind of ['war','cross']){
    const {step,events,g}=fixture(kind);
    await step('pending');
    await step('ready:3:11','sent');
    for(let i=0;i<10;i++)await step('pending');
    await step('inside:'+kind);
    await step('pending');
    await step('ready:3:11');
    assert.match(g.message,/第 3 轮已进入/);
    await step('pending');
    await step('ready:4:11','sent');
    assert.equal(events.filter(e=>e.action==='enter').length,2);
  }
});
test('a different battlefield does not confirm the timed-out request',async()=>{
  const {step}=fixture('war');
  await step('pending');
  await step('ready:1:10','sent');
  for(let i=0;i<10;i++)await step('pending');
  await step('inside:cross');
  await step('pending');
  await step('ready:1:10','sent');
});
test('capacity wording matches battle tips but not inventory or generic failures',()=>{
  const source=require('fs').readFileSync(require.resolve('../scripts/gvg/EasyGvg.as'),'utf8');
  const pattern=source.match(/return \/(.+)\/\.test\(text\)/)[1];
  assert.ok(Buffer.from(require('../app/src/main/gvg-bridge.json'),'base64').includes(pattern));
  const full=new RegExp(pattern);
  for(const tip of ['战场已满','战场人数已达上限','当前战场参战人数已满！','人数已满，请鼓舞','参战人数已经达到上限','本组织出战人数已经满了','满员']){
    assert.ok(full.test(tip),tip);
  }
  for(const tip of ['网络错误','战场没有开放','战场奖励已满','队伍人数已满','背包已满','战场人数未满']){
    assert.ok(!full.test(tip),tip);
  }
});
test('full tip stops the round, logs and notifies once, even after rebinding',async()=>{
  for(const kind of ['war','cross']){
    const history=new Map();
    const {step,events,logs,toasts}=fixture(kind,history);
    await step('pending');
    await step('ready:1:11',kind==='war'?'full':'sent');
    if(kind==='cross'){
      await step('full');
      assert.equal(events[3].id,events[2].id);
    }
    await step('pending');
    await step('ready:1:11');
    assert.equal(logs.length,1);
    assert.deepEqual(toasts,logs);
    assert.match(logs[0],/人满.*请手动鼓舞/);
    const rebound=fixture(kind,history);
    await rebound.step('pending');
    await rebound.step('ready:1:11');
    await rebound.step('pending');
    await rebound.step('ready:2:11','sent');
    assert.equal(rebound.events.filter(e=>e.action==='enter').length,1);
  }
});
test('first entry plus three retries, no false full report, no more entries this round',async()=>{
  const {step,events,logs,toasts}=fixture();
  for(let n=0;n<4;n++){
    await step('pending');
    await step('ready:2:11','sent');
    assert.equal(logs.length,0);
    for(let i=0;i<10;i++)await step('pending');
  }
  await step('pending');
  await step('ready:2:11');
  const calls=events.filter(e=>e.action==='enter');
  assert.equal(calls.length,4);
  for(let i=1;i<calls.length;i++)assert.ok(calls[i].now-calls[i-1].now>=20000);
  assert.deepEqual(logs,toasts);
  assert.equal(logs.length,1);
  assert.match(logs[0],/重试 3 次.*未确认进场/);
  assert.doesNotMatch(logs[0],/人满/);
});
test('ignore late capacity hints after role release',async()=>{
  const {step,g,logs,toasts}=fixture();
  await step('pending');
  await step('ready:1:10','sent');
  await step(()=>{g.stop();return 'full';});
  assert.deepEqual(logs,[]);
  assert.deepEqual(toasts,[]);
});
test('no entry for wrong mode, ambiguous contexts, stale polls, or unknown states',async()=>{
  for(const mode of ['war','cross']){
    const {step,events,c,g}=fixture(mode);
    c.readyContexts.add(9);
    await step();
    c.readyContexts.delete(9);
    await step('busy');
    await step('pending');
    await step(mode==='war'?'ready:1:01':'ready:1:10');
    await step('pending');
    await step('ready:invalid:11');
    await step('pending');
    await step(()=>{g.stop();return 'ready:2:11';});
    assert.ok(!events.some(e=>e.action==='enter'));
  }
});
// Run the AS3 eligibility and command dispatch functions with fake game
// classes. The mock clock only controls the time window in this VM.
function springWar({home=true,loaded=true,battle=false}={}){
 const as=require('fs').readFileSync(require.resolve('../scripts/gvg/EasyGvg.as'),'utf8');
 const fn=name=>as.match(new RegExp('function '+name+'\\([^]*?\\n        }'))[0]
  .replace(/:(Class|Object|String|Number|int|Boolean|Function|Error|void)\b/g,'');
 const actions=[];
 const self={mobile:false,isBattling:battle,state:{getFlagByName:()=>self.mobile}};
 const app={selfInfo:self,globelInfo:{sceneId:1}};
 const game={
  'base.ApplicationData':{singleton:app},
  'world.SceneConfig':{getSceneInfo:()=>({name:home?'家园':'战场'})},
  'com.tencent.morefun.framework.base.CommandEvent':{FINISH:'ok',FAILD:'fail'},
  'gvg.command.OpenGvgPanelCommand':class {call(){actions.push('enter');}}
 };
 if(loaded)game['gvg.command.RequestGvgInfoCommand']=class {
  addEventListener(name,fn){this[name]=fn;}
  removeEventListener(){}
  call(){actions.push('query');this.gvgInfo={round:1,canEnter:true};this.ok({type:'ok'});}
 };
 const run=vm.runInNewContext(fn('request')+'\n'+fn('run')+'\nrun',{
  lookup(name){if(!game[name])throw Error('missing');return game[name];},
  Date:class extends Date {
   constructor(ms=start){super(ms);}
   get time(){return this.getTime();}
   get hoursUTC(){return this.getUTCHours();}
  },
  int:Math.trunc,enterAfter:0,entryFull:false,view:()=>'',observe(){},loadPage(){actions.push('open');return 'loading';}
 });
 return {actions,self,call:action=>run(action,'test','war')};
}
test('GVG can only read eligibility when the spring blocks transport, without navigating or entering',()=>{
 const t=springWar();
 assert.equal(t.call('query'),'pending');
 assert.equal(t.call('poll'),'ready:1:10');
 assert.equal(t.call('enter'),'busy');
 assert.deepEqual(t.actions,['query']);
 t.self.mobile=true;
 assert.equal(t.call('query'),'pending');
 assert.equal(t.call('poll'),'ready:1:10');
 assert.equal(t.call('enter'),'sent');
 assert.deepEqual(t.actions,['query','query','enter']);
 for(const options of [{home:false},{battle:true},{loaded:false}]){
  const blocked=springWar(options);
  assert.equal(blocked.call('query'),'busy');
  assert.deepEqual(blocked.actions,[]);
 }
});
test('bridge compiled for AVM2 contains the narrow callback and game commands',()=>{
  const abc=Buffer.from(require('../app/src/main/gvg-bridge.json'),'base64');
  assert.equal(abc.readUInt16LE(2),46);
  for(const name of ['easyGvg','RequestGvgInfoCommand','OpenGvgPanelCommand','RequestMixGvgEnterCommand'])
    assert.ok(abc.includes(name));
});

test('boss activity blocks GVG and invalidates pending eligibility',async()=>{
  const {step,g,events}=fixture();
  let busy=true;
  g.bossBusy=()=>busy;
  await step();
  assert.match(g.message,/暂停忍战/);
  busy=false;
  await step('pending');
  await step(()=>{busy=true;return 'ready:2:11';});
  busy=false;
  await step('pending');
  await step('ready:2:11','sent');
  assert.deepEqual(events.map(e=>e.action),['query','poll','query','poll','enter']);
});

test('saving GVG and capture together preserves reservations and separates callbacks',t=>{
  const dir=require('fs').mkdtempSync(require('path').join(require('os').tmpdir(),'gvg-'));
  t.after(()=>require('fs').rmSync(dir,{recursive:true,force:true}));
  const file=require('path').join(dir,'activities.json');
  const a=new Activities(file,()=>false);
  const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
  const notices=[];
  a.bind(c,'one',()=>assert.fail('unexpected capture'),value=>notices.push(value));
  t.after(()=>a.release(c));
  const state=a.state(c);
  Object.assign(state.value,{beastCapture:true,beastMode:'manual',captureDays:[4],captureTime:'20:05',autoCross:true});
  a.state(c,state);
  const binding=a.bindings.get(c);
  a.reserveCapture(binding,false);
  const saved=new Activities(file,()=>false).read('one');
  assert.equal(saved.autoCross,true);
  assert.equal(saved.autoWar,false);
  assert.deepEqual(saved.captureDays,[4]);
  assert.equal(saved.captureTime,'20:05');
  const gvg=binding.gvg;
  gvg.finish({kind:'cross',round:2},'full');
  assert.match(notices[0].message,/跨服忍战.*手动鼓舞/);
  a.release(c);
  assert.equal(notices[1],null);
  assert.equal(gvg.stopped,true);
});

test('cross query arriving at 19:30 cannot dispatch before refreshing both modes',async()=>{
  const f=fixture('both');
  let now=start-1;
  f.g.clock.now=()=>now;
  await f.step(()=>{now=start;return 'ready:1:01';});
  await f.step('pending');
  assert.deepEqual(f.events.map(e=>[e.action,e.kind]),[['query','cross'],['query','both']]);
});

test('ordinary war waits until 19:30 and combined mode refreshes a pending cross query',async()=>{
  const normal=fixture('war'),combined=fixture('both');
  let now=start-1;
  normal.g.clock.now=combined.g.clock.now=()=>now;
  await normal.step();
  await combined.step('pending');
  now=start;
  await normal.step('pending');
  await combined.step('pending');
  assert.equal(normal.events[0].kind,'war');
  assert.deepEqual(combined.events.map(e=>[e.action,e.kind]),[['query','cross'],['query','both']]);
});

test('ordinary war only on Beijing Wednesdays and Saturdays, cross mode stays independent',()=>{
  const sunday=Date.parse('2026-12-13T19:00:00+08:00');
  for(let i=0;i<7;i++){
    const t=sunday+i*86400000,war=i===3||i===6;
    assert.equal(windowAt(t-1).active,false);
    assert.equal(windowAt(t).active,false);
    assert.equal(windowAt(t+1799999).active,false);
    assert.equal(windowAt(t+1800000).active,war);
    assert.equal(windowAt(t+14399999).active,war);
    assert.equal(windowAt(t+14400000).active,false);
    assert.equal(windowAt(t,'both').mode,'cross');
    assert.equal(windowAt(t+1799999,'both').mode,'cross');
    assert.equal(windowAt(t+1800000,'both').mode,war?'both':'cross');
    assert.equal(windowAt(t,'cross').active,true);
  }
});

test('stopping an admission ignores late replies while the next round remains eligible',async()=>{
 const {g,step,events}=fixture('war');
 await step('pending');
 await step('ready:1:10',()=>{g.skipRound('war:1');return 'sent';});
 await step('pending');
 await step('ready:1:10');
 assert.match(g.message,/已手动停止/);
 await step('pending');
 await step('ready:2:10','sent');
 assert.equal(events.filter(x=>x.action==='enter').length,2);
});
test('manual skip of a higher priority war leaves the other eligible event available',async()=>{
 for(const [first,second] of [['war','cross'],['cross','war']]){
  const {g,step,events}=fixture();
  const order=first==='war'?['autoWar','autoCross']:['autoCross','autoWar'];
  let firstClaim=true;
  g.priority={order,claim(label,valid,k,slot){
   assert.equal(valid(),true);
   if(!firstClaim)return true;
   firstClaim=false;
   assert.equal(slot,first+':1');
   g.skipRound(slot);
   return false;
  }};
  await step('pending');
  await step('ready:1:11');
  await step('pending');
  await step('ready:1:11','sent');
  assert.deepEqual(events.filter(e=>e.action==='enter').map(e=>e.kind),[second]);
 }
});
test('stopping an in-flight admission never mistakes the pre-entry village for a safe return',async()=>{
 const {ActivityPriority}=require('../app/src/main/activity-priority');
 const {DailyQueue}=require('../app/src/main/daily-queue');
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 for(const queued of [false,true]){
  const {g,c,step,events}=fixture();
  const timers=[],waits=[],actions=[];
  const q=c.dailyQueue=new DailyQueue({wanted:{start(){actions.push('daily');},state(){return {};}}},
   {now:()=>start,setTimeout:fn=>timers.push(fn),clearTimeout(){}});
  q.save([{type:'wanted',enabled:true}]);
  const priority=g.priority=new ActivityPriority(c,{read:async()=>'village'},()=>true,
   ()=>new Promise(resolve=>waits.push(resolve)));
  const a=new Activities('',()=>false);
  a.bindings.set(c,{priority,gvg:g,key:'one'});
  if(!queued)q.start();
  await step('pending');
  await step('ready:1:11');
  if(queued)q.start();
  else{
   await timers.shift()();
   assert.equal(q.paused,true);
   waits.shift()();
  }
  await tick();
  assert.equal(priority.owner.ready,true);
  await step('pending');
  let reply;
  const pending=step('ready:1:11',()=>new Promise(resolve=>{reply=resolve;}));
  await tick();
  assert.equal(typeof reply,'function');
  const {timed,epoch}=q.controlState();
  await a.stop(c,{id:timed.id,epoch,queued,scope:'activity'},assert.fail);
  waits.shift()();
  await tick();
  while(timers.length)await timers.shift()();
  assert.equal(q.active,false);
  assert.equal(q.state().queued,false);
  assert.deepEqual(actions,[]);
  assert.ok(q.activity.some(x=>x.message.includes('进场请求已发送')));
  assert.ok(g.history.get('cross:1').unconfirmed);
  reply('sent');
  await pending;
  await step('pending');
  await step('ready:1:11');
  assert.equal(events.filter(e=>e.action==='enter').length,1);
  assert.deepEqual(actions,[]);
  g.stop();
 }
});

test('ordinary full retries keep the cooldown and leave ambiguous entry limits intact',async()=>{
  const {g,step,events}=fixture('war');
  g.fullAction='retry';
  for(let n=0;n<5;n++){
    await step('pending');
    await step('ready:1:10','full');
  }
  await step('pending');
  await step('ready:1:10','inside:war');
  await step('pending');
  await step('ready:1:10');
  const entries=events.filter(e=>e.action==='enter');
  assert.equal(entries.length,6);
  assert.ok(entries.slice(1).every((e,i)=>e.now-entries[i].now>=20000));
});

async function supportFixture(){
  const f=fixture('war');
  f.g.fullAction='inspire';
  await f.step('pending');
  await f.step('ready:1:10','sent');
  await f.step('full');
  const owner={ready:true,slot:'war:1'};
  f.g.priority={claim(){f.claimed=true;return true;},owner,live:()=>true,sleep:async()=>{},
    finish(label,outcome){f.outcome=outcome;}};
  f.g.reserveSupport=()=>{f.reserved=true;return true;};
  return f;
}

test('capacity releases the queue until combat, then sends the default blessing once',async()=>{
  const f=await supportFixture();
  await f.step('pending');
  await f.step('ready:1:10');
  assert.equal(f.claimed,undefined);
  f.advance(600000);
  await f.step('pending');
  let reservedAtClick;
  await f.step('ready:1:00','opening','clicked','wait','clicked','default',()=>{
    reservedAtClick=f.reserved;return 'clicked';
  });
  assert.equal(reservedAtClick,true);
  assert.equal(f.outcome,'entered');
  await f.step('pending');
  await f.step('ready:1:10');
  assert.deepEqual(f.events.slice(-8,-2).map(e=>e.action),['page','open','drum','drum','check','send']);
});
test('no cheer on admission, manual stop, blocked UI, edited input or failed reservation',async()=>{
  for(const reason of ['inside','stop','blocked','edited','duplicate','context']){
    const f=await supportFixture();
    f.advance(600000);
    if(reason==='inside')await f.step('inside:war');
    if(reason==='stop')f.g.skipRound('war:1');
    if(reason==='duplicate')f.g.reserveSupport=()=>false;
    if(reason==='context')f.c.readyContexts=new Set([8]);
    await f.step('pending');
    const replies={blocked:['blocked'],edited:['ready','clicked','clicked','blocked'],
      duplicate:['opening','clicked','clicked','default']};
    await f.step('ready:1:10',...replies[reason]||[]);
    assert.equal(f.events.some(e=>e.action==='send'),false);
    assert.equal(f.reserved,undefined);
  }
});
test('stopping after opening support prevents all further actions',async()=>{
  const f=await supportFixture();
  f.advance(600000);
  await f.step('pending');
  await f.step('ready:1:10',()=>{f.g.skipRound('war:1');return 'opening';});
  assert.equal(f.g.history.get('war:1').stopped,true);
  assert.equal(f.reserved,undefined);
});
test('each preparation window opens ten minutes after the scheduled start',()=>{
  const {supportWindow}=require('../app/src/main/war-support');
  for(let i=0;i<3;i++){
    const at=start+i*45*60000;
    assert.deepEqual(supportWindow(at+500000),{opens:at+600000,end:at+2700000});
  }
  assert.equal(supportWindow(start-1),null);
  assert.equal(supportWindow(start+3*2700000),null);
});
test('support is opt-in and its role/round reservation survives restart',t=>{
  const fs=require('fs'),path=require('path');
  const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'war-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'roles.json');
  const a=new Activities(file,()=>false),old=a.read('one');
  assert.equal(old.warFull,'stop');
  assert.throws(()=>validate({...old,warFull:'bad'}),/人满/);
  a.roles.one=a.roles.two=validate({...old,autoWar:true,warFull:'inspire'});
  const entry={day:windowAt(Date.now()).day,round:'1'};
  assert.equal(a.reserveSupport('one',entry),true);
  const b=new Activities(file,()=>false);
  assert.equal(b.read('one').warFull,'inspire');
  assert.equal(b.reserveSupport('one',entry),false);
  assert.equal(b.reserveSupport('two',entry),true);
  assert.equal(b.reserveSupport('one',{...entry,round:'2'}),true);
});
test('war Flash adapter matches its source and exposes the fixed callback',()=>{
  const source=require('fs').readFileSync(require.resolve('../scripts/war/EasyWar.hx'));
  const adapter=require('../app/src/main/war-adapter.json');
  assert.equal(require('crypto').createHash('sha256').update(source).digest('hex'),adapter.source);
  assert.ok(Buffer.from(adapter.abc,'base64').includes('easyWarScreen'));
});
