'use strict';
const {normalize}=require('../shared/daily-tasks');
const {dailyDay}=require('./daily-plans');
function flashCall(action,scene,npc,token,slot) {
 const movies=document.querySelectorAll('object,embed');
 for(let i=0;i<movies.length;i++){
  if(slot!==null && slot!==i)continue;
  const movie=movies[i];
  try{
   if(typeof movie.easySealedNinja!=='function')continue;
   if(action==='observe'||action==='detach'){
    const raw=movie.easySealedResult(action==='observe'?'state':'stop',token,0);
    return {status:'ok',result:raw?JSON.parse(raw):null};
   }
   if(action==='fight' && (typeof movie.easySealedResult!=='function' || movie.easySealedResult('watch',token,npc)!=='ready'))
    return {status:'no-result'};
   const state=JSON.parse(movie.easySealedNinja(action,scene,action==='stop'?0:npc,token));
   if((action==='stop'||(action==='state'&&state.count>0)) && typeof movie.easySealedResult==='function'){
    // Stop movement immediately, but retain the read-only observer for a pending battle.
    const result=movie.easySealedResult(action==='stop'&&!npc?'stop':'state',token,0);
    if(result)state.result=JSON.parse(result);
   }
   return {...state,slot:i};
  }catch(_){
   // Only discovery may skip a stale embed. Never replay a command on another movie.
   if(action!=='start')return {status:'unavailable'};
  }
 }
 return {status:'unsupported'};
}
const ROUTE=Object.freeze([
 {id:1004001,name:'木叶训练场'},{id:2012001,name:'死亡森林'},
 {id:1007001,name:'死亡森林深处'},{id:2007001,name:'短册街'},
 {id:2014001,name:'终末谷下方'},{id:0,name:'木叶村',home:true},
 {id:2013001,name:'五封结界'},{id:2011001,name:'热沙荒野'},{id:2008001,name:'风之国沙漠'}
].map(Object.freeze));
class SealedNinja {
 constructor(api, contexts, log, clock={now:Date.now,setTimeout,clearTimeout}) {Object.assign(this,{api,contexts,log,clock});this.active=false;this.epoch=0;this.summary='未启动';}
 state(){return {active:this.active,stopping:!!this.stopCount,summary:this.summary,outcome:this.outcome,completed:this.completed||0,visited:this.visited?.size||0};}
 async call(action,scene=0,npc=0){
  for(const contextId of this.contexts()) {
   if(this.contextId!==undefined && this.contextId!==contextId)continue;
   const token=this.token;
   const args=[action,scene,npc,token,this.slot??null].map(JSON.stringify).join(',');
   let r;
   try{r=await this.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+args+')'});}
   catch(error){if(action==='start' && this.active && token===this.token)continue;throw error;}
   if(token!==this.token || (action==='start'&&!this.active))return {status:'stopped'};
   const v=r.result?.value;
   if(v&&v.status!=='unsupported'){
    if(action==='start'){this.contextId=contextId;this.slot=v.slot;}
    return v;
   }
   if(action!=='start')return {status:'unsupported'};
  }
  return {status:'unsupported'};
 }
 async start(options,profile){
  if(this.stopCount)throw Error('上一项任务正在停止，请稍后重试');
  if(this.active)return this.state();
  if(this.waitingResult)throw Error('上一场封印忍者正在等待结算');
  if(!profile)throw Error('请先进入角色');
  const {store,key}=profile;
  if(store.sealedPatrols.has(key))throw Error('该角色已在其他标签页巡查封印忍者');
  this.day=dailyDay(this.clock.now());
  this.completed=store.checkSealedBattle(key,this.day);
  this.limit=2-this.completed;this.battles=0;this.pendingNpc=null;this.outcome=null;
  this.refreshed=new Set();this.visited=new Set();this.skipped=new Set();this.attempted=new Set();
  if(!this.limit){
   this.outcome='success';this.summary='今日已领奖 2/2 次，无需再次巡查';
   return this.state();
  }
  this.formation=normalize('sealed-ninja',options).formation;
  this.token=require('crypto').randomBytes(12).toString('hex');
  this.profile=profile;store.sealedPatrols.add(key);
  this.active=true;const epoch=++this.epoch;this.contextId=undefined;this.slot=null;
  try{
   const r=await this.call('start');
   if(!this.active||epoch!==this.epoch)return this.state();
   if(r.status!=='ok')throw Error('请在未战斗的大地图中启动；组队时需为队长。首次使用请刷新游戏。');
  }catch(error){
   if(epoch===this.epoch){this.active=false;this.releasePatrol();}
   throw error;
  }
  this.finishing=false;this.homeIssued=false;
  this.phase=this.formation?'switchFormation':'route';this.index=0;this.scene=0;this.settle=0;this.loadingSince=0;
  this.summary=this.formation?'正在切换封印忍者出战编队':'正在前往木叶训练场';this.schedule(0);return this.state();
 }
 releasePatrol(){
  if(this.profile)this.profile.store.sealedPatrols.delete(this.profile.key);
  this.profile=null;this.token=null;this.waitingResult=false;this.pendingNpc=null;
 }
 async requestFight(npc){
  const {store,key}=this.profile;
  try{store.beginSealedBattle(key,this.day);}
  catch{return {status:'save-failed'};}
  this.fightRequestedAt=this.clock.now();
  this.pendingNpc=npc;
  const response=await this.call('fight',0,npc);
  if(['no-result','gone','failed','unsupported'].includes(response.status))this.cancelBattle();
  return response;
 }
 cancelBattle(){
  this.pendingNpc=null;
  this.profile.store.settleSealedBattle(this.profile.key,this.day,false);
 }
 // The legacy count is the number of END events, never the number of rewards.
 // Consume each armed target once, including a result arriving just before Stop.
 settleResult(result){
  if(!this.pendingNpc || !result || result.npc!==this.pendingNpc || typeof result.win!=='boolean' ||
    !Number.isSafeInteger(result.at) || result.at<this.fightRequestedAt || result.at>this.clock.now())
   return '战斗结算未确认，请核对封印忍者奖励';
  this.pendingNpc=null;this.battles++;
  try{
   this.completed=this.profile.store.settleSealedBattle(this.profile.key,dailyDay(result.at),result.win);
   if(!result.win){this.log('封印忍者：本场战败，未计入领奖次数');return;}
   this.log('封印忍者：本场胜利，今日已领奖 '+this.completed+'/2 次');
  }catch{return '封印忍者领奖记录保存失败，请核对今日进度';}
 }
 // Do not block Stop or start new fights while waiting for an already issued fight.
 async observeStoppedBattle(){
  let state;
  try{state=await this.call('observe');}catch{}
  if(state?.status==='ok' && !state.result && this.clock.now()-this.fightRequestedAt<15*60000){
   this.clock.setTimeout(()=>this.observeStoppedBattle(),2000);
   return;
  }
  const error=this.settleResult(state?.result);
  if(error){this.summary=error;this.log('封印忍者：'+error);}
  try{await this.call('detach');}catch{}
  this.releasePatrol();
 }
 async stop(reason='已停止',outcome=null){
  if(this.waitingResult)return this.state();
  this.finishedAt=this.clock.now();
  this.stopCount=(this.stopCount || 0)+1;
  this.active=false;this.epoch++;this.clock.clearTimeout(this.timer);this.timer=null;this.summary=reason;
  this.outcome=outcome;
  try{
   if(this.token){
    let state;
    if(this.fighting)try{await this.fighting;}catch{}
    try{state=await this.call('stop',0,this.pendingNpc||0);}catch{}
    if(this.pendingNpc && state?.result){
     const error=this.settleResult(state.result);
     if(error){this.outcome=null;this.summary=error;}
    }
    this.log('封印忍者：'+this.summary);
   }
  }
  finally{
   if(--this.stopCount===0){
    if(this.pendingNpc){
     this.waitingResult=true;
     this.clock.setTimeout(()=>this.observeStoppedBattle(),1000);
    }else this.releasePatrol();
   }
  }
  return this.state();
 }
 schedule(delay=1000){if(this.active)this.timer=this.clock.setTimeout(()=>{this.timer=null;this.tick();},delay);}
 finish(){
  if(this.finishing)return;
  this.finishing=true;this.finishDeadline=this.clock.now()+60000;
  this.summary='巡查结束，准备返回木叶村';
 }
 finishPatrol(){
  if(this.completed===2)return this.stop('今日已领奖 2/2 次，已返回木叶村','success');
  const reason=this.battles?'本轮战斗 '+this.battles+' 场':
   this.attempted.size?'已发现封印忍者，未战斗':'未检测到封印忍者，未战斗';
  const skipped=this.skipped.size?'，跳过 '+this.skipped.size+' 处':'';
  return this.stop('未完成，'+reason+skipped+'，今日已领奖 '+this.completed+'/2 次，已返回木叶村','incomplete');
 }
 async returnHome(s,epoch){
  if(s.busy || s.moving || s.target){
   if(this.clock.now()>this.finishDeadline)return this.stop('回村等待超时，已停止');
   this.schedule();return;
  }
  if(s.village)return this.finishPatrol();
  if(this.clock.now()>this.finishDeadline || (this.homeIssued && s.command==='failed'))return this.stop('回村失败，已停止');
  if(!this.homeIssued){
   const r=await this.call('home');if(!this.active || epoch!==this.epoch)return;
   if(!['ok','pending'].includes(r.status))return this.stop('回村失败，已停止');
   this.homeIssued=true;this.phase='finishHome';this.summary='巡查结束，正在返回木叶村';
  }
  this.schedule();
 }
 async tick(){
  if(!this.active)return;const epoch=this.epoch;
  try{
   if(this.phase==='switchFormation'){
    const r=await this.call('formation',this.formation);if(!this.active || epoch!==this.epoch)return;
    if(!['ok','pending'].includes(r.status))return this.stop('出战编队切换失败，已停止。更新后请刷新游戏');
    this.phase=r.status==='pending'?'formation':'route';
    this.deadline=this.clock.now()+15000;
    this.schedule();return;
   }
   const step=ROUTE[this.index];
   const s=await this.call('state',step?.id || 0);if(!this.active||epoch!==this.epoch)return;
   if(s.status==='loading'){
    if(!this.loadingSince)this.loadingSince=this.clock.now()||1;
    if(this.clock.now()-this.loadingSince>15000)return this.stop('地图加载等待超时，已停止');
    this.schedule();return;
   }
   this.loadingSince=0;
   if(s.status!=='ok'){
    if(s.message)this.log('封印忍者状态读取失败：'+s.message);
    return this.stop('游戏状态不可用，已停止');
   }
   if(s.count!==this.battles){
    if(s.count!==this.battles+1 || this.phase!=='battle')return this.stop('封印忍者战斗次数异常，已停止');
    const error=this.settleResult(s.result);
    if(error)return this.stop(error);
   }
   const today=dailyDay(this.clock.now());
   this.completed=this.profile.store.sealedWins(this.profile.key,today);
   if(!step || this.completed===2 || this.battles>=this.limit || today!==this.day)this.finish();
   if(!s.allowed)return this.stop('已离开大地图，已停止');
   if(this.phase==='formation'){
    if(s.command==='failed')return this.stop('出战编队切换失败，已停止');
    if(this.clock.now()>this.deadline)return this.stop('出战编队切换超时，已停止');
    if(s.command!=='ok'){this.schedule();return;}
    this.phase='route';
   }
   if(this.finishing)return this.returnHome(s,epoch);
   if(s.scene!==this.scene){this.scene=s.scene;this.settle=this.clock.now()+4000;}
   if(s.busy || s.moving){
    if(['travel','approach','battle','query'].includes(this.phase)&&this.clock.now()>this.deadline)return this.stop('等待游戏状态超时，已停止');
    this.schedule();return;
   }
   if(this.clock.now()<this.settle){this.schedule();return;}
   const arrived=step.home ? s.village===true : s.scene===step.id;
   if(this.phase==='travel'){
    if(arrived)this.phase='route';
    else if(s.command==='failed'||this.clock.now()>this.deadline){
     await this.call('cancelMove');if(!this.active||epoch!==this.epoch)return;
     if(step.home)return this.stop('回村失败，已停止');
     this.skipped.add(step.id);this.index++;this.phase='route';this.schedule();return;
    }else {this.schedule();return;}
   }
   if(this.phase==='route'){
    if(!arrived){
     const r=await this.call(step.home?'home':'move',step.id);if(!this.active||epoch!==this.epoch)return;
     if(['ok','pending'].includes(r.status)){this.phase='travel';this.deadline=this.clock.now()+10*60000;this.summary=step.home?'正在返回木叶村':'正在寻路前往'+step.name;}
     else if(step.home)return this.stop('回村失败，已停止');
     else {this.skipped.add(step.id);this.index++;}
     this.schedule();return;
    }
    if(step.home){this.index++;this.schedule();return;}
    this.phase='scan';this.summary='正在检查'+step.name;
   }
   if(this.phase!=='battle'&&!arrived){this.phase='route';this.schedule();return;}
   if(this.phase==='query'){
    if(s.command==='failed'||this.clock.now()>this.deadline)return this.stop('地图目标查询失败，已停止');
    if(s.command!=='ok'){this.schedule();return;}
    this.refreshed.add(s.scene);this.phase='scan';
   }
   if(this.phase==='scan'&&!this.refreshed.has(s.scene)){
    const query=await this.call('query');if(!this.active||epoch!==this.epoch)return;
    if(query.status==='ok')this.refreshed.add(s.scene);
    else if(query.status==='pending'){this.phase='query';this.deadline=this.clock.now()+15000;this.schedule();return;}
    else return this.stop('地图目标查询失败，已停止');
   }
   if(this.phase==='battle'){
    if(s.target && s.command!=='failed' && this.clock.now()<this.deadline){this.schedule();return;}
    if(s.target && this.clock.now()>=this.deadline)return this.stop('战斗状态等待超时，已停止');
    if(this.pendingNpc && s.command!=='failed')return this.stop('战斗结算未确认，请核对封印忍者奖励');
    if(this.pendingNpc)this.cancelBattle();
    this.phase='scan';this.settle=this.clock.now()+3000;this.schedule();return;
   }
   if(this.phase==='approach'){
    const n=s.npcs.find(n=>n.id===this.npc);
    if(!n || s.command==='failed' || this.clock.now()>this.deadline){await this.call('cancelMove');this.phase='scan';}
    else if(s.command==='ok'){
     this.fighting=this.requestFight(n.id);
     let r;
     try{r=await this.fighting;}finally{this.fighting=null;}
     if(!this.active||epoch!==this.epoch)return;
     if(r.status==='save-failed')return this.stop('封印忍者进度保存失败，未发起挑战');
     if(r.status==='no-result')return this.stop('无法确认封印忍者胜负，请刷新游戏后重试');
     if(['ok','pending'].includes(r.status)){this.phase='battle';this.deadline=this.clock.now()+15*60000;this.summary='正在挑战封印忍者';}
     else if(this.pendingNpc)return this.stop('封印忍者战斗请求未确认，已停止');
     else this.phase='scan';
     this.schedule();return;
    }else {this.schedule();return;}
   }
   const npc=s.npcs.find(n=>!this.attempted.has(s.scene+':'+n.id));
   if(npc){
    this.npc=npc.id;this.attempted.add(s.scene+':'+npc.id);const r=await this.call('approach',0,npc.id);if(!this.active||epoch!==this.epoch)return;
    if(['ok','pending'].includes(r.status)){this.phase='approach';this.deadline=this.clock.now()+90000;this.summary='正在前往封印忍者';}
    this.schedule();return;
   }
   this.visited.add(s.scene);this.index++;this.phase='route';
   this.schedule();
  }catch(e){if(this.active&&epoch===this.epoch)await this.stop('执行失败，已停止');}
 }
}
module.exports={SealedNinja,ROUTE};
