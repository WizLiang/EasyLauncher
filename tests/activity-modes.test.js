'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Activities,validate}=require('../app/src/main/timed-activities');
const {model,project}=require('../app/src/main/activity-modes');
const {enabled}=require('../app/src/main/activity-pass');
const {due}=require('../app/src/main/beast-schedule');

test('legacy flags migrate only explicit automation and preserve order without enabling fox',()=>{
 const old=validate({arena:true,battlefield:false,autoWar:true,beastCapture:true,autoEscort:true});
 old.activityOrder.reverse();
 const migrated=model(old);
 assert.deepEqual(migrated.order,['fox','beast','cross','war','arena','battlefield','escort']);
 assert.deepEqual(Object.values(migrated.activities).map(a=>a.mode),['timed','off','timed','timed','off','timed','off']);
 assert.deepEqual(validate(migrated).activityOrder,old.activityOrder);
 assert.throws(()=>validate({...migrated,order:Array(7).fill('fox')}),/顺序/);
 migrated.activities.war.mode='bad';
 assert.throws(()=>validate(migrated),/模式/);
});
test('run-only checks use the manual pass without arming automatic listeners',()=>{
 const plan=model({});
 for(const [id,row] of Object.entries(plan.activities))if(id!=='fox')row.mode='run';
 const v=validate(plan);
 for(const k of ['autoEscort','arena','battlefield','autoWar','autoCross','beast']){
  assert.equal(enabled(v,k),true);
  assert.equal(v[k==='beast'?'beastCapture':k],false);
  assert.equal(project(v,true)[k==='beast'?'beastCapture':k],true);
 }
 const now=Date.parse('2026-12-24T11:00:00Z');
 assert.equal(due(v,now),false);
 assert.equal(due(v,now,true),true);
});
test('role saves preserve legacy progress, suppress inactive timers and publish the next trigger',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'role-'));
 const file=path.join(dir,'activities.json');
 fs.writeFileSync(file,JSON.stringify({a:{autoEscort:true,captureDate:'yesterday'}}));
 const a=new Activities(file,()=>false);
 const c={fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 a.bind(c,'a');
 t.after(()=>{a.release(c);fs.rmSync(dir,{recursive:true,force:true});});
 const {model:value,token,next,timedCount}=a.state(c);
 assert.equal(next.key,'autoEscort');
 assert.equal(timedCount,1);
 value.activities.escort.mode='run';
 value.activities.war.mode='run';
 const state=a.state(c,{value,token});
 assert.equal(state.next,null);
 assert.equal(state.timedCount,0);
 assert.ok(!a.bindings.get(c).gvg);
 assert.equal(a.roles.a.captureDate,'yesterday');
 assert.equal(new Activities(file,()=>false).read('a').activities.escort.mode,'run');
 assert.equal(model(a.read('b')).activities.escort.mode,'off');
});

test('stopping a cross-server round does not suppress upcoming ordinary war',()=>{
 const {monitor}=require('../app/src/main/activity-status');
 const now=Date.parse('2026-12-23T11:15:00Z');
 const message='跨服忍战第 1 轮已手动停止';
 const history=new Map([['cross:1',{stopped:true,message,day:Math.floor((now+28800000)/86400000)}]]);
 const value=validate({arena:false,battlefield:false,autoWar:true,autoCross:true});
 const result=monitor({value,gvg:{history,currentRound:'1',message}},
  {escort:{},windows:{arena:{},battlefield:{}}},now);
 assert.equal(result.statuses.cross.code,'stopped');
 assert.equal(result.statuses.war.code,'waiting');
 assert.equal(result.next.key,'autoWar');
});

test('only the current manual listener is armed, invalid stored modes fail closed independently',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'role-'));
 const file=path.join(dir,'activities.json');
 const plan=model({});
 plan.activities.war.mode='run';
 plan.activities.arena.mode='run';
 plan.activities.escort.mode='unexpected';
 plan.activities.beast.mode='timed';
 fs.writeFileSync(file,JSON.stringify({a:plan}));
 const a=new Activities(file,()=>false);
 const c={dailyQueue:{},fairyActivity:{stop(){}},hasAuthenticatedPlayer:()=>true,updateFairyActivity(){}};
 a.bind(c,'a',null,null,null,{plans:{readProfile(){}},live:()=>true,ui:{}});
 t.after(()=>{a.release(c);fs.rmSync(dir,{recursive:true,force:true});});
 const b=a.bindings.get(c);
 assert.equal(b.value.beastCapture,true);
 assert.equal(b.value.activities.escort.mode,'off');
 b.checkListener('autoWar');
 assert.equal(b.gvg.mode,'war');
 assert.equal(c.fairyActivityEnabled(),false);
 const war=b.gvg;
 b.checkListener('arena');
 assert.equal(war.stopped,true);
 assert.equal(c.fairyActivityEnabled(),true);
 b.checkListener(null);
 assert.equal(c.fairyActivityEnabled(),false);
});

test('a disabled timer survives a settings reload without enabling either scheduler',()=>{
 const value=model({});
 value.activities.escort.lastMode='timed';
 value.activities.beast.lastMode='invalid';
 const saved=validate(value);
 const reloaded=Activities.prototype.read.call({legacy:()=>false,roles:{role:JSON.parse(JSON.stringify(saved))}},'role');
 assert.deepEqual(reloaded.activities.escort,{mode:'off',lastMode:'timed'});
 assert.deepEqual(reloaded.activities.beast,{mode:'off'});
 assert.equal(project(reloaded,true).autoEscort,false);
 assert.equal(project(reloaded).autoEscort,false);
});
