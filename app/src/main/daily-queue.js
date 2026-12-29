'use strict';
const catalog=require('../shared/daily-tasks');
const {dailyDay}=require('./daily-plans');
const {randomBytes}=require('crypto');
const { CUSTOM_COMPLETED: ARENA_CUSTOM_COMPLETED, FIRST_WIN_COMPLETED } = require('./arena');
const { COMPLETED: PURSUIT_COMPLETED, ALREADY_HOME: PURSUIT_ALREADY_HOME, CLOSED: PURSUIT_CLOSED } = require('./weekend-pursuit');
const { CLOSED: TEAM_DUNGEON_CLOSED, ROUNDS_DONE } = require('./team-dungeon');
const { COMPLETED: RANKED_COMPLETED, CUSTOM_COMPLETED: RANKED_CUSTOM_COMPLETED } = require('./ranked-battle');
const KEYS={'sealed-ninja':'sealedNinja','team-dungeon':'teamDungeon',treasure:'treasure',abundance:'abundance','ninja-quiz':'ninjaQuiz',survival:'survival','ranked-battle':'rankedBattle',befall:'befall',wanted:'wanted','weekend-pursuit':'weekendPursuit',escort:'escort','arena-ranked':'arena','arena-casual':'arena','arena-first-win':'arena','double-arena':'arena'};
function incompleteNotice(count,byEnd,pending,waiting){
 if(waiting)return '封印忍者上场胜负待确认，本轮跳过此项，其他任务继续。';
 if(pending)return '封印忍者上次战斗未确认结束，今日暂停此项，其他任务继续。';
 return '封印忍者未完成，'+catalog.sealedProgressText(count,byEnd)+'。下次运行'+(count?'只补 1 场。':'会再次巡查。');
}
function normalizeItem(item,seen){
 if(item?.type==='arena')item={...item,type:item.options?.mode==='ranked'?'arena-ranked':'arena-casual',options:{}};
 if(!item || !Object.prototype.hasOwnProperty.call(KEYS,item.type) || seen.has(item.type) || typeof item.enabled!=='boolean')throw Error('队列任务无效或重复');
 const options=catalog.normalize(item.type,item.options);
 seen.add(item.type);
 return {type:item.type,enabled:item.enabled,options};
}
function normalizeItems(items){
 if(!Array.isArray(items) || items.length>catalog.tasks.length)throw Error('无效的任务队列');
 const seen=new Set();
 return items.map(item=>normalizeItem(item,seen));
}
function restoreItems(saved){
 const items=[],seen=new Set();
 for(const item of saved){
  try{items.push(normalizeItem(item,seen));}
  catch{continue;}
 }
 return items;
}
class DailyQueue {
 constructor(services,clock={now:Date.now,setTimeout,clearTimeout}){
  this.services=services;this.clock=clock;this.items=[];this.activity=[];this.results={};this.active=false;
  this.stopping=false;this.summary='未运行';this.revision=0;this.epoch=0;this.serial=0;this.current=null;
  this.planRevision=0;this.skipDone=false;this.trustAfter=false;this.skippedItems=0;this.profileGeneration=0;this.stopWork=null;
 }
 report(){
  const counts={total:0,today:0,tracked:0,success:0,incomplete:0,already:0,skipped:0,error:0,stopped:0,running:0,waiting:0};
  const day=this.day();
  for(const item of this.items){
   if(item.type==='sealed-ninja' && this.profile?.store.sealedProgress){
    try{
     const progress=this.profile.store.sealedProgress(this.profile.key,day);
     counts.sealedWins=progress.wins;
     counts.sealedByEnd=progress.byEnd;
     if(item.enabled && this.results[item.type]==='incomplete' && progress.total<2)
      counts.notice=incompleteNotice(progress.total,progress.byEnd,progress.pending,this.services.sealedNinja?.waitingResult);
    }catch{counts.unavailable=true;}
   }
   if(!item.enabled)continue;
   counts.total++;
   if(item.type!=='team-dungeon' || item.options.rounds>0){
    counts.tracked++;
    if(this.profile?.store.hasCompleted?.(this.profile.key,day,item))counts.today++;
   }
   const result=this.results[item.type] || 'waiting';
   counts[result==='skipped' && this.already?.has(item.type)?'already':result]++;
  }
  counts.retryable=counts.error+(this.retry?counts.stopped:0);
  counts.unavailable=!!(counts.unavailable || this.profile?.store.historyUnavailable);
  return counts;
 }
 controlState(){
  const hint=this.priority?.recovery;
  const recovery=hint&&hint.profile===this.profile&&hint.day===this.day()?{id:hint.id,label:hint.label}:undefined;
  return {recovery,hasTimed:!!this.priority?.hasTimed?.(),timed:this.priority?.status?.()||null,epoch:this.epoch,paused:!!this.paused,
   queued:!!this.priority?.owner?.queued,active:this.active,stopping:this.stopping};
 }
 state(){
  this.syncProfile();
  const configurations=this.profileData?.configurations.map(({id,name})=>({id,name})) || [];
  return JSON.parse(JSON.stringify({...this.controlState(),report:this.report(),configurations,configurationId:this.profileData?.activeId || null,items:this.items,planRevision:this.planRevision,skippedItems:this.skippedItems,trustAfter:this.trustAfter,skipDone:this.skipDone,activity:this.activity,results:this.results,summary:this.summary,current:this.current?.type || null,revision:this.revision}));
 }
 add(message,kind='info',type=null){
  const last=this.activity[this.activity.length-1];
  if(last?.message===message && last.type===type){if(last.kind!==kind){last.kind=kind;this.revision++;}return;}
  if(kind==='error' && type)this.recordFailure?.('daily',undefined,type);
  else if(kind==='error' && !this.current && this.trustAfter && !this.retry)this.recordFailure?.('trust',undefined,message.startsWith('任务已结束，进入游戏托管失败')?'start':'wait');
  this.activity.push({id:++this.serial,time:this.clock.now(),message,kind,type});if(this.activity.length>200)this.activity.shift();this.revision++;
 }
 record(type,message){if(this.active && this.current?.type===type)this.add(message,'info',type);}
 unbindProfile(){
  this.profileGeneration++;
  const stopped=this.active || this.stopping || this.priority?.owner?.queued ? this.stop('角色已切换，任务队列已停止') : Promise.resolve();
  this.profile=null;this.profileData=null;this.activity=[];this.summary='未运行';
  this.setPlan([],false);
  return stopped;
 }
 async bindProfile(store,key){
  if(this.profile?.key===key)return;
  const generation=++this.profileGeneration;
  if(this.active || this.stopping || this.priority?.owner?.queued)await this.stop('角色已切换，任务队列已停止');
  if(generation!==this.profileGeneration)return;
  const data=store.readProfile(key);
  this.loadProfile(data);
  this.profile={store,key};this.activity=[];this.summary='未运行';
 }
 loadProfile(data){
  const selected=data.configurations.find(config=>config.id===data.activeId);
  const items=restoreItems(selected.items);
  if(data.activeId!==this.profileData?.activeId)this.summary='未运行';
  this.profileData=data;
  this.setPlan(items,selected.options?.trustAfter===true,selected.items.length-items.length,selected.options?.skipDone===true);
 }
 syncProfile(){
  if(!this.profile || this.active || this.stopping)return;
  const data=this.profile.store.readProfile(this.profile.key);
  if(data!==this.profileData)this.loadProfile(data);
 }
 checkSelection(expectedId,expectedRevision){
  this.syncProfile();
  if(expectedId!==undefined && expectedId!==this.profileData?.activeId)throw Error('当前配置已切换，请重试');
  if(expectedRevision!==undefined && expectedRevision!==this.planRevision)throw Error('执行计划已更新，请核对最新列表后重试');
 }
 setPlan(items,trustAfter,skippedItems=0,skipDone=false){
  this.planRevision++;
  this.skippedItems=skippedItems;
  this.trustAfter=trustAfter;this.skipDone=skipDone;
  this.items=items;this.already=new Set();this.results={};this.current=null;this.revision++;
 }
 save(items,trustAfter=this.trustAfter,expectedId,expectedRevision,skipDone=this.skipDone){
  if(typeof skipDone!=='boolean')throw Error('无效的跳过设置');
  if(typeof trustAfter!=='boolean')throw Error('无效的完成后托管设置');
  if(this.active || this.stopping || this.priority?.owner?.queued)throw Error('请先停止队列再修改任务');
  this.checkSelection(expectedId,expectedRevision);
  const next=normalizeItems(items);
  if(this.profile){
   const {activeId,configurations}=this.profileData;
   const data={activeId,configurations:configurations.map(config=>config.id===activeId?{...config,items:next,options:{...config.options,trustAfter,skipDone}}:config)};
   this.profile.store.writeProfile(this.profile.key,data);
   this.profileData=data;
  }
  this.setPlan(next,trustAfter,0,skipDone);
  return this.state();
 }
 configure(action,{id,name,expectedId,expectedRevision}={}){
  if(!this.profile)throw Error('请先进入角色');
  if(this.active || this.stopping || this.priority?.owner?.queued)throw Error('请先停止队列再管理配置');
  this.checkSelection(expectedId,expectedRevision);
  let {activeId,configurations}=this.profileData;
  if(action==='create'){
   let number=configurations.length+1;
   while(configurations.some(config=>config.name==='配置 '+number))number++;
   activeId=randomBytes(12).toString('hex');
   configurations=[...configurations,{id:activeId,name:'配置 '+number,items:[],options:{}}];
  }else{
   const index=configurations.findIndex(config=>config.id===id);
   if(index<0)throw Error('配置已不存在');
   if(action==='select'){
    if(id===activeId)return this.state();
    activeId=id;
   }else if(action==='rename'){
    if(typeof name!=='string' || !name.trim() || name.trim().length>40)throw Error('配置名称须为 1～40 个字符');
    configurations=configurations.map(config=>config.id===id?{...config,name:name.trim()}:config);
   }else if(action==='delete'){
    if(configurations.length===1)throw Error('请至少保留一套配置');
    configurations=configurations.filter(config=>config.id!==id);
    if(id===activeId)activeId=configurations[Math.min(index,configurations.length-1)].id;
   }else throw Error('不支持的配置操作');
  }
  const data={activeId,configurations};
  this.profile.store.writeProfile(this.profile.key,data);
  if(activeId===this.profileData.activeId){this.profileData=data;this.revision++;}
  else this.loadProfile(data);
  return this.state();
 }
 clearActivity(){this.activity=[];this.revision++;return this.state();}
 start(expectedId,expectedRevision,retry=false,skip){
  const owner=this.priority?.owner;
  if(this.active || this.stopping)throw Error('队列正在运行或停止');
  this.checkSelection(expectedId,expectedRevision);
  const checkTimed=!retry&&this.priority?.hasTimed?.();
  if(skip&&(!checkTimed||owner||this.priority.recovery!==skip))throw Error('活动状态已变化，请重新核对');
  const trustOnly=this.trustAfter&&!retry;
  if(!checkTimed&&!trustOnly&&!this.items.some(item=>item.enabled))throw Error('请先添加并勾选至少一个任务');
  if(owner){
   if(!owner.id||owner.restoring||owner.manualStop||owner.cancelled)throw Error('活动正在收尾，请稍后再试');
   if(!owner.queued){
    owner.queued={expectedId:this.profileData?.activeId,expectedRevision:this.planRevision,retry,profile:this.profile,epoch:this.epoch};
    this.summary='等待'+owner.title+'完成后开始日常';
    this.add('当前正在执行'+owner.title+'，自动日常已加入队列');
   }
   return this.state();
  }
  if(Object.values(this.services).some(service=>service.active || service.state().stopping))throw Error('请先停止当前标签页正在执行的日常任务');
  const selected=this.items.filter(item=>item.enabled && (!retry || this.results[item.type]==='error' || (this.retry && this.results[item.type]==='stopped')));
  if(!selected.length&&!checkTimed&&!trustOnly)throw Error('没有可重试的失败任务');
  if(!retry){this.results={};this.already=new Set();}
  this.retry=retry;this.didRun=false;this.runItems=JSON.parse(JSON.stringify(selected));this.index=-1;this.current=null;
  const configuration=this.profileData?.configurations.find(config=>config.id===this.profileData.activeId);
  this.active=true;this.summary='准备开始';const epoch=++this.epoch;
  this.add(retry?'仅重试失败任务':configuration?'开始运行任务队列（'+configuration.name+'）':'开始运行任务队列','running');
  if(checkTimed){
   const p=this.priority;
   this.paused=true;
   this.schedule(async()=>{
    const valid=()=>this.active&&epoch===this.epoch&&this.priority===p;
    if(!valid())return;
    let safe=false;
    this.passStopReason='';
    try{safe=await p.runPass(valid,skip);}catch{safe=false;}
    if(!this.active||epoch!==this.epoch)return;
    this.paused=false;
    if(!safe||!valid())return this.stop(this.passStopReason||'活动场景或角色未确认，请核对后继续日常');
    if(!this.runItems.length&&!this.trustAfter){
     this.active=false;
     this.summary='本轮限时活动检查结束';
     this.add(this.summary);
     return;
    }
    this.schedule(()=>this.next(epoch),0);
   },0);
  }else this.schedule(()=>this.next(epoch),0);
  return this.state();
 }
 schedule(fn,delay=1000){if(this.active)this.timer=this.clock.setTimeout(()=>{this.timer=null;fn();},delay);}
 day(time=this.clock.now()){return dailyDay(time);}
 async next(epoch){
  if(!this.active || epoch!==this.epoch)return;
  // No new task (or trust handoff) while eligible activities are being ranked.
  if(this.priority?.pending?.size&&!this.priority.owner){
   this.schedule(()=>this.next(epoch),250);
   return;
  }
  // Keep the index, runItems snapshot and results intact until the activity releases us.
  if(this.priority?.owner){
   this.current=null;
   this.paused=true;
   this.summary='等待'+this.priority.owner.title+'完成后继续日常';
   if(!this.priority.owner.pauseLogged){this.priority.owner.pauseLogged=true;this.add(this.summary);}
   this.schedule(()=>this.next(epoch));
   return;
  }
  if(this.paused){this.paused=false;this.add('限时活动已结束，继续日常');}
  this.current=this.runItems[++this.index];
  if(!this.current){
   if(!this.didRun && (!this.trustAfter || this.retry)){
    this.active=false;this.summary=this.retry?'重试项今日已完成':'今日已全部完成';this.add('全部跳过，未进入托管','skipped');return;
   }
   if(this.trustAfter && !this.retry){
    if(!this.runItems.length&&this.priority){
     const p=this.priority,profile=this.profile;
     let scene;
     try{scene=await p.ui.read();}catch{scene='unknown';}
     if(!this.active||epoch!==this.epoch)return;
     if(p!==this.priority||profile!==this.profile||p.closed||!p.live()||!p.foreground()||p.needsVillage||
        !['village','ready','trust'].includes(scene))return this.stop('当前场景未确认，未进入托管');
     if(p.owner||p.pending.size)return this.next(epoch);
     if(scene==='trust'){
      this.active=false;
      this.summary='已在游戏托管中';
      this.add(this.summary,'success');
      return;
     }
    }
    this.summary='正在进入游戏托管';this.add(this.summary,'running');
    try{await this.services.trusteeship.start();if(!this.active || epoch!==this.epoch)return;this.waitForTrust(epoch);}
    catch(error){if(this.active && epoch===this.epoch){this.active=false;this.summary='任务已结束，进入游戏托管失败';this.add(this.summary+'：'+error.message,'error');}}return;
   }
   if(this.retry){this.active=false;this.summary='失败任务重试结束';this.add(this.summary,'success');return;}
   this.active=false;
   if(this.results['sealed-ninja']==='incomplete'){
    this.summary='队列已结束，封印忍者未完成';this.add(this.summary,'incomplete');return;
   }
   this.summary='队列已完成';this.add('所有已勾选任务执行结束','success');return;
  }
  const {type,options}=this.current, task=catalog.get(type), service=this.services[KEYS[type]];
  // A different team may qualify for friendship rewards later on the same day.
  if((this.skipDone || type==='sealed-ninja') && (type!=='team-dungeon' || options.rounds>0) && this.profile?.store.hasCompleted?.(this.profile.key,this.day(),this.current)){
   this.already.add(type);this.results[type]='skipped';this.add(task.label+'：今日已完成，跳过','skipped',type);
   // No timer gap between the last skip and reporting completion.
   return this.next(epoch);
  }
  this.didRun=true;
  // A stopped patrol owns its observer until the old result arrives. Do not
  // restart or detach it when the player starts a new daily queue.
  if(type==='sealed-ninja' && service?.waitingResult){
   this.incompletePatrol(epoch,'上场胜负待确认，本轮跳过此项',service.state());
   return;
  }
  this.results[type]='running';this.summary='正在运行：'+task.label;this.lastProgress='';this.add('开始：'+task.label,'running',type);
  try {
   service.finishedAt=undefined;
   if(type==='sealed-ninja')await service.start(options,this.profile);
   else await service.start(options,type);
   if(!this.active || epoch!==this.epoch)return;
   this.observe(epoch);
  }catch(e){if(this.active && epoch===this.epoch){this.results[type]='error';this.active=false;this.summary=task.label+'启动失败';this.add(this.summary+'：'+e.message,'error',type);}}
 }
 waitForTrust(epoch){
  if(!this.active || epoch!==this.epoch)return;
  // Yield the final handoff too. next() will retry trustAfter when the owner releases.
  if(this.priority?.owner)return this.next(epoch);
  const s=this.services.trusteeship.state();
  if(s.active || s.stopping){this.schedule(()=>this.waitForTrust(epoch));return;}
  this.active=false;const ok=s.summary==='已进入游戏托管';
  this.summary=ok?(this.results['sealed-ninja']==='incomplete'?'已进入游戏托管，封印忍者未完成':'队列已完成，已进入游戏托管'):'任务已结束，进入游戏托管失败';
  this.add(s.summary,ok?'success':'error');
 }
 incompletePatrol(epoch,reason,state){
  this.results['sealed-ninja']='incomplete';
  this.add('封印忍者：'+reason,'incomplete','sealed-ninja');
  this.schedule(()=>this.next(epoch),0);
  this.onIncomplete?.(this.report().notice||incompleteNotice(state.completed,state.sealedByEnd));
 }
 observe(epoch){
  if(!this.active || epoch!==this.epoch || !this.current)return;
  const type=this.current.type, service=this.services[KEYS[type]], state=service.state(), task=catalog.get(type);
  if(state.stopping){this.schedule(()=>this.observe(epoch));return;}
  if(state.active){
   let message=state.summary || '正在执行';
   if(Number.isInteger(state.completed))message+=type==='sealed-ninja'?' · '+catalog.sealedProgressText(state.completed,state.sealedByEnd):' · 已完成 '+state.completed+' 次';
   if(Number.isInteger(state.remaining))message+=' · 剩余 '+state.remaining+' 次';
   if(message!==this.lastProgress){this.lastProgress=message;this.add(task.label+'：'+message,'running',type);}
   this.schedule(()=>this.observe(epoch));return;
  }
  const reason=state.summary || '任务已停止';
  if(type==='sealed-ninja' && state.outcome==='incomplete' && [0,1].includes(state.completed)){
   this.incompletePatrol(epoch,reason,state);
   return;
  }
  const cleanupFailed=this.roundsRewarded(state) && reason!==ROUNDS_DONE;
  const success=type==='sealed-ninja'?state.outcome==='success' && state.completed===2:
   cleanupFailed || reason===FIRST_WIN_COMPLETED || reason===ARENA_CUSTOM_COMPLETED || reason===PURSUIT_COMPLETED || reason===PURSUIT_ALREADY_HOME || reason===RANKED_COMPLETED || reason===RANKED_CUSTOM_COMPLETED || reason==='羁绊对决已完成' || reason==='竞技场日常已结束' || reason==='竞技场战令已用完' || reason==='通缉任务已完成，已返回木叶村' || reason==='生存演习已完成' || reason==='忍者测验已完成' || reason===ROUNDS_DONE || reason==='奖励次数已用完';
  const skipped=reason===PURSUIT_CLOSED || reason===TEAM_DUNGEON_CLOSED || /^强者降临当前未开放|^体力不足|^所选生存演习难度尚未开放|^所选副本或难度尚未开放/.test(reason);
  this.results[type]=success?'success':skipped?'skipped':'error';this.add(task.label+'：'+reason,this.results[type],type);
  // Sealed progress is saved per battle, before the return to the village.
  if(success && type!=='sealed-ninja' && this.profile && (type!=='team-dungeon' || this.current.options.rounds>0)){
   try{this.profile.store.markCompleted?.(this.profile.key,this.day(this.roundsRewarded(state)?service.rewardedAt ?? service.finishedAt:service.finishedAt),this.current);}
   catch{this.completionWriteFailed(this.current);}
  }
  if(cleanupFailed){
   this.active=false;this.summary='组队副本已领奖，收尾异常，请检查游戏页面';
   this.add(this.summary,'error',type);return;
  }
  if(!success && !skipped){this.active=false;this.summary='队列已中止：'+task.label;this.add('后续任务未执行，请检查后重新运行','error');return;}
  this.schedule(()=>this.next(epoch),0);
 }
 completionWriteFailed(item){
  if(this.profile && item.type==='team-dungeon' && item.options.rounds>0){
   const {store,key}=this.profile;
   if(!store.interrupted)store.interrupted=new Map();
   store.interrupted.set(key,{type:item.type,day:this.day()});
  }
  this.add('完成记录保存失败，下次可能重复执行','error',item.type);
 }
 roundsRewarded(state){
  return this.current?.type==='team-dungeon' && this.current.options.rounds>0 && state.completed>=this.current.options.rounds;
 }
 settleBeforeStop(){
  if(!this.current || this.results[this.current.type]!=='running')return;
  const service=this.services[KEYS[this.current.type]];
  if(!Number.isFinite(service?.finishedAt) || service.active || service.state().stopping)return;
  this.clock.clearTimeout(this.timer);
  this.observe(this.epoch);
 }
 interrupted(){
  if(!this.active)return this.stop();
  if(this.current && this.profile){
   const {store,key}=this.profile;
   this.settleBeforeStop();
   if(!['success','incomplete'].includes(this.results[this.current.type]) && !(this.current.type==='team-dungeon' && this.roundsRewarded(this.services.teamDungeon.state()))){
    if(!store.interrupted)store.interrupted=new Map();
    store.interrupted.set(key,{type:this.current.type,day:this.day()});
   }
  }
  return this.stop('游戏异常退出，日常已停止，请核对进度');
 }
 stop(reason='已停止任务队列'){
  if(this.priority?.owner?.queued){
   delete this.priority.owner.queued;
   this.summary='已取消日常排队';
   this.add(this.summary);
   return Promise.resolve(this.state());
  }
  if(this.stopping)return this.stopWork;
  if(!this.active)return Promise.resolve(this.state());
  this.settleBeforeStop();
  if(!this.active)return Promise.resolve(this.state());
  this.paused=false;this.active=false;this.stopping=true;this.epoch++;this.clock.clearTimeout(this.timer);this.timer=null;
  const current=this.current;this.summary='正在停止';this.revision++;
  const role=this.profile?.key,stopping=this.profile?.store.stoppingRoles;
  if(stopping)stopping.set(role,(stopping.get(role)||0)+1);
  this.stopWork=(async()=>{
   try{
    if(current){
     const result=this.results[current.type];
     if(!result || result==='running'){
      const service=this.services[KEYS[current.type]];
      if(current.type==='team-dungeon' && this.roundsRewarded(service.state())){
       this.results[current.type]='success';
       try{this.profile?.store.markCompleted?.(this.profile.key,this.day(service.rewardedAt ?? service.finishedAt),current);}
       catch{this.completionWriteFailed(current);}
      }else this.results[current.type]='stopped';
      await service.stop();
     }
    }else if((!this.priority?.owner||this.priority.owner.waiting)&&this.services.trusteeship){
     // Until the daily boundary is handed off, the pending trust start still belongs to this queue.
     await this.services.trusteeship.stop();
    }
   }
   finally{this.stopping=false;this.summary=reason;this.add(reason,'stopped');}
   return this.state();
  })().finally(()=>{
   if(stopping){
    if(stopping.get(role)>1)stopping.set(role,stopping.get(role)-1);
    else stopping.delete(role);
   }
  });
  return this.stopWork;
 }
}
module.exports={DailyQueue,restoreItems};
