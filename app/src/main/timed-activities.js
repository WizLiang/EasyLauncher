'use strict';
const {schedule,due,watch}=require('./beast-schedule');
const fs=require('fs');
const {randomBytes}=require('crypto');
const {atomicWrite}=require('./settings');
const {activityWindow}=require('./fairy-activity');
const {Gvg,windowAt}=require('./gvg');
const {ActivityPriority}=require('./activity-priority');
const {escortSettings,legacyEscort,watchEscort,escortState,escortWindow}=require('./timed-escort');
const beijingDate=now=>new Date(now+28800000).toISOString().slice(0,10);
const defaultOrder=['autoEscort','battlefield','arena','autoWar','autoCross','beast','fox'];
const {decode,model,modeOf}=require('./activity-modes');
const {watchFox,dailyDay}=require('./fox-schedule');
const {monitor}=require('./activity-status');
function validate(value){
 value=decode(value);
 const order=value?.activityOrder??defaultOrder;
 if(!Array.isArray(order)||order.length!==defaultOrder.length||!defaultOrder.every(k=>order.includes(k)))
  throw Error('限时活动顺序无效');
 const result={};
 for(const key of ['battlefield','arena']){
  if(typeof value?.[key]!=='boolean')throw Error('仙界开关无效');
  result[key]=value[key];
 }
 for(const key of ['autoWar','autoCross']){
  if(value[key]!==undefined && typeof value[key]!=='boolean')throw Error('忍战开关无效');
  result[key]=value[key]===true;
 }
 const resultValue={...result,activityOrder:[...order],...schedule(value),...escortSettings(value)};
 if(!value.activities)return resultValue;
 if(modeOf(value,'beast')==='run')schedule({...value,beastCapture:true});
 return {...resultValue,...model(value),foxRetreat:value.foxRetreat===true};
}
class Activities{
 constructor(file,legacy){
  this.file=file;this.legacy=legacy;this.roles=null;this.bindings=new Map();this.results=new Map();this.gvgHistory=new Map();
 }
 read(key){
  if(!this.roles){
   const stat=fs.existsSync(this.file)?fs.statSync(this.file):null;
   const data=stat?JSON.parse(fs.readFileSync(this.file,'utf8')):{};
   if(!data||typeof data!=='object'||Array.isArray(data))throw Error('活动设置损坏');
   // Older versions saved the stop and reservation separately. A file last
   // written during that same slot cannot contain a later window's dispatch.
   if(stat){
    const saved=escortWindow(stat.mtimeMs);
    if(saved.active)for(const role of Object.values(data)){
     const stops=role?.stops;
     if(stops?.day===beijingDate(stat.mtimeMs) && stops.escortUntil===saved.end &&
        stops.escortRunDay===undefined && role.escortDay===Math.floor((stat.mtimeMs+28800000)/86400000))
      stops.escortRunDay=role.escortDay;
    }
   }
   this.roles=data;
  }
  const enabled=!!this.legacy();
  const saved=this.roles[key];
  if(!saved)return validate({battlefield:enabled,arena:enabled});
  const value={battlefield:false,arena:false,...saved};
  if(value.activities){
   const entries=Object.keys(model({}).activities).map(id=>{
    const mode=value.activities[id]?.mode;
    return [id,{lastMode:value.activities[id]?.lastMode,mode:['run','timed'].includes(mode)?mode:'off'}];
   });
   value.activities=Object.fromEntries(entries);
  }
  return validate(value);
 }
 bind(controller,key,capture,notify,bossBusy,environment){
  this.release(controller);
  const binding={key,capture,notify,bossBusy,roleLabel:environment?.roleLabel};
  controller.fairyActivity.completed=this.results.get(key)||new Set();
  this.results.set(key,controller.fairyActivity.completed);
  this.bindings.set(controller,binding);
  try{
   let value=this.read(key);
   const stops=this.roles[key]?.stops;
   if(stops?.day===beijingDate(Date.now())){
    if(stops.capture)binding.captureStopped=stops.day;
    if(Number.isFinite(stops.escortUntil))binding.escortStoppedUntil=stops.escortUntil;
    if(typeof stops.fairy==='string')controller.fairyActivity.completed.add(stops.fairy);
   }
   if(environment){
    const {ui,live,plans}=environment;
    binding.fox=environment.fox;
    binding.foxRecord=now=>{
     const record=this.roles[key]?.foxRun;
     return record?.day===dailyDay(now)?record.status:null;
    };
    binding.markFox=status=>{
     if(this.bindings.get(controller)!==binding)throw Error('角色已变化');
     const day=dailyDay(Date.now());
     const current=binding.foxRecord(Date.now());
     if(status==='uncertain'&&current)throw Error('今日九尾已启动或停止');
     if(status==='completed'&&current!=='uncertain')return;
     const role={...binding.value,...this.roles[key],foxRun:{day,status}};
     const next={...this.roles,[key]:role};
     if(status==='stopped')this.roles=next;
     atomicWrite(this.file,JSON.stringify(next));
     this.roles=next;
    };
    binding.escortReserved=day=>this.roles[key]?.escortDay===day;
    binding.recordEscort=day=>{
     const role={...this.roles[key],escortDay:day};
     // An earlier window's stop must not allow retrying a later ambiguous run.
     if(role.stops?.escortUntil){
      role.stops={...role.stops};
      delete role.stops.escortUntil;
      delete role.stops.escortRunDay;
     }
     const next={...this.roles,[key]:role};
     atomicWrite(this.file,JSON.stringify(next));this.roles=next;
    };
    controller.trusteeship?.bindScene?.(async()=>live()&&this.bindings.get(controller)===binding?ui.read():'unknown');
    binding.priority=new ActivityPriority(controller,ui,live);
    binding.priority.stopFox=()=>binding.markFox('stopped');
    binding.priority.foreground=environment.foreground||live;
    const pass=require('./activity-pass');
    binding.priority.hasTimed=()=>binding.value?.activityOrder.some(key=>pass.enabled(binding.value,key));
    binding.checkListener=key=>{
     if(modeOf(binding.value,key)==='run'&&['autoWar','autoCross','battlefield','arena'].includes(key))
      this.listeners(controller,binding,{...binding.value,[key]:true});
     else this.listeners(controller,binding,binding.value);
    };
    binding.priority.runPass=async (valid,skip)=>{
     const current=()=>this.bindings.get(controller)===binding;
     try{
      return await pass.runPass(controller,binding,()=>valid()&&current(),skip);
     }finally{
      if(current())this.listeners(controller,binding,binding.value);
     }
    };
    // A delayed reward may arrive after the original pass stopped. The next
    // manual pass may reconcile it, but must never release the dispatch record.
    binding.recheckEscort=async valid=>{
     const q=controller.dailyQueue,profile=q.profile,day=q.day(),slot=escortWindow(Date.now());
     const record=this.roles[key],pass=binding.priority.pass;
     const idle=()=>{
      const interrupted=profile?.store.interrupted?.get(key);
      return valid()&&live()&&pass&&binding.priority.pass===pass&&this.bindings.get(controller)===binding&&
       profile?.key===key&&q.profile===profile&&day===q.day()&&this.roles[key]===record&&record?.escortDay===day&&
       slot.active&&escortWindow(Date.now()).start===slot.start&&Date.now()<slot.end&&Date.now()>=slot.start&&
       !profile.store.historyUnavailable&&!(interrupted?.type==='escort'&&interrupted.day===day)&&
       ![...this.bindings].some(([c,b])=>b.key===key&&(b.priority?.owner||b.priority?.pending.size||
        (b!==binding&&b.priority?.pass)||c.escort?.active||c.escort?.stopCount));
     };
     if(!idle()||!ui.checkEscort)return false;
     const first=await ui.checkEscort(idle);
     if(!idle())return false;
     const clear=/^(empty|(?:free|coins):[1-3])$/;
     let result=first;
     if(clear.test(first)){
      await binding.priority.sleep();
      if(!idle())return false;
      result=await ui.checkEscort(idle);
      if(!idle())return false;
      if(first===result){
       if(result==='empty')binding.exhaustedDay=day;
       binding.escortDay=day;
       binding.escortStatus='已核对，无在途任务，本轮跳过押镖';
       q.add('押镖：'+binding.escortStatus,'skipped');
       return true;
      }
     }
     binding.escortStatus=result==='ongoing'?'押镖仍在途或待领奖，请处理后再点「开始运行」':
      '押镖结果待核对，请等结算后再点「开始运行」';
     q.passStopReason=binding.escortStatus;
     return false;
    };
    binding.retryStoppedEscort=async valid=>{
     const slot=escortWindow(Date.now());
     const stop=this.roles[key]?.stops;
     if(!slot.active||binding.escortStoppedUntil!==slot.end)return true;
     const idle=()=>valid()&&live()&&this.roles[key]?.stops===stop&&stop?.escortUntil===slot.end&&
      stop.day===beijingDate(Date.now())&&Date.now()<slot.end&&
      (!this.roles[key].escortDay||stop.escortRunDay===this.roles[key].escortDay)&&
      ![...this.bindings].some(([c,b])=>b.key===key&&(b.priority?.owner||c.escort?.active||c.escort?.stopCount));
     if(!idle()||!ui.checkEscort)return false;
     const state=await ui.checkEscort(idle);
     if(!idle()||!/^(ongoing|empty|(?:free|coins):[1-3])$/.test(state))return false;
     binding.recordEscort(null);
     for(const b of this.bindings.values())if(b.key===key)delete b.escortStoppedUntil;
     if(state==='empty')binding.exhaustedDay=controller.dailyQueue.day();
     return true;
    };
    binding.priority.allowDaily=environment.allowDaily;
    controller.fairyActivity.priority=binding.priority;
    if(this.roles[key]?.autoEscort===undefined){
     let old;
     try{old=legacyEscort(plans.readProfile(key));}
     catch{controller.log?.('无法读取原押镖配置，保留限时活动设置');}
     if(old){
      value={...value,...old};
      const next={...this.roles,[key]:{...this.roles[key],...value}};
      atomicWrite(this.file,JSON.stringify(next));this.roles=next;
     }
    }
   }
   this.apply(controller,binding,value);
  }
  catch{controller.fairyActivityEnabled=()=>false;controller.fairyActivity.stop();}
 }
 release(controller){
  const binding=this.bindings.get(controller);
  binding?.gvg?.stop();
  binding?.notify?.(null);
  clearTimeout(binding?.foxTimer);
  clearTimeout(binding?.captureTimer);
  clearTimeout(binding?.escortTimer);
  controller.trusteeship?.bindScene?.(null);
  binding?.priority?.close();
  controller.fairyActivity.priority=null;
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

  binding.value=value;
  if(binding.priority)binding.priority.order=value.activityOrder;
  watchFox(controller,binding,()=>this.bindings.get(controller)===binding);
  watchEscort(controller,binding,()=>this.bindings.get(controller)===binding);
  if(!value.autoEscort)binding.escortStatus='';
  binding.captureStatus='';
  watch(binding,()=>this.bindings.get(controller)===binding);
  this.listeners(controller,binding,value);
 }
 listeners(controller,binding,value){
  const previous=binding.listeners;
  binding.listeners=value;
  const mode=value.autoWar?(value.autoCross?'both':'war'):value.autoCross?'cross':undefined;
  if(mode!==binding.gvg?.mode){
   binding.gvg?.stop();
   const first=mode&&!this.gvgHistory.has(binding.key);
   if(first)this.gvgHistory.set(binding.key,new Map());
   binding.gvg=mode?new Gvg(controller,mode,undefined,this.gvgHistory.get(binding.key),binding.notify,binding.bossBusy):null;
   const stops=this.roles?.[binding.key]?.stops,now=Date.now();
   if(first&&stops?.day===beijingDate(now)&&Array.isArray(stops.rounds)){
    for(const key of stops.rounds)if(typeof key==='string'&&/^(war|cross):([0-9]+|visible)$/.test(key))
     binding.gvg.skipRound(key,windowAt(now).day,Array.isArray(stops.pendingRounds)&&stops.pendingRounds.includes(key));
   }
  }
  if(binding.gvg)binding.gvg.priority=binding.priority;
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
  if(!controller.dailyQueue?.priority && fairy.active && window.active && fairy.allowed(window.kind) && !fairy.completed.has(window.key))return true;
  const quiz=controller.meowQuiz.state();
  return quiz.active || quiz.starting || quiz.stopping ||
   Object.values(controller.dailyQueue.services).some(task=>task.active||task.stopCount);
 }
 // Stop records are local to a role and a Beijing day. Do not change which listeners are enabled.
 rememberStop(b,owner,controller){
  if(!this.roles||!this.file||owner.label==='九尾')return;
  const day=beijingDate(Date.now()),role=this.roles[b.key];
  const stops=role?.stops?.day===day?{...role.stops}:{day};
  switch(owner.label){
  case '组织通灵兽': stops.capture=true;break;
  case '押镖':
   stops.escortUntil=owner.slot;
   // Only a stop of the dispatched run itself may re-arm it later today.
   if(owner.escortStarted)stops.escortRunDay=role?.escortDay;
   else delete stops.escortRunDay;
   break;
  case '仙界': stops.fairy=owner.slot;break;
  case '忍战':
   if(owner.unconfirmed)stops.pendingRounds=[...new Set([...(Array.isArray(stops.pendingRounds)?stops.pendingRounds:[]),owner.slot])];
   stops.rounds=[...new Set([...(Array.isArray(stops.rounds)?stops.rounds:[]),owner.slot])];
   break;
  default:return;
  }
  const next={...this.roles,[b.key]:{...b.value,...role,stops}};
  // Even if the disk is full, stop this run and keep the in-memory exclusion in this session.
  this.roles=next;
  try{atomicWrite(this.file,JSON.stringify(next));}
  catch{
   const warning='手动停止记录保存失败，重启后请核对限时设置';
   controller.dailyQueue.add(warning,'error');
   controller.log?.(warning);
  }
 }
 async stop(controller,request,cancelRoundJob){
  const b=this.bindings.get(controller);
  if(!b?.priority)throw Error('角色状态已变化，请重新打开面板');
  return b.priority.stopControl(request,async owner=>{
   if(this.bindings.get(controller)!==b)return;
   if(owner.label==='忍战')owner.unconfirmed=b.gvg?.skipRound(owner.slot);
   this.rememberStop(b,owner,controller);
   switch(owner.label){
   case '押镖':
    for(const other of this.bindings.values())if(other.key===b.key){
     other.escortStoppedUntil=owner.slot;
     other.escortStatus='已手动停止，本时段不再自动押镖';
    }
    if(owner.escortStarted)owner.unconfirmed=true;
    if(owner.escortStarted)await controller.escort.stop('已手动停止自动押镖，请核对已接任务');
    break;
   case '仙界':
    owner.unconfirmed=controller.fairyActivity.skipWindow(owner.slot);
    break;
   case '组织通灵兽':
    for(const other of this.bindings.values())if(other.key===b.key){
     other.captureStopped=beijingDate(Date.now());
     other.captureStatus='已手动停止，今天不再自动抓捕';
    }
    cancelRoundJob();
    break;
   case '九尾':
    cancelRoundJob();
    try{b.markFox?.('stopped');}catch{controller.log?.('九尾停止记录保存失败');}
    break;
   }
  });
 }
 captureFinished(binding){
  return this.roles?.[binding.key]?.captureFinished===beijingDate(Date.now());
 }
 finishCapture(binding){
  const key=binding.key,day=beijingDate(Date.now());
  if(this.roles[key]?.captureDate!==day||![...this.bindings.values()].includes(binding))return;
  const next={...this.roles,[key]:{...this.roles[key],captureFinished:day}};
  atomicWrite(this.file,JSON.stringify(next));this.roles=next;
 }
 canCapture(binding,now){
  return binding.captureStopped!==beijingDate(now)&&due(binding.value,now,binding.priority?.pass?.key==='beast')&&this.roles?.[binding.key]?.captureDate!==beijingDate(now);
 }
 // Reserve before entry. A restart, cancellation or ambiguous settlement must
 // never restart a sequence that may already have consumed an attempt.
 reserveCapture(binding,scheduled){
  const now=Date.now();
  if(scheduled&&!this.canCapture(binding,now))throw Error('已过预约时间或今天已启动抓捕');
  const key=binding.key;
  const previous=this.roles[key]?.captureDate;
  const day=beijingDate(now);
  const next={...this.roles,[key]:{...this.roles[key],...binding.value,captureDate:day}};
  atomicWrite(this.file,JSON.stringify(next));this.roles=next;
  // A manual retry cannot undo an earlier run or another tab's reservation.
  return ()=>{
   if(previous===day||this.roles[key]!==next[key])return;
   const restored={...this.roles,[key]:{...next[key],captureDate:previous}};
   atomicWrite(this.file,JSON.stringify(restored));this.roles=restored;
  };
 }
 state(controller,payload){
  const binding=this.bindings.get(controller);
  if(!binding||!controller.hasAuthenticatedPlayer())throw Error('请先进入游戏角色');
  const {key}=binding;
  const now=Date.now(),slot=escortWindow(now);
  const stopped=()=>{
   const role=this.roles[key],stops=role?.stops;
   if(!Number.isFinite(stops?.escortUntil) || stops.escortUntil!==binding.escortStoppedUntil ||
      stops.day!==beijingDate(now) || stops.day!==beijingDate(slot.start))return false;
   if(slot.active && stops.escortUntil===slot.end)return true;
   // A noon stop before dispatch cannot authorize a different evening run.
   return stops.escortUntil<slot.end && Number.isSafeInteger(stops.escortRunDay) &&
    stops.escortRunDay===role.escortDay && role.escortDay===controller.dailyQueue?.day?.();
  };
  let value=this.read(key);
  if(payload!==undefined && payload!==null){
   if(payload.token!==binding.token)throw Error('角色或设置已变化，请重新打开活动页');
   if([...this.bindings.values()].some(b=>b.key===key&&(b.priority?.owner||b.priority?.pass||b.priority?.pending?.size)))
    throw Error('活动执行中，请结束后修改设置');
   const wasEnabled=value.autoEscort;
   value=validate(payload.value);
   if(payload.restartEscort!==undefined && (payload.restartEscort!==slot.end || !stopped() || !value.autoEscort))
    throw Error('押镖状态已变化，请重新打开活动页');
   const restart=value.autoEscort && stopped() && (!wasEnabled || payload.restartEscort===slot.end);
   const role={...this.roles[key],...value};
   if(restart){
    for(const [c,b] of this.bindings)if(b.key===key &&
        (b.priority?.owner?.label==='押镖' || c.escort?.active || c.escort?.stopCount))
     throw Error('押镖正在运行或停止中，请稍后重试');
    // Release only a manual stop. The normal listener must query the live task
    // list and quota again. Completion records and other activities stay intact.
    role.stops={...role.stops};
    delete role.stops.escortUntil;
    delete role.stops.escortRunDay;
    delete role.escortDay;
   }
   const next={...this.roles,[key]:role};
   atomicWrite(this.file,JSON.stringify(next));this.roles=next;
   for(const [c,b] of this.bindings)if(b.key===key){
    if(restart){
     delete b.escortStoppedUntil;
     b.escortStatus='正在重新检测押镖';
     b.lastCheck='';
    }
    this.apply(c,b,value);
   }
  }
  const windows={};
  for(const kind of ['arena','battlefield']){
   const w=activityWindow(now,kind);
   windows[kind]={start:w.start,end:w.end,stopped:this.roles[key]?.stops?.fairy===w.key,finished:controller.fairyActivity.completed.has(w.key)};
  }
  const escort=escortState(controller.dailyQueue,binding,now);
  escort.canRestart=stopped() && !escort.finished;
  const captureFinished=this.captureFinished(binding);
  const captureStatus=captureFinished?'今日通灵兽攻击次数已用完':binding.captureStopped===beijingDate(now)?'已手动停止，可点「检查并抓捕」核对剩余次数':
   this.roles[key]?.captureDate===beijingDate(now)?'今日已启动，结果待确认，不自动重试':binding.captureStatus;
  const state={token:binding.token,roleLabel:binding.roleLabel,value,model:model(value),control:controller.dailyQueue?.controlState?.(),windows,escort,captureStatus,captureFinished,gvg:binding.gvg?.message||'自动进场未开启'};
  return {...state,...monitor(binding,state,now)};
 }
}
module.exports={Activities,validate};
