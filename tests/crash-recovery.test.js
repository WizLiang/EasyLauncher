'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const window={};
require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../app/src/renderer/crash-recovery'),'utf8'),{window});
test('recover twice at most per minute, manual reload takes priority and removed guests stay closed',()=>{
 let timer,now=0;
 const calls=[];
 const clock={Date:{now:()=>now},setTimeout:f=>{timer=f;return 1;},clearTimeout:()=>{timer=null;}};
 const r=window.createCrashRecovery({clock,reload:manual=>calls.push(manual),valid:()=>true,render(){}});
 r.crash('plugin');r.crash('plugin');timer();
 r.crash('plugin');timer();
 r.crash('plugin');assert.equal(timer,null);
 assert.deepEqual(calls,[false,false]);
 r.refresh();r.crash('plugin');assert.equal(timer,null);
 r.cancel();now=70000;r.crash('plugin');assert.ok(timer);
 r.crash('renderer');assert.equal(timer,null);
 r.refresh();assert.deepEqual(calls,[false,false,true,true]);
 now+=5000;r.crash('plugin');const stale=timer;r.dispose();stale();
 assert.equal(calls.length,4);
});

test('dead renderer cannot auto-reload during pending plugin countdown',()=>{
 let timer,calls=0;
 const r=window.createCrashRecovery({clock:{Date,setTimeout:f=>{timer=f;return 1;},clearTimeout(){}},
  canAuto:()=>false,valid:()=>true,render(){},reload:()=>calls++});
 r.crash('plugin');timer();assert.equal(calls,0);
 r.refresh();assert.equal(calls,1);
});
test('offline refresh keeps the loaded tab and reconnect waits for one explicit retry',async()=>{
 const source=require('node:fs').readFileSync(require.resolve('../app/src/renderer/game'),'utf8');
 const start=source.indexOf('tab.recovery=window.createCrashRecovery(');
 const end=source.indexOf("webview.addEventListener('did-start-navigation'",start);
 assert.ok(start>=0&&end>start);
 const requests=[],notices=[],loads=[];
 const network={onLine:false},webview={isCrashed:()=>false,reload:()=>requests.push('outer')};
 const tab={id:'a',_webview:webview,_loadSerial:5};
 require('node:vm').runInNewContext(source.slice(start,end),{
  window:{createCrashRecovery:opts=>window.createCrashRecovery({...opts,clock:{Date,clearTimeout}})},
  tabs:[tab],tab,webview,activeTabId:'a',navigator:network,guestIdFor:()=>7,
  ipcRenderer:{invoke:async(...args)=>{requests.push(args);return 'frame';}},
  watchGameLoad:item=>loads.push(item.id),showReminder:(_,message)=>notices.push(message),
  renderRecovery(){},setTabThrottle(){}
 });
 tab.recovery.refresh();
 assert.match(notices[0],/网络已断开/);
 assert.equal(tab._loadSerial,5);
 network.onLine=true;
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests,[]);
 assert.deepEqual(loads,[]);
 tab.recovery.refresh();
 tab.recovery.refresh();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests,[['refresh-game',7]]);
 assert.deepEqual(loads,['a']);
 assert.equal(tab._refreshPending,false);
});

test('offline crash retries keep a manual action even after the Flash countdown, with no reload on reconnect',()=>{
 const source=require('node:fs').readFileSync(require.resolve('../app/src/renderer/game'),'utf8');
 const start=source.indexOf('tab.recovery=window.createCrashRecovery(');
 const end=source.indexOf("webview.addEventListener('did-start-navigation'",start);
 for(const kind of ['renderer','plugin']){
  let timer;
  const clock={Date,setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{timer=null;}};
  const calls=[],network={onLine:false},webview={isCrashed:()=>kind==='renderer',getURL:()=>'',reload:()=>calls.push('reload')};
  const tab={id:'a',_webview:webview,_loadSerial:1};
  require('node:vm').runInNewContext(source.slice(start,end),{
   window:{createCrashRecovery:opts=>window.createCrashRecovery({...opts,clock})},
   tabs:[tab],tab,webview,activeTabId:'a',navigator:network,guestIdFor:()=>7,
   ipcRenderer:{invoke:async()=>{calls.push('refresh');return 'outer';}},
   watchGameLoad(){},showReminder(){},renderRecovery(){},setTabThrottle(){}
  });
  tab.recovery.crash(kind);
  if(kind==='plugin')timer();
  tab.recovery.refresh();
  assert.ok(tab.recovery.state,kind);
  assert.ok(!tab.recovery.state.scheduled,kind);
  network.onLine=true;
  assert.deepEqual(calls,[],kind);
  tab.recovery.refresh();
  assert.equal(tab.recovery.state,null,kind);
  assert.deepEqual(calls,[kind==='renderer'?'reload':'refresh'],kind);
 }
});

test('unsettled task is flagged per role after a crash',async()=>{
 const {DailyQueue}=require('../app/src/main/daily-queue');
 const q=new DailyQueue({escort:{active:true,stop:async()=>{}}});
 const store={readProfile:()=>q.profileData};
 q.profile={store,key:'role'};q.active=true;q.current={type:'escort'};
 await q.interrupted();
 assert.equal(q.active,false);
 assert.equal(store.interrupted.get('role').type,'escort');
});

test('trust failure cancels plugin reload and keeps manual recovery available',()=>{
 const calls=[],jobs=new Set();
 const clock={Date:{now:()=>1},setTimeout(fn){jobs.add(fn);return fn;},clearTimeout(fn){jobs.delete(fn);}};
 const r=window.createCrashRecovery({clock,reload:manual=>calls.push(manual),valid:()=>true,render(){}});
 r.crash('plugin');
 assert.equal(jobs.size,1);
 r.crash('trust-plugin');
 r.crash('plugin');
 assert.equal(jobs.size,0);
 assert.equal(calls.length,0);
 assert.match(r.state.text,/未自动刷新/);
 r.refresh();
 assert.deepEqual(calls,[true]);
});
