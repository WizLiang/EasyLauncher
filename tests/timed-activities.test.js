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
