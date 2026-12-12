'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),os=require('os');
const {Activities,nextReminder}=require('../app/src/main/timed-activities');
const {activityWindow}=require('../app/src/main/fairy-activity');
test('activity preferences inherit legacy values, isolate roles and reject stale edits',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timed-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'activities.json');
 const a=new Activities(file,()=>true);
 const c={fairyActivity:{completed:new Set(),stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 a.bind(c,'1:2');const old=a.state(c);
 assert.equal(old.value.arena,true);
 assert.throws(()=>a.state(c,{...old,value:{...old.value,war:'24:00'}}),/HH/);
 old.value.arena=false;a.state(c,old);
 assert.equal(c.fairyActivity.allowed('arena'),false);
 assert.equal(new Activities(file,()=>true).read('1:2').arena,false);
 a.bind(c,'1:3');assert.equal(a.state(c).value.arena,true);
 assert.throws(()=>a.state(c,old),/变化/);a.release(c);
 assert.throws(()=>a.state(c),/角色/);
});
test('Beijing reminder rolls over and each activity uses its own next window',()=>{
 const now=Date.parse('2026-12-12T07:30:00Z');
 assert.equal(nextReminder(now,'15:30'),now+86400000);
 assert.equal(activityWindow(now,'arena').start,now);
 assert.equal(activityWindow(now,'battlefield').start,Date.parse('2026-12-13T11:30:00Z'));
});

test('same tab isolates completed windows and withdraws stale reminders on role change',()=>{
 const a=new Activities('',()=>false);
 const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 const events=[];
 a.bind(c,'1:1',label=>events.push(label));
 const key=activityWindow(Date.now(),'arena').key;
 c.fairyActivity.completed.add(key);
 a.bind(c,'1:2');
 assert.deepEqual(events,[null]);
 assert.equal(a.state(c).windows.arena.finished,false);
 a.bind(c,'1:1');
 assert.equal(a.state(c).windows.arena.finished,true);
 a.release(c);
});

test('organization schedule follows Beijing weekdays and skips dates outside the reservation',()=>{
 const now=Date.parse('2026-12-12T11:30:00Z');
 assert.equal(nextReminder(now,'19:30',[2,6]),Date.parse('2026-12-15T11:30:00Z'));
 assert.equal(nextReminder(now,'00:00',[0]),Date.parse('2026-12-12T16:00:00Z'));
 assert.equal(nextReminder(now,'19:30',[6]),now+7*86400000);
});
test('older reminders stay daily, manual count expires and invalid days are rejected',()=>{
 const {validate}=require('../app/src/main/timed-activities');
 const old={battlefield:false,arena:false,war:'',cross:'',beast:'18:00',fox:''};
 const current=validate(old);
 assert.equal(current.beastDays.length,7);
 assert.equal(validate({...current,beastCount:2}).beastCount,2);
 assert.equal(validate({...current,beastCount:2,beastDate:'2000-01-01'}).beastCount,0);
 assert.throws(()=>validate({...current,beastCount:3}),/次数/);
 for(const beastDays of [[],[1,1],[9],['1'],null])assert.throws(()=>validate({...old,beastDays}),/星期/);
});
test('live legacy changes reach only inherited roles and saving a reminder preserves pending signup',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timed-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let enabled=true,stops=0;
 const a=new Activities(path.join(dir,'activities.json'),()=>enabled);
 const c={fairyActivity:{stop(){stops++;}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 a.bind(c,'1:1',()=>{});
 t.after(()=>a.release(c));
 enabled=false;a.refreshDefaults();
 assert.equal(c.fairyActivityEnabled(),false);
 const before=stops, state=a.state(c);
 state.value.war='19:30';
 a.state(c,state);
 enabled=true;a.refreshDefaults();
 assert.equal(c.fairyActivityEnabled(),false);
 assert.equal(stops,before);
 a.release(c);
});

test('editing the other activity does not cancel a signup in progress',t=>{
 const old=Date.now;
 t.after(()=>{Date.now=old;});
 Date.now=()=>Date.parse('2026-12-12T07:36:00Z');
 const a=new Activities('',()=>true);
 const c={fairyActivity:{active:true,stop(){this.request=null;}},updateFairyActivity(){}};
 const binding={};
 a.apply(c,binding,a.read('1:1'));
 c.fairyActivity.request='pending';
 a.apply(c,binding,{...binding.value,battlefield:false});
 assert.equal(c.fairyActivity.request,'pending');
 assert.equal(c.fairyActivity.allowed('battlefield'),false);
 a.apply(c,binding,{...binding.value,arena:false});
 assert.equal(c.fairyActivity.request,null);
});

test('reward confirmation is scoped to role and day, capped and safe against retries',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'activity-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'state.json');
 const a=new Activities(file,()=>false);
 const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 t.after(()=>a.release(c));
 a.bind(c,'one');
 const initial=a.state(c);
 const packet=(reward,state=a.state(c))=>({reward,token:state.token,date:state.value.beastDate});
 const first=packet('beast',initial);
 assert.throws(()=>a.state(c,{...first,date:'1999-01-01'}),/跨日/);
 assert.equal(a.state(c,first).value.beastCount,1);
 assert.throws(()=>a.state(c,first),/变化/);
 assert.equal(a.state(c,packet('fox')).value.foxDone,true);
 assert.throws(()=>a.state(c,packet('fox')),/记录完毕/);
 assert.equal(a.state(c,packet('beast')).value.beastCount,2);
 assert.throws(()=>a.state(c,packet('beast')),/记录完毕/);
 const restored=new Activities(file,()=>false).read('one');
 assert.equal(restored.foxDone,true);
 assert.equal(restored.beastCount,2);
 assert.equal(require('../app/src/main/timed-activities').validate({...restored,beastDate:'2000-01-01'}).foxDone,false);
 a.bind(c,'two');
 assert.equal(a.state(c).value.beastCount,0);
 assert.equal(a.state(c).value.foxDone,false);
 assert.throws(()=>a.state(c,first),/变化/);
});
