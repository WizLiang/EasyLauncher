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
test('unsettled task is flagged per role after a crash',async()=>{
 const {DailyQueue}=require('../app/src/main/daily-queue');
 const q=new DailyQueue({escort:{active:true,stop:async()=>{}}});
 const store={readProfile:()=>q.profileData};
 q.profile={store,key:'role'};q.active=true;q.current={type:'escort'};
 await q.interrupted();
 assert.equal(q.active,false);
 assert.equal(store.interrupted.get('role').type,'escort');
});
