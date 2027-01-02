'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {execFileSync,spawnSync} = require('node:child_process');
const {EventEmitter} = require('node:events');
const vm = require('node:vm');
const {defaults,normalize} = require('../app/src/main/settings');
const {carnivalReminder} = require('../app/src/main/carnival-reminder');
const {PlayerVisibility} = require('../app/src/main/player-visibility');

test('carnival odds and their reminder are opt-in, with a threshold in hundredths of a percent',()=>{
  assert.equal(defaults.carnivalOdds,false);
  assert.equal(defaults.carnivalThreshold,'');
  for(const n of ['',2,2.01,2.55,3.2,3.99,4])assert.equal(normalize('carnivalThreshold',n),n);
  for(const n of [null,false,NaN,Infinity,'2',-1,1.99,4.01,3.201])assert.throws(()=>normalize('carnivalThreshold',n));
});

test('carnival adapter matches its source and has no click or draw action',()=>{
  const source=fs.readFileSync(require.resolve('../scripts/activity/EasyCarnivalOdds.hx'),'utf8').replace(/\r\n/g,'\n');
  const adapter=require('../app/src/main/carnivalodds-adapter.json');
  assert.equal(createHash('sha256').update(source).digest('hex'),adapter.source);
  const abc=Buffer.from(adapter.abc,'base64');
  assert.equal(abc.readUInt32LE(0),0x002e0010);
  assert.ok(abc.includes('EasyCarnivalOdds'));
  assert.ok(!abc.includes('dispatchEvent') && !abc.includes('MouseEvent') && !abc.includes('sendCommand'));
});

test('Haxe checks the wheel, cumulative probabilities, exact thresholds and unknown rewards',t=>{
  if(spawnSync('haxe',['--version']).error?.code==='ENOENT')return t.skip('requires Haxe');
  execFileSync('haxe',['-cp','scripts/activity','-main','CarnivalOddsTest','--interp']);
});

function pool(coupons,total,free,seconds,id=3){
  return [coupons,total,free,seconds,Array.from({length:11},(_,i)=>[i<coupons?1:id,1]).flat()];
}

test('the reminder checks exact odds, deduplicates until expiry and clears on unknown or hidden pages',()=>{
  let now=1000, minimum=3.28;
  const events=[];
  const alerts=carnivalReminder({threshold:()=>minimum,send:e=>events.push(e)},()=>now);
  const board=pool(1,61,2,60); // 3.2786... displays as 3.28 but falls below 3.28.
  alerts.update(board);
  assert.deepEqual(events,[]);
  minimum=3.27;
  alerts.update(board);
  alerts.update(pool(1,61,2,59));
  assert.deepEqual(events,[{percent:'3.28',free:2,seconds:60}]);
  alerts.update(pool(1,61,1,58));
  assert.equal(events[1],null);
  alerts.update(null);
  alerts.update(board);
  assert.deepEqual(events.slice(1),[null]);
  now+=60000;
  minimum=3.2;
  alerts.update(pool(2,125,0,10));
  assert.deepEqual(events[2],{percent:'3.20',free:0,seconds:10});
  alerts.update(pool(1,200,0,9));
  assert.equal(events[3],null);
  alerts.reset();
  alerts.update(board);
  assert.equal(events.length,5);
  alerts.reset();
  assert.equal(events[5],null);
});

test('changed awards within the previous countdown notify even with the same odds and free count',()=>{
  const events=[];
  let time=0;
  const alerts=carnivalReminder({threshold:()=>3,send:value=>events.push(value)},()=>time);
  alerts.bindRole('first');
  alerts.update(pool(2,119,1,140));
  time+=1000;
  alerts.update(pool(2,119,1,139,10190070));
  assert.deepEqual(events.map(item=>item.seconds),[140,139]);
  alerts.hide();
  alerts.bindRole('first');
  alerts.update(pool(2,119,1,138,10190070));
  assert.equal(events.length,3);
  assert.equal(events[2],null);
  alerts.update(pool(2,119,1,300,10190070));
  assert.equal(events[3].seconds,300);
  alerts.bindRole('second');
  alerts.update(pool(2,119,1,299,10190070));
  assert.equal(events[5].seconds,299);
  time+=300000;
  alerts.update(pool(2,119,1,299,10190070));
  assert.equal(events[6].seconds,299);
});

test('malformed, physically impossible or disabled reminder events are ignored',()=>{
  let minimum=2;
  const alerts=carnivalReminder({threshold:()=>minimum,send:()=>assert.fail('unexpected reminder')});
  for(const data of [null,'1,60,0,10',[],{},[1,60,0,5,'free'],pool(1.1,50,0,5),pool(0,30,0,10),
    pool(12,30,0,1),pool(1,17,0,1),pool(11,29,0,10),pool(1,50,-1,5),pool(1,50,1,86401),
    pool(1,50,1,0),pool(1,50,'0',5),pool(1,50,1,5,0),pool(1,50,1,5,1),pool(1,50,1,5,-1),
    pool(1,50,1,5,'3'),[1,50,1,5],[1,50,1,5,[1,1]]]){
    alerts.update(data);
  }
  minimum='';
  alerts.update(pool(1,50,1,10));
});

function toastFixture(){
  const callbacks={},visited=[],children=[];
  const tabs=[{id:7,guest:11,name:'测试一'},{id:8,guest:12,name:'测试二'}];
  const reminders={children,appendChild(el){children.push(el);}};
  const document={createElement(){return {dataset:{},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];},
    remove(){const i=children.indexOf(this);if(i!==-1)children.splice(i,1);}};}};
  let time=0;
  const timers=new Map();
  function advance(ms){
    time+=ms;
    for(const [fn,at] of timers)if(at<=time){timers.delete(fn);fn();}
  }
  const script=fs.readFileSync(require.resolve('../app/src/renderer/game'),'utf8');
  const block=script.slice(script.indexOf('    function clearActivityReminders('),script.indexOf("    window.easyIPC.on('activity-round-status'"));
  vm.runInNewContext(block+";callbacks.notice=showReminder;",{
    callbacks,window:{easyIPC:{on:(name,fn)=>{callbacks[name]=fn;}}},
    document,Date:{now:()=>time},
    setTimeout:(fn,ms)=>{timers.set(fn,time+ms);return fn;},clearTimeout:fn=>timers.delete(fn),
    tabs,guestIdFor:tab=>tab.guest,reminders,switchTab:id=>visited.push(id)
  });
  const show=(guest,seconds)=>callbacks['carnival-reminder']({},guest,seconds?{percent:'3.36',free:2,seconds}:null);
  return {callbacks,show,tabs,children,visited,document,advance,timers};
}

test('a reminder can only visit its original live tab and never dismisses other activities',()=>{
  const {callbacks,show,tabs,children,visited}=toastFixture();
  callbacks.notice(11,'未完成');
  show(11,60);
  show(12,5);
  show(55,5);
  assert.equal(children.length,3);
  assert.match(children[1].textContent,/测试一.*3\.36%.*免费 2 次.*查看奖池/);
  show(11,null);
  assert.equal(children.length,2);
  assert.match(children[0].textContent,/未完成/);
  assert.deepEqual(visited,[]);
  children[1].onclick();
  assert.deepEqual(visited,[8]);
  show(11,60);
  const stale=children.find(item=>item.dataset.carnival && item.dataset.guest==='11');
  tabs[0].guest=13;
  stale.onclick();
  assert.deepEqual(visited,[8]);
});

test('a short pool remains readable for 15 seconds but immediately loses its action at expiry',()=>{
  const {show,children,advance,visited,timers}=toastFixture();
  show(11,1);
  advance(1000);
  assert.match(children[0].textContent,/3\.36%.*上一轮已结束/);
  assert.doesNotMatch(children[0].textContent,/免费|查看奖池/);
  assert.equal(children[0].onclick,null);
  advance(13999);
  assert.equal(children.length,1);
  advance(1);
  assert.equal(children.length,0);
  assert.equal(timers.size,0);
  assert.deepEqual(visited,[]);
});

test('a focused notice survives replacements and timeouts until blur and is disabled on hide',()=>{
  const {show,children,document,advance,timers}=toastFixture();
  show(11,3);
  const button=document.activeElement=children[0];
  advance(1000);
  show(11,60);
  advance(15000);
  assert.equal(children[0],button);
  assert.match(button.textContent,/查看奖池/);
  show(11,null);
  assert.equal(button['aria-disabled'],'true');
  assert.equal(children[0],button);
  assert.equal(button.onclick,null);
  button.onblur();
  assert.equal(children.length,0);
  assert.equal(timers.size,0);
});

test('only the single ready official game frame can signal a tab, even without shop, replay or FPS',async t=>{
  function makeTab(id){
    const guest=new EventEmitter(),events=[],commands=[];
    guest.isDestroyed=()=>false;
    guest.getURL=()=>'https://minigame.qq.com/';
    guest.debugger=Object.assign(new EventEmitter(),{isAttached:()=>true,sendCommand:async(command,params)=>{
      if(command==='Runtime.addBinding')commands.push(params);
      return {};
    }});
    const controller=new PlayerVisibility(guest,()=>{},{waitForLogin:true,
      carnival:{threshold:()=>3,send:value=>events.push(value)}});
    t.after(()=>controller.stop());
    const emit=(method,params)=>guest.debugger.emit('message',{},'Runtime.'+method,params);
    const create=(n,origin)=>{
      emit('executionContextCreated',{context:{id:n,origin,auxData:{isDefault:true}}});
      controller.readyContexts.add(n);
    };
    create(id,'https://game.huoying.qq.com');
    const signal=n=>emit('bindingCalled',{executionContextId:n,name:'easyLauncherGameFeature',
      payload:JSON.stringify(['carnival',pool(2,119,2,140)])});
    return {controller,events,commands,create,signal,emit};
  }
  const a=makeTab(1),b=makeTab(2);
  await a.controller.syncFeatureWatches(1,false);
  assert.deepEqual(a.commands,[]);
  await a.controller.syncFeatureWatches(1,true);
  assert.deepEqual(a.commands,[{name:'easyLauncherGameFeature',executionContextId:1}]);
  a.signal(1); // no authenticated player
  a.controller.loginConfirmed=true;
  a.signal(9); // wrong context
  a.create(3,'https://minigame.qq.com');
  await a.controller.syncFeatureWatches(3,true);
  a.signal(1); // ambiguous
  a.controller.readyContexts.delete(1);
  a.signal(3); // not the official game frame
  assert.deepEqual(a.events,[]);
  a.controller.readyContexts.delete(3);
  a.controller.readyContexts.add(1);
  a.signal(1);
  assert.deepEqual(a.events,[{percent:'3.36',free:2,seconds:140}]);
  assert.deepEqual(b.events,[]);
  a.controller.resetRole();
  a.signal(1);
  assert.deepEqual(a.events.slice(1),[null]);
  b.controller.loginConfirmed=true;
  await b.controller.syncFeatureWatches(2,true);
  b.signal(2);
  b.emit('executionContextDestroyed',{executionContextId:2});
  b.signal(2);
  assert.deepEqual(b.events,[a.events[0],null]);
  b.create(4,'https://game.huoying.qq.com');
  b.controller.loginConfirmed=true;
  await b.controller.syncFeatureWatches(4,true);
  b.signal(4);
  assert.deepEqual(b.events,[a.events[0],null]);
});
