'use strict';
const fs=require('fs');
const {randomBytes}=require('crypto');
const {atomicWrite}=require('./settings');
const {activityWindow}=require('./fairy-activity');
const labels={war:'忍界大战',cross:'跨服忍战',beast:'组织通灵兽',fox:'九尾入侵'};
const weekdays=[1,2,3,4,5,6,0];
const beijingDate=now=>new Date(now+28800000).toISOString().slice(0,10);
function validate(value){
 const result={};
 for(const key of ['battlefield','arena']){
  if(typeof value?.[key]!=='boolean')throw Error('仙界开关无效');
  result[key]=value[key];
 }
 for(const key of Object.keys(labels)){
  const t=value[key];
  if(typeof t!=='string'||(t!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))throw Error('请填写北京时间 HH:MM 或留空');
  result[key]=t;
 }
 for(const key of ['beast','fox']){
  const days=value[key+'Days']===undefined?weekdays:value[key+'Days'];
  if(!Array.isArray(days)||days.length>7||days.some(d=>!weekdays.includes(d))||
     new Set(days).size!==days.length||(!days.length&&result[key]))throw Error('请为活动选择有效的提醒星期');
  result[key+'Days']=[...days];
 }
 const today=beijingDate(Date.now());
 const count=value.beastDate===today?value.beastCount:0;
 if(![0,1,2].includes(count))throw Error('通灵兽次数无效');
 const foxDone=value.beastDate===today && value.foxDone===true;
 return {...result,beastDate:today,beastCount:count,foxDone};
}
function nextReminder(now,time,days=weekdays){
 const [hour,minute]=time.split(':').map(Number);
 const day=86400000;
 const at=Math.floor((now+28800000)/day)*day-28800000+(hour*60+minute)*60000;
 for(let offset=0;offset<=7;offset++){
  const candidate=at+offset*day;
  if(candidate>now&&days.includes(new Date(candidate+28800000).getUTCDay()))return candidate;
 }
 throw Error('未选择提醒星期');
}
class Activities{
 constructor(file,legacy){
  this.file=file;this.legacy=legacy;this.roles=null;this.bindings=new Map();this.results=new Map();
 }
 read(key){
  if(!this.roles){
   const data=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{};
   if(!data||typeof data!=='object'||Array.isArray(data))throw Error('活动设置损坏');
   this.roles=data;
  }
  const enabled=!!this.legacy();
  return validate(this.roles[key]??{battlefield:enabled,arena:enabled,war:'',cross:'',beast:'',fox:''});
 }
 bind(controller,key,notify){
  this.release(controller);
  const binding={key,notify};
  controller.fairyActivity.completed=this.results.get(key)||new Set();
  this.results.set(key,controller.fairyActivity.completed);
  this.bindings.set(controller,binding);
  try{this.apply(controller,binding,this.read(key));}
  catch{controller.fairyActivityEnabled=()=>false;controller.fairyActivity.stop();}
 }
 release(controller){
  const binding=this.bindings.get(controller);
  clearTimeout(binding?.timer);
  binding?.notify?.(null);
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
  if(!previous||previous.battlefield!==value.battlefield||previous.arena!==value.arena){
   const current=activityWindow(Date.now());
   const keep=current.active && previous?.[current.kind] && value[current.kind] && controller.fairyActivity.active;
   if(!keep)controller.fairyActivity.stop();
   controller.fairyActivity.allowed=kind=>value[kind];
   controller.fairyActivityEnabled=()=>value.battlefield||value.arena;
   controller.updateFairyActivity();
  }
  const arm=()=>{
   clearTimeout(binding.timer);
   const now=Date.now();
   const entries=Object.keys(labels).filter(k=>value[k]).map(k=>[k,nextReminder(now,value[k],value[k+'Days'])]);
   if(!entries.length)return;
   const due=Math.min(...entries.map(([,t])=>t));
   binding.timer=setTimeout(()=>{
    if(this.bindings.get(controller)!==binding)return;
    if(controller.hasAuthenticatedPlayer()&&Date.now()>=due&&Date.now()-due<60000)
     binding.notify(entries.filter(([,t])=>t===due).map(([k])=>labels[k]).join('、'));
    arm();
   },due-now);
  };
  arm();
 }
 state(controller,payload){
  const binding=this.bindings.get(controller);
  if(!binding||!controller.hasAuthenticatedPlayer())throw Error('请先进入游戏角色');
  const {key}=binding;
  let value=this.read(key);
  if(payload!==undefined && payload!==null){
   if(payload.token!==binding.token)throw Error('角色或设置已变化，请重新打开活动页');
   if(payload.value?.beastDate && payload.value.beastDate!==beijingDate(Date.now()))
    throw Error('北京时间已跨日，请重新打开活动页');
   if(payload.reward!==undefined){
    if(payload.date!==value.beastDate)throw Error('北京时间已跨日，请核对游戏内次数');
    if(payload.reward==='beast' && value.beastCount<2)value.beastCount++;
    else if(payload.reward==='fox' && !value.foxDone)value.foxDone=true;
    else throw Error('活动无效或今日已记录完毕');
   }else{
    value=validate(payload.value);
   }
   const next={...this.roles,[key]:value};
   atomicWrite(this.file,JSON.stringify(next));this.roles=next;
   for(const [c,b] of this.bindings)if(b.key===key)this.apply(c,b,value);
  }
  const now=Date.now(),windows={};
  for(const kind of ['arena','battlefield']){
   const w=activityWindow(now,kind);
   windows[kind]={start:w.start,end:w.end,finished:controller.fairyActivity.completed.has(w.key)};
  }
  const nextAt={};
  for(const key of ['beast','fox'])if(value[key])nextAt[key]=nextReminder(now,value[key],value[key+'Days']);
  return {token:binding.token,value,windows,nextAt};
 }
}
module.exports={Activities,nextReminder,validate};
