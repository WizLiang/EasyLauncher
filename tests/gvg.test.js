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
    const movie={easyGvg(action,id,kind){
      events.push({action,id,kind,now});
      const result=replies.shift();
      return typeof result==='function'?result(action,kind,id):result;
    }};
    c.api.sendCommand=async(_,params)=>({result:{value:await vm.runInNewContext(params.expression,
      {document:{querySelectorAll:()=>[movie]}})}});
    await g.tick();
    assert.equal(events.length,expected);
    assert.equal(replies.length,0);
  }
  return {events,c,g,step,logs,toasts};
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
// The scheduler accepts an explicit inside:cross, but the current Flash
// bridge only confirms that the qualifier is visible (covered below).
test('an explicit cross-server confirmation deduplicates only its own round after retries',async()=>{
  const {step,events}=fixture();
  await step('pending');
  await step('ready:1:cross','sent');
  assert.equal(events[2].kind,'cross');
  assert.equal(events[2].id,events[0].id);
  for(let i=0;i<10;i++)await step('pending');
  await step('pending');
  await step('ready:1:cross','sent');
  await step('inside:cross');
  await step('pending');
  await step('ready:1:cross');
  await step('pending');
  await step('ready:2:war','sent');
  assert.deepEqual(events.filter(e=>e.action==='enter').map(e=>e.kind),['cross','cross','war']);
});
test('a late battlefield opening after timeout completes only the matching round',async()=>{
  for(const kind of ['war','cross']){
    const {step,events,g}=fixture(kind);
    await step('pending');
    await step('ready:3:'+kind,'sent');
    for(let i=0;i<10;i++)await step('pending');
    await step('inside:'+kind);
    await step('pending');
    await step('ready:3:'+kind);
    assert.match(g.message,/第 3 轮已进入/);
    await step('pending');
    await step('ready:4:'+kind,'sent');
    assert.equal(events.filter(e=>e.action==='enter').length,2);
  }
});
test('a different battlefield never confirms the timed-out request or lets it re-enter this round',async()=>{
  const {step,g,events}=fixture('war');
  await step('pending');
  await step('ready:1:war','sent');
  for(let i=0;i<10;i++)await step('pending');
  await step('inside:cross');
  assert.ok(!g.history.get('war:1').message);
  await step('pending');
  await step('ready:1:war');
  assert.equal(events.filter(e=>e.action==='enter').length,1);
  await step('pending');
  await step('ready:2:war','sent');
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
    await step('ready:1:'+kind,kind==='war'?'full':'sent');
    if(kind==='cross'){
      await step('full');
      assert.equal(events[3].id,events[2].id);
    }
    await step('pending');
    await step('ready:1:'+kind);
    assert.equal(logs.length,1);
    assert.deepEqual(toasts,logs);
    assert.match(logs[0],/人满.*请手动鼓舞.*目前鼓舞未开发/);
    const rebound=fixture(kind,history);
    await rebound.step('pending');
    await rebound.step('ready:1:'+kind);
    await rebound.step('pending');
    await rebound.step('ready:2:'+kind,'sent');
    assert.equal(rebound.events.filter(e=>e.action==='enter').length,1);
  }
});
test('first entry plus three retries, no false full report, no more entries this round',async()=>{
  const {step,events,logs,toasts}=fixture();
  for(let n=0;n<4;n++){
    await step('pending');
    await step('ready:2:cross','sent');
    assert.equal(logs.length,0);
    for(let i=0;i<10;i++)await step('pending');
  }
  await step('pending');
  await step('ready:2:cross');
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
  await step('ready:1:war','sent');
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
    await step(mode==='war'?'ready:1:cross':'ready:1:war');
    await step('pending');
    await step('ready:invalid:cross');
    await step('pending');
    await step(()=>{g.stop();return 'ready:2:cross';});
    assert.ok(!events.some(e=>e.action==='enter'));
  }
});
// Run the AS3 eligibility and command dispatch functions with fake game
// classes. The mock clock only controls the time window in this VM.
function springWar({home=true,loaded=true,battle=false,flags={canEnter:true,status:2},cross=0,delayed=false,crossLoaded=true}={}){
 const as=require('fs').readFileSync(require.resolve('../scripts/gvg/EasyGvg.as'),'utf8');
 const fn=name=>as.match(new RegExp('function '+name+'\\([^]*?\\n        }'))[0]
  .replace(/:(Class|Object|String|Number|int|Boolean|Function|Error|void)\b(?!\()/g,'').replace(/ as Class\b/g,'');
 const actions=[],showing=new Set(),answers=[];
 const self={mobile:false,isBattling:battle,state:{getFlagByName:()=>self.mobile}};
 const app={selfInfo:self,globelInfo:{sceneId:1},getPluginInfo(id){
  assert.equal(id,'guild-war');
  return {domain:{getDefinition(name){
   assert.equal(name,'com.tencent.morefun.naruto.plugin.gvg.view.MixGvgEnterView');
   return class {show(){actions.push('mix');}};
  }}};
 }};
 const facade={getPluginManager:()=>({retrieveModel(id){assert.equal(id,'server-war');return {canEnter:cross};}})};
 class Query {
  addEventListener(name,fn){this[name]=fn;}
  removeEventListener(){}
  finish(){this.ok({type:'ok'});}
 }
 const game={
  'base.ApplicationData':{singleton:app},
  'def.BoxDef':{GVG_VIEW:'regular',MIX_GVG_VIEW:'mixed'},
  'def.PluginDef':{GVG:'guild-war'},
  'def.ModelDef':{CROSS_GVG:'server-war'},
  'com.tencent.morefun.naruto.plugin.ui.box.BoxManager':{isShowingByName:name=>showing.has(name)},
  'serverProto.guild.ProtoGvGBattleStatus':{GVG_STATUS_BATTLE_PREPARE:1,GVG_STATUS_BATTLE_START:2},
  'com.tencent.morefun.framework.apf.core.facade.Facade':{getInstance:()=>facade},
  'crossgvg.command.QueryCrossGvgInfoCommand':class extends Query {
   call(){actions.push('check-cross');if(delayed)answers.push(this);else this.finish();}
  },
  'crossgvg.command.OpenCrossgvgBattleFieldCommand':class {call(){actions.push('cross');}},
  'world.SceneConfig':{getSceneInfo:()=>({name:home?'家园':'战场'})},
  'com.tencent.morefun.framework.base.CommandEvent':{FINISH:'ok',FAILD:'fail'},
  'gvg.command.OpenGvgPanelCommand':class {call(){actions.push('enter');}}
 };
 if(!crossLoaded)delete game['crossgvg.command.QueryCrossGvgInfoCommand'];
 if(loaded)game['gvg.command.RequestGvgInfoCommand']=class extends Query {
  call(){actions.push('query');this.gvgInfo={round:1,...flags};this.finish();}
 };
 const context={
  lookup(name){if(!game[name])throw Error('missing');return game[name];},
  Date:class extends Date {
   constructor(ms=start){super(ms);}
   get time(){return this.getTime();}
   get hoursUTC(){return this.getUTCHours();}
  },
  int:Math.trunc,enterAfter:0,entryFull:false,entryId:null,
  observe(_cmd,id){context.entryId=id;},loadPage(){actions.push('open');return 'loading';}
 };
 const run=vm.runInNewContext(['view','ordinary','ask','request','run'].map(fn).join('\n')+'\nrun',context);
 return {actions,self,app,showing,answers,call:(action,mode='war',id='test')=>run(action,id,mode)};
}
test('Flash qualifier reply stops the scheduler from re-entering after the panel closes',async()=>{
 const flags={canEnter:true,status:1,signedUpCrossGvg:1,canEnterMixGvg:false};
 const game=springWar({flags,cross:1});
 game.self.mobile=true;
 const {step,g,events}=fixture();
 await step(game.call);
 await step(game.call,game.call);
 assert.deepEqual(events.map(e=>e.action),['query','poll','enter']);
 game.showing.add('CrossgvgQualifiersView');
 await step(game.call);
 assert.match(g.message,/资格赛面板已打开/);
 assert.doesNotMatch(g.message,/已进入/);
 game.showing.clear();
 await step(game.call);
 await step(game.call);
 assert.equal(game.actions.filter(a=>a==='cross').length,1);
 assert.equal(events.filter(e=>e.action==='enter').length,1);
 assert.match(g.message,/请确认参战状态/);
});
test('GVG can only read eligibility when the spring blocks transport, without navigating or entering',()=>{
 const t=springWar();
 assert.equal(t.call('query'),'pending');
 assert.equal(t.call('poll'),'ready:1:war');
 assert.equal(t.call('enter'),'busy');
 assert.deepEqual(t.actions,['query']);
 t.self.mobile=true;
 assert.equal(t.call('query'),'pending');
 assert.equal(t.call('poll'),'ready:1:war');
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
  for(const name of ['easyGvg','RequestGvgInfoCommand','OpenGvgPanelCommand','MixGvgEnterView',
    'MixGvgMainView','QueryCrossGvgInfoCommand','OpenCrossgvgBattleFieldCommand','CrossgvgQualifiersView'])
    assert.ok(abc.includes(name));
  assert.ok(!abc.includes('RequestMixGvgEnterCommand'));
  const scene=Buffer.from(require('../app/src/main/priority-adapter.json').abc,'base64');
  for(const name of ['MixGvgEnterView','MixGvgMainView','GVGMainView','CrossgvgQualifiersView'])assert.ok(scene.includes(name));
});

test('the game selects one route before settings, without falling back when it is off or ineligible',()=>{
 for(const mode of ['war','cross','both']){
  for(const mix of [false,true])for(const cross of [0,1]){
   const flags={canEnter:true,status:1,signedUpCrossGvg:1,canEnterMixGvg:mix};
   const t=springWar({flags,cross});
   t.self.mobile=true;
   const route=mix?(mode==='cross'?'wait-mix':'mix'):(mode!=='war'&&cross?'cross':'wait-cross');
   t.call('query',mode);
   assert.equal(t.call('poll',mode),'ready:1:'+route);
   for(const other of ['war','cross','mix'])if(other!==route)assert.equal(t.call('enter',other),'blocked');
   assert.equal(t.actions.includes('check-cross'),!mix&&mode!=='war');
   if(!route.startsWith('wait-'))assert.equal(t.call('enter',route),'sent');
  }
 }
});
test('mix belongs to ordinary war and opens the official matching view exactly once',()=>{
 const flags={canEnterMixGvg:true,canEnter:true,status:1};
 for(const mode of ['war','both','cross']){
  const t=springWar({flags});
  t.self.mobile=true;
  assert.equal(t.call('query',mode),'pending');
  assert.equal(t.call('poll',mode),mode==='cross'?'ready:1:wait-mix':'ready:1:mix');
  assert.equal(t.call('enter','cross'),'blocked');
  assert.equal(t.call('enter','war'),'blocked');
  assert.equal(t.call('enter','mix'),mode==='cross'?'blocked':'sent');
  if(mode!=='cross')assert.equal(t.call('enter','mix'),'expired');
  assert.deepEqual(t.actions,mode==='cross'?['query']:['query','mix']);
 }
});
test('only a current cross-server query can authorize the cross-server entrance',()=>{
 const flags={signedUpCrossGvg:1,canEnterMixGvg:false};
 const unloaded=springWar({flags,crossLoaded:false});
 unloaded.call('query','cross');
 assert.equal(unloaded.call('poll','cross'),'busy');
 assert.deepEqual(unloaded.actions,['query']);
 unloaded.self.mobile=true;
 assert.equal(unloaded.call('poll','cross'),'loading');
 assert.deepEqual(unloaded.actions,['query','open']);
 for(const cross of [0,1]){
  const t=springWar({flags,cross,delayed:true});
  t.self.mobile=true;
  t.call('query','cross','old');
  t.call('query','cross');
  t.answers[0].finish();
  assert.equal(t.call('poll','cross'),'pending');
  t.answers[1].finish();
  assert.equal(t.call('poll','cross'),cross?'ready:1:cross':'ready:1:wait-cross');
  assert.equal(t.call('enter','mix'),'blocked');
  assert.equal(t.call('enter','cross'),cross?'sent':'blocked');
  assert.equal(t.actions.includes('cross'),!!cross);
 }
 const t=springWar({flags,cross:1,delayed:true});
 t.call('query','both');
 t.answers[0].ecode=7;
 t.answers[0].finish();
 assert.equal(t.call('poll','both'),'unknown');
 const changed=springWar({flags,cross:1,delayed:true});
 changed.call('query','cross');
 changed.app.selfInfo={...changed.self};
 changed.answers[0].finish();
 assert.equal(changed.call('poll','cross'),'expired');
 for(const update of [{round:2},{signedUpCrossGvg:0},{canEnterMixGvg:true}]){
  const data={...flags},stale=springWar({flags:data,cross:1,delayed:true});
  stale.call('query','cross');
  Object.assign(data,update);
  stale.answers[0].finish();
  assert.equal(stale.call('poll','cross'),'unknown');
  assert.deepEqual(stale.actions,['query','check-cross','query']);
 }
});
test('existing battlefields and matchmaking block entry, including transport from the spring',()=>{
 for(const [name,state] of Object.entries({MixGvgEnterView:'matching',MixGvgMainView:'inside:mix',
  mixed:'inside:mix',GVGMainView:'inside:war',regular:'inside:war',CrossgvgQualifiersView:'qualifying'})){
  const t=springWar();
  t.showing.add(name);
  assert.equal(t.call('query'),state);
  assert.deepEqual(t.actions,[]);
 }
 for(const status of [0,1,2,3,null]){
  const t=springWar({flags:{canEnter:true,status}});
  t.call('query');
  assert.equal(t.call('poll'),[1,2].includes(status)?'ready:1:war':'ready:1:none');
 }
});
test('a visible match holds the daily boundary and the next eligibility poll cannot rematch',async()=>{
 const {ActivityPriority}=require('../app/src/main/activity-priority');
 const {DailyQueue}=require('../app/src/main/daily-queue');
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 for(const view of ['matching','inside:mix','qualifying','inside:war']){
  const history=new Map(),{g,c,step}=fixture('both',history);
  const waits=[],tasks=[],log=[];
  const q=c.dailyQueue=new DailyQueue({wanted:{start(){log.push('started');},state(){return {};}}},
   {now:()=>start,setTimeout:fn=>tasks.push(fn),clearTimeout(){}});
  q.save([{type:'wanted',enabled:true}]);
  let scene='busy';
  const priority=g.priority=new ActivityPriority(c,{read:async()=>scene},()=>true,
   ()=>new Promise(resolve=>waits.push(resolve)));
  q.start();
  await step(view);
  assert.equal(priority.owner.key,view==='qualifying'?'autoCross':'autoWar');
  await tasks.shift()();
  assert.equal(q.paused,true);
  waits.shift()();
  await tick();
  assert.deepEqual(log,[]);
  scene='village';
  waits.shift()();
  await tick();
  assert.equal(priority.owner,null);
  const again=fixture('both',history);
  await again.step('pending');
  await again.step('ready:3:'+(view==='qualifying'?'cross':'mix'));
  assert.ok(!again.events.some(e=>e.action==='enter'));
  await again.step('pending');
  await again.step('ready:4:war','sent');
 }
});
test('a manually opened match after an earlier poll belongs to the next confirmed round',async()=>{
 for(const [view,kind,route] of [['matching','war','mix'],['inside:mix','war','mix'],['qualifying','cross','cross'],
  ['inside:war','war','war'],['inside:cross','cross','cross']]){
  const {step,g,events}=fixture();
  await step('pending');
  await step('ready:1:none');
  await step(view);
  assert.ok(g.history.has(kind+':visible'));
  assert.ok(!g.history.has(kind+':1'));
  await step('pending');
  await step('ready:2:'+route);
  assert.ok(g.history.get(kind+':2').message);
  assert.ok(!g.history.has(kind+':visible'));
  await step('pending');
  await step('ready:2:war');
  assert.ok(!events.some(e=>e.action==='enter'));
  await step('pending');
  await step('ready:3:war','sent');
 }
});
test('a manually observed qualifier prevents retrying a previous unanswered cross entry',async()=>{
 const {step,events}=fixture();
 await step('pending');
 await step('ready:1:cross','sent');
 for(let i=0;i<10;i++)await step('pending');
 await step('qualifying');
 await step('pending');
 await step('ready:1:cross');
 assert.equal(events.filter(e=>e.action==='enter').length,1);
});
test('a later unbound view cannot erase a manual stop or pin the following round',async()=>{
 const {step,g,events}=fixture();
 await step('pending');
 await step('ready:1:none');
 g.skipRound('war:1');
 await step('matching');
 await step('pending');
 await step('ready:1:mix');
 assert.match(g.message,/已手动停止/);
 assert.ok(g.history.get('war:1').stopped);
 assert.ok(!g.history.has('war:visible'));
 await step('pending');
 await step('ready:2:mix','sent');
 assert.equal(events.filter(e=>e.action==='enter').length,1);
});
test('a view opened by an active admission retains its known slot across a round change',async()=>{
 const {step,g}=fixture();
 g.priority={owner:{label:'忍战',key:'autoWar',slot:'war:1'},finish(){},claim:()=>true};
 await step('matching');
 assert.ok(g.history.get('war:1').message);
 assert.ok(!g.history.has('war:visible'));
 g.priority.owner=null;
 await step('pending');
 await step('ready:2:mix','sent');
});
test('a registered but ineligible cross round never falls back to another battlefield',async()=>{
 const {g,step,events}=fixture();
 await step('pending');
 await step('ready:1:wait-cross');
 await step('pending');
 await step('ready:1:war');
 await step('pending');
 await step('ready:1:cross','qualifying');
 assert.match(g.message,/资格赛面板/);
 assert.doesNotMatch(g.message,/已进入/);
 assert.deepEqual(events.filter(e=>e.action==='enter').map(e=>e.kind),['cross']);
});
test('a shared war slot holds matchmaking without reporting a win or re-entering',async()=>{
 const {step,g,events}=fixture('war'),outcomes=[];
 g.priority={order:['autoWar'],claim:(label,valid,key,slot)=>{
  assert.deepEqual([label,valid(),key,slot],['忍战',true,'autoWar','war:2']);
  return true;
 },finish:(_,outcome)=>outcomes.push(outcome)};
 await step('pending');
 await step('ready:2:mix','sent');
 await step('pending');
 await step('matching');
 assert.match(g.message,/混战已开始匹配/);
 assert.deepEqual(outcomes,['entered']);
 await step('matching');
 assert.match(g.message,/匹配中/);
 await step('inside:mix');
 assert.match(g.message,/混战战场已打开/);
 await step('pending');
 await step('ready:2:war');
 assert.deepEqual(events.filter(e=>e.action==='enter').map(e=>e.kind),['mix']);
 assert.ok(events.filter(e=>e.action==='result').every(e=>e.kind==='mix'));
});
test('a lost mix receipt never triggers another matching attempt or tries another field',async()=>{
 const history=new Map(),{step,g,events}=fixture('war',history);
 let now=start;
 g.clock.now=()=>now;
 await step('pending');
 await step('ready:1:mix',()=>{throw Error('dropped');});
 const rebound=fixture('war',history);
 rebound.g.priority={pass:{key:'autoWar'},finish(){}};
 await rebound.step('pending');
 await rebound.step('ready:1:mix');
 assert.equal(rebound.g.priority.pass.uncertain,true);
 assert.match(rebound.g.message,/待核对/);
 now+=11000;
 await step('inside:war');
 assert.ok(g.attempt);
 now+=50000;
 await step('pending');
 assert.match(g.message,/待核对/);
 await step('pending');
 await step('ready:1:mix');
 assert.equal(events.filter(e=>e.action==='enter').length,1);
 await step('pending');
 await step('ready:2:mix','sent');
});
test('only the confirmed route can run, independent of list order and manual stop on the war slot',async()=>{
 const c=fixture('cross');
 await c.step('pending');
 await c.step('ready:1:mix');
 for(const first of ['autoWar','autoCross']){
  const {step,g,events}=fixture();
  g.priority={order:[first,first==='autoWar'?'autoCross':'autoWar'],claim:()=>true,finish(){}};
  await step('pending');
  await step('ready:4:mix','sent');
  assert.equal(events.at(-1).kind,'mix');
  await step('matching');
  await step('pending');
  await step('ready:4:cross');
  assert.equal(events.filter(e=>e.action==='enter').length,1);
 }
 const {step,g}=fixture('war');
 await step('pending');
 await step('ready:1:mix',()=>{g.skipRound('war:1');return 'matching';});
 await step('pending');
 await step('ready:1:mix');
 assert.match(g.message,/手动停止/);
});

test('boss activity blocks GVG and invalidates pending eligibility',async()=>{
  const {step,g,events}=fixture();
  let busy=true;
  g.bossBusy=()=>busy;
  await step();
  assert.match(g.message,/暂停忍战/);
  busy=false;
  await step('pending');
  await step(()=>{busy=true;return 'ready:2:cross';});
  busy=false;
  await step('pending');
  await step('ready:2:cross','sent');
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
  await f.step(()=>{now=start;return 'ready:1:cross';});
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
 await step('ready:1:war',()=>{g.skipRound('war:1');return 'sent';});
 await step('pending');
 await step('ready:1:war');
 assert.match(g.message,/已手动停止/);
 await step('pending');
 await step('ready:2:war','sent');
 assert.equal(events.filter(x=>x.action==='enter').length,2);
});
test('manual stop covers the whole round, a different field can only open next round',async()=>{
 for(const [first,second] of [['war','cross'],['cross','war']]){
  const {g,step,events}=fixture();
  const order=first==='war'?['autoWar','autoCross']:['autoCross','autoWar'];
  let firstClaim=true;
  g.priority={order,finish(){},claim(label,valid,k,slot){
   assert.equal(valid(),true);
   if(!firstClaim)return true;
   firstClaim=false;
   assert.equal(slot,first+':1');
   g.skipRound(slot);
   return false;
  }};
  await step('pending');
  await step('ready:1:'+first);
  await step('pending');
  await step('ready:1:'+second);
  assert.match(g.message,/手动停止/);
  await step('pending');
  await step('ready:2:'+second,'sent');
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
  await step('ready:1:cross');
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
  const pending=step('ready:1:cross',()=>new Promise(resolve=>{reply=resolve;}));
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
  await step('ready:1:cross');
  assert.equal(events.filter(e=>e.action==='enter').length,1);
  assert.deepEqual(actions,[]);
  g.stop();
 }
});
