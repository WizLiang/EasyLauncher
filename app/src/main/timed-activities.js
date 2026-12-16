'use strict';
const {schedule,due,watch}=require('./beast-schedule');
const fs=require('fs');
const {randomBytes}=require('crypto');
const {atomicWrite}=require('./settings');
const {activityWindow}=require('./fairy-activity');
const {Gvg}=require('./gvg');
const beijingDate=now=>new Date(now+28800000).toISOString().slice(0,10);
function validate(value){
 const result={};
 for(const key of ['battlefield','arena']){
  if(typeof value?.[key]!=='boolean')throw Error('仙界开关无效');
  result[key]=value[key];
 }
 for(const key of ['autoWar','autoCross','interruptWar']){
  if(value[key]!==undefined && typeof value[key]!=='boolean')throw Error('忍战开关无效');
  result[key]=value[key]===true;
 }
 if(value.warFull!==undefined&&!['stop','retry','inspire'].includes(value.warFull))throw Error('忍战人满策略无效');
 result.warFull=value.warFull||'stop';
 return {...result,...schedule(value)};
}
class Activities{
 constructor(file,legacy){
  this.file=file;this.legacy=legacy;this.roles=null;this.bindings=new Map();this.results=new Map();this.gvgHistory=new Map();
 }
 read(key){
  if(!this.roles){
   const data=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{};
   if(!data||typeof data!=='object'||Array.isArray(data))throw Error('活动设置损坏');
   this.roles=data;
  }
  const enabled=!!this.legacy();
  return validate(this.roles[key]??{battlefield:enabled,arena:enabled});
 }
 bind(controller,key,capture,notify,bossBusy,click){
  this.release(controller);
  const binding={key,capture,notify,bossBusy,click};
  controller.fairyActivity.completed=this.results.get(key)||new Set();
  this.results.set(key,controller.fairyActivity.completed);
  this.bindings.set(controller,binding);
  try{this.apply(controller,binding,this.read(key));}
  catch{controller.fairyActivityEnabled=()=>false;controller.fairyActivity.stop();}
 }
 release(controller){
  const binding=this.bindings.get(controller);
  binding?.gvg?.stop();
  binding?.notify?.(null);
  clearTimeout(binding?.captureTimer);
  this.bindings.delete(controller);
  controller.fairyActivityEnabled=()=>false;
  controller.fairyActivity.stop();
 }
 refreshDefaults(){
  for(const [controller,binding] of this.bindings){
   if(this.roles && !Object.prototype.hasOwnProperty.call(this.roles,binding.key))
    this.apply(controller,binding,this.read(binding.key));
  }
 }
 apply(controller,binding,value){
  binding.token=randomBytes(16).toString('hex');
  const previous=binding.value;
  binding.value=value;
  const mode=value.autoWar?(value.autoCross?'both':'war'):value.autoCross?'cross':undefined;
  if(mode!==binding.gvg?.mode||(mode&&(previous?.warFull!==value.warFull||previous?.interruptWar!==value.interruptWar))){
   binding.gvg?.stop();
   if(mode&&!this.gvgHistory.has(binding.key))this.gvgHistory.set(binding.key,new Map());
   binding.gvg=mode?new Gvg(controller,mode,undefined,this.gvgHistory.get(binding.key),binding.notify,binding.bossBusy):null;
   if(value.autoWar)binding.gvg.fullAction=value.warFull;
   if(value.autoWar&&(value.warFull==='inspire'||value.interruptWar)){
    const {WarSupport}=require('./war-support');
    binding.gvg.support=new WarSupport({click:binding.click,inspire:value.warFull==='inspire',interrupt:value.interruptWar,
     reserve:entry=>{
      const key=binding.key,role=this.roles[key],day=beijingDate(Date.now());
      const rounds=role?.inspired?.day===day?role.inspired.rounds:[];
      if(role?.warFull!=='inspire'||!Array.isArray(rounds)||rounds.includes(entry.round))return false;
      const next={...this.roles,[key]:{...role,inspired:{day,rounds:[...rounds,entry.round]}}};
      atomicWrite(this.file,JSON.stringify(next));this.roles=next;
      return true;
     }});
   }
  }
  binding.captureStatus='';
  watch(binding,()=>this.bindings.get(controller)===binding);
  if(!previous||previous.battlefield!==value.battlefield||previous.arena!==value.arena){
   const current=activityWindow(Date.now());
   const keep=current.active && previous?.[current.kind] && value[current.kind] && controller.fairyActivity.active;
   if(!keep)controller.fairyActivity.stop();
   controller.fairyActivity.allowed=kind=>value[kind];
   controller.fairyActivityEnabled=()=>value.battlefield||value.arena;
   controller.updateFairyActivity();
  }
 }
 busy(controller,now){
  const fairy=controller.fairyActivity;
  const window=activityWindow(now);
  // An armed timer can be waiting for next week. Only reserve this event's live window.
  if(fairy.active && window.active && fairy.allowed(window.kind) && !fairy.completed.has(window.key))return true;
  const quiz=controller.meowQuiz.state();
  return quiz.active || quiz.starting || quiz.stopping ||
   Object.values(controller.dailyQueue.services).some(task=>task.active||task.stopCount);
 }
 canCapture(binding,now){
  return due(binding.value,now)&&this.roles?.[binding.key]?.captureDate!==beijingDate(now);
 }
 // Reserve before entry. A restart, cancellation or ambiguous settlement must
 // never restart a sequence that may already have consumed an attempt.
 reserveCapture(binding,scheduled){
  const now=Date.now();
  if(scheduled&&!this.canCapture(binding,now))throw Error('已过预约时间或今天已启动抓捕');
  const key=binding.key;
  const next={...this.roles,[key]:{...binding.value,inspired:this.roles[key]?.inspired,captureDate:beijingDate(now)}};
  atomicWrite(this.file,JSON.stringify(next));this.roles=next;
 }
 state(controller,payload){
  const binding=this.bindings.get(controller);
  if(!binding||!controller.hasAuthenticatedPlayer())throw Error('请先进入游戏角色');
  const {key}=binding;
  let value=this.read(key);
  if(payload!==undefined && payload!==null){
   if(payload.token!==binding.token)throw Error('角色或设置已变化，请重新打开活动页');
   value=validate(payload.value);
   const next={...this.roles,[key]:{...value,inspired:this.roles[key]?.inspired,captureDate:this.roles[key]?.captureDate}};
   atomicWrite(this.file,JSON.stringify(next));this.roles=next;
   for(const [c,b] of this.bindings)if(b.key===key)this.apply(c,b,value);
  }
  const now=Date.now(),windows={};
  for(const kind of ['arena','battlefield']){
   const w=activityWindow(now,kind);
   windows[kind]={start:w.start,end:w.end,finished:controller.fairyActivity.completed.has(w.key)};
  }
  const captureStatus=this.roles[key]?.captureDate===beijingDate(now)?'今日已启动，不再自动重试':binding.captureStatus;
  return {token:binding.token,value,windows,captureStatus,gvg:binding.gvg?.message||'自动进场未开启'};
 }
}
module.exports={Activities,validate};
