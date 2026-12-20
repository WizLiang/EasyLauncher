'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
test('fox Stop survives the countdown, war expiry and status replacement, then returns to normal expiry',async()=>{
 const source=fs.readFileSync(require.resolve('../app/src/renderer/game'),'utf8');
 const start=source.indexOf('const reminders=document.createElement(');
 const end=source.indexOf('let dailyEnabled',start);
 assert.ok(start>=0&&end>start);
 const events={},timers=new Set(),calls=[];
 const body={appendChild(){}};
 const document={body,createElement:()=>({dataset:{},children:[],appendChild(toast){
  this.children.push(toast);
  toast.remove=()=>{this.children=this.children.filter(t=>t!==toast);};
 }})};
 const state=vm.runInNewContext(source.slice(start,end)+';({reminders,clearActivityReminders,roundToasts})',{
  document,tabs:[{name:'test'}],guestIdFor:()=>8,
  window:{easyIPC:{on:(name,handler)=>{events[name]=handler;}}},
  ipcRenderer:{invoke:async(channel,id,data)=>calls.push([channel,id,data.action])},
  setTimeout:(fn,ms)=>{const t={fn,ms};timers.add(t);return t;},clearTimeout:t=>timers.delete(t)
 });
 const status=events['activity-round-status'];
 status(null,8,'waiting',true);
 assert.ok([...timers][0].ms>600000);
 events['gvg-status'](null,8,'');
 assert.equal(state.reminders.children.length,1);
 status(null,8,'entered',true);
 assert.equal(timers.size,1);
 state.reminders.children[0].onclick();
 assert.deepEqual(calls,[['activity-round',8,'stop']]);
 assert.equal(timers.size,0);
 assert.equal(state.roundToasts.size,0);
 status(null,8,'done',false);
 assert.equal([...timers][0].ms,48000);
 state.reminders.children[0].onclick();
 assert.equal(calls.length,1);
 status(null,8,'done',false);
 [...timers][0].fn();
 assert.equal(state.reminders.children.length,0);
 status(null,8,'waiting',true);
 state.clearActivityReminders(8);
 assert.equal(timers.size,0);
 assert.equal(state.reminders.children.length,0);
 status(null,8,'waiting',true);
 events['daily-incomplete'](null,9,'other role');
 events['daily-incomplete'](null,8,'封印忍者未完成');
 events['gvg-status'](null,8,'');
 assert.equal(state.reminders.children.length,2);
 const notice=state.reminders.children[1];
 assert.match(notice.textContent,/test · 封印忍者未完成/);
 notice.onclick();
 assert.equal(calls.length,1);
 assert.equal(state.roundToasts.size,1);
 assert.equal(state.reminders.children.length,1);
 const expiry=[...timers].find(t=>t.ms===15000);
 assert.ok(expiry);
 expiry.fn();
 assert.equal(state.reminders.children.length,1);
 state.clearActivityReminders(8);
});
