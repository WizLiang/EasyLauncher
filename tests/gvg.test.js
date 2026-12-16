'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {Gvg,windowAt}=require('../app/src/main/gvg');
const {Activities,validate}=require('../app/src/main/timed-activities');
const start=Date.parse('2026-12-13T11:00:00Z');

function fixture(mode='both',history,minute=0) {
  const events=[],logs=[],toasts=[];
  let now=start+minute*60000,delay=0;
  const clock={now:()=>now,setTimeout(fn,ms){delay=ms;},clearTimeout(){}};
  const c={hasAuthenticatedPlayer:()=>true,readyContexts:new Set([7]),api:{}};
  c.log=m=>logs.push(m);
  const g=new Gvg(c,mode,clock,history,m=>toasts.push(m.message));
  async function step(...replies) {
    now+=delay;
    const expected=events.length+replies.length;
    const movie={easyWarScreen:action=>c.screen?.(action),easyGvg(action,id,kind){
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
  return {events,c,g,step,logs,toasts};
}
test('Beijing 19–23 only, legacy reminder settings never enable auto-entry',()=>{
  assert.equal(windowAt(start-1).active,false);
  assert.equal(windowAt(start).active,true);
  assert.equal(windowAt(start+14400000).active,false);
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

const {WarSupport}=require('../app/src/main/war-support');
function supportFixture(minutes=85){
  const actions=[];
  const support=new WarSupport({inspire:true,interrupt:true,reserve:()=>true,
    click:async(state,valid,guard)=>{
      if(!await guard())return false;
      actions.push(state);
      return true;
    }});
  const entry={kind:'war',round:'2',at:start+75*60000};
  let now=start+minutes*60000;
  async function step(state,inside=false,after=state){
    let reads=0;
    now+=3000;
    return support.step({read:async action=>action==='page'?(actions.push('page'),'opening'):reads++?after:state,
      valid:()=>true,now,entry,inside,finished:!!entry.message});
  }
  return {entry,actions,step,support};
}
test('ordinary matchup waits through preparation and confirms only an unchanged default once',async()=>{
  const {step,actions,entry}=supportFixture();
  await step('field',true);
  assert.deepEqual(actions,[]);
  entry.full=true;
  await step('qualified');
  await step('blocked',true);
  await step('blessing',true);
  await step('field',true);
  await step('blessing',true,'blocked');
  assert.deepEqual(actions,['qualified','field']);
  await step('blessing',true);
  await step('blessing',true);
  assert.deepEqual(actions,['qualified','field','blessing']);
  assert.equal(entry.sent,true);
});
test('full ordinary round can open support without retrying entry, cross never does',async()=>{
  const {step,entry,actions}=supportFixture();
  entry.full=true;
  entry.message='full';
  await step('outside');
  await step('outside');
  await step('qualified');
  await step('field',true);
  entry.kind='cross';
  await step('blessing',true);
  assert.deepEqual(actions,['page','qualified','field']);
});
test('interruption requires its own previous action for each confirmation',async()=>{
  const {step,actions}=supportFixture();
  await step('exit');
  await step('leave');
  await step('trust',true);
  assert.deepEqual(actions,[]);
  for(const s of ['trust','stop','spring','leave','home','exit'])await step(s);
  assert.deepEqual(actions,['trust','stop','spring','leave','home','exit']);
});
test('daily confirmation reservation persists across settings, restarts and role changes',t=>{
  const fs=require('fs'),path=require('path');
  const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'war-support-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'activities.json');
  function reserve(key){
    const a=new Activities(file,()=>false);
    const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
    a.bind(c,key);
    try{
      const payload=a.state(c);
      Object.assign(payload.value,{autoWar:true,warFull:'inspire'});
      a.state(c,payload);
      const ok=a.bindings.get(c).gvg.support.reserve({round:'2'});
      a.state(c,a.state(c));
      return ok;
    }finally{a.release(c);}
  }
  assert.equal(reserve('one'),true);
  assert.equal(reserve('one'),false);
  assert.equal(reserve('two'),true);
});
test('war adapter matches its source and unknown screens cannot click',()=>{
  const source=require('fs').readFileSync(require.resolve('../scripts/war/EasyWar.hx'));
  const adapter=require('../app/src/main/war-adapter.json');
  assert.equal(adapter.source,require('crypto').createHash('sha256').update(source).digest('hex'));
  assert.ok(Buffer.from(adapter.abc,'base64').includes('easyWarScreen'));
  const {target}=require('../app/src/main/war-screen');
  for(const state of ['home','trust','spring','exit','qualified','field','blessing'])
    assert.equal(target(state,Buffer.alloc(1440*810*4)),undefined);
});
test('explicit full can retry beyond the timeout limit, then stops on entry',async()=>{
 const {step,g,events}=fixture('war');
 g.fullAction='retry';
 for(let i=0;i<5;i++){
  await step('pending');
  await step('ready:2:10','full');
 }
 await step('pending');
 await step('ready:2:10','sent');
 await step('inside:war');
 await step('pending');
 await step('ready:2:10');
 const requests=events.filter(e=>e.action==='enter');
 assert.equal(requests.length,6);
 assert.ok(requests.slice(1).every((e,i)=>e.now-requests[i].now>=20000));
 assert.match(g.message,/已进入/);
});
test('inspire only after capacity rejection, never when admitted or on brawl',async()=>{
 const {step,g}=fixture('war');
 let inside=0;
 g.support={inspire:true,step:async data=>{if(data.inside)inside++;}};
 await step('pending');
 await step('ready:2:10','sent');
 await step('inside:war');
 await step('inside:war');
 await step('pending');
 await step('ready:3:10','full');
 await step('inside:war');
 assert.equal(inside,0);
 const s=supportFixture();
 s.entry.full=true;
 await s.step('blocked');
 assert.deepEqual(s.actions,[]);
});
test('unknown full strategy is rejected and existing settings default to stopping',()=>{
 const old={battlefield:false,arena:false,autoWar:true};
 assert.equal(validate(old).warFull,'stop');
 assert.equal(validate(old).interruptWar,false);
 assert.throws(()=>validate({...old,warFull:'invalid'}),/人满/);
});
test('a full round waits through preparation before opening support',async()=>{
 const early=supportFixture(84);
 early.entry.full=true;
 await early.step('outside');
 assert.deepEqual(early.actions,[]);
 const late=supportFixture(91);
 late.entry.full=true;
 late.entry.at=start+90*60000;
 await late.step('outside');
 assert.deepEqual(late.actions,['page']);
 const expired=supportFixture(120);
 expired.entry.full=true;
 await expired.step('outside');
 assert.deepEqual(expired.actions,[]);
});
test('three Beijing slots have absolute opening and closing times',()=>{
 const {supportWindow}=require('../app/src/main/war-support');
 assert.equal(supportWindow(start+29*60000),null);
 for(const minute of [30,75,120]){
  const at=start+minute*60000;
  assert.deepEqual(supportWindow(at+9*60000),{start:at,opens:at+10*60000,end:at+45*60000});
 }
 assert.equal(supportWindow(start+165*60000),null);
});
test('full to cheer uses ordinary entry only once and keeps querying after GVG opens',async()=>{
 const {step,g,c,events}=fixture('war',new Map(),86);
 const {actions,support}=supportFixture();
 g.support=support;
 let state='village';
 c.screen=action=>action==='page'?'opening':state;
 await step('pending');
 await step('ready:2:10','full');
 await step('pending');
 await step('ready:2:00');
 state='qualified';
 await step('pending');
 await step('ready:2:00');
 state='field';
 await step('inside:war');
 state='blessing';
 await step('inside:war');
 await step('inside:war');
 assert.deepEqual(actions,['qualified','field','blessing']);
 assert.equal(events.filter(e=>e.action==='enter').length,1);
});
test('trust interruption uses fresh eligibility and returns to village before dispatch',async()=>{
 const {step,g,c,events}=fixture('war',new Map(),80);
 const {actions,support}=supportFixture();
 g.support=support;
 for(const state of ['trust','spring','leave','home','exit','busy']){
  c.screen=()=>state;
  await step('pending');
  await step('ready:2:10');
 }
 assert.deepEqual(actions,['trust','spring','leave','home','exit']);
 c.screen=()=> 'village';
 await step('pending');
 await step('ready:2:10','sent');
 assert.equal(events.filter(e=>e.action==='enter').length,1);
});
