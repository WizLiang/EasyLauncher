'use strict';
const DUNGEONS = Object.freeze(['桥上的决战','追击我爱罗','音之五人众','上忍试炼','晓组织降临','蛇之诞生','痛苦轮回','兄弟诀别','五影会谈']);
const CLOSED = '组队副本当前未开放，已跳过';
const ROUNDS_DONE = '组队副本已完成指定场次';
function options(value = {}) {
 if (!value || typeof value !== 'object' || !DUNGEONS.includes(value.dungeon) || ![1,2,3].includes(value.difficulty) || !Number.isInteger(value.formation) || value.formation < 0 || value.formation > 8) throw Error('请选择有效的编队、副本和难度');
 const rounds=value.rounds===undefined?0:value.rounds;
 if(!Number.isInteger(rounds) || rounds<0 || rounds>10)throw Error('组队副本场次无效');
 return {dungeon:value.dungeon,difficulty:value.difficulty,formation:value.formation,rounds};
}
function abundanceOptions(value = {}) {
 if(!value || !Number.isInteger(value.formation) || value.formation<0 || value.formation>8)throw Error('请选择有效的出战编队');
 return {formation:value.formation,dungeon:'赏金试炼',difficulty:1,task:'abundance'};
}
function flashCall(action, value, token) {
 for (const movie of document.querySelectorAll('object,embed')) if (typeof movie.easyTeamDungeon === 'function') {
  try {return JSON.parse(movie.easyTeamDungeon(action,JSON.stringify(value),token));} catch (_) {}
 }
 return {status:'unsupported'};
}
class TeamDungeon {
 constructor(api, contexts, log, clock = {now:Date.now,setTimeout,clearTimeout}, kind='team') {Object.assign(this,{api,contexts,log,clock,kind});this.active=false;this.epoch=0;this.summary='未启动';this.completed=0;this.remaining=null;}
 get label(){return this.kind==='abundance'?'丰饶之间刷铜币':'组队副本';}
 get fixedRounds(){return this.kind==='team' && this.options?.rounds>0;}
 get finishedReason(){return this.fixedRounds?ROUNDS_DONE:'奖励次数已用完';}
 rewardQuotas(s) {
  if(this.fixedRounds)return null;
  if(this.kind==='team')return [s.today,s.week,s.friendship ?? 0];
  if(this.kind==='befall')return [s.week,s.guildTimes];
  return null;
 }
 state() {return {active:this.active,stopping:!!this.stopCount,summary:this.summary,completed:this.completed,remaining:this.remaining,options:this.options};}
 async call(action) {
  const value=this.options || {};
  const checksActivity=this.kind==='team' && ['start','list','formation','enter'].includes(action);
  const payload=checksActivity?{...value,fallbackActivityClosed:new Date(this.clock.now()+8*3600000).getUTCHours()<8}:value;
  for (const contextId of this.contexts()) {
   if (this.contextId !== undefined && this.contextId !== contextId) continue;
   const r=await this.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+[action,payload,this.token].map(JSON.stringify).join(',')+')'});
   const v=r.result?.value;if(v && v.status!=='unsupported'){this.contextId=contextId;return v;}
  }
  return {status:'unsupported'};
 }
 async start(value) {
  if(this.stopCount)throw Error('上一项任务正在停止，请稍后重试');
  if(this.active)return this.state();
  this.options=this.prepareOptions?this.prepareOptions(value):this.kind==='abundance'?abundanceOptions(value):options(value);
  this.rewardedAt=undefined;this.completed=0;this.active=true;const epoch=++this.epoch;this.token=require('crypto').randomBytes(12).toString('hex');this.contextId=undefined;
  try {
   const r=await this.call('start');
   if(!this.active || epoch!==this.epoch)return this.state();
   if(r.status==='closed'){this.active=false;this.token=null;this.summary=CLOSED;this.completed=0;this.remaining=null;return this.state();}
   if(r.status!=='ok')throw Error(r.message || '请在未战斗的大地图中启动，首次使用请刷新游戏');
   this.completed=0;this.remaining=null;this.previousRemaining=null;this.previousQuotas=null;this.rewardRefreshRetried=false;this.formationReady=!this.options.formation;this.summary='正在读取'+this.label;this.phase='list';this.deadline=this.clock.now()+30000;this.schedule(0);return this.state();
  } catch(e) {if(epoch===this.epoch){this.log(this.label+'启动错误：'+e.message);await this.stop('启动失败');}throw e;}
 }
 async stop(reason='已停止') {
  this.finishedAt=this.clock.now();
  this.stopCount=(this.stopCount || 0)+1;
  this.active=false;this.epoch++;this.clock.clearTimeout(this.timer);this.timer=null;this.summary=reason;
  try{if(this.token){try{await this.call('stop');}catch(_){}this.log(this.label+'：'+reason);}}
  finally{this.stopCount--;}
  return this.state();
 }
 schedule(delay=1000) {if(this.active)this.timer=this.clock.setTimeout(()=>{this.timer=null;this.tick();},delay);}
 async tick() {
  if(!this.active)return;const epoch=this.epoch;
  try {
   if(this.phase==='cooldown'){
    if(this.clock.now()<this.cooldownUntil){this.schedule();return;}
    const r=await this.call('list');if(!this.active || epoch!==this.epoch)return;
    if(!['ok','pending'].includes(r.status))return this.stop('刷新试炼信息失败');
    this.phase='list';this.previousRemaining=null;this.deadline=this.clock.now()+30000;
   }
   const s=await this.call('state');if(!this.active || epoch!==this.epoch)return;
   if(s.status!=='ok')return this.stop(s.message || '游戏状态不可用，已停止');
   if(s.failed)return this.stop(s.failed);
   if(this.clock.now()>this.deadline){
    this.log(this.label+'等待超时：'+JSON.stringify({phase:this.phase,loadingPlugin:!!s.loadingPlugin,command:s.command,available:s.available,engaged:s.engaged,rewardSeen:s.rewardSeen,rewardClicked:s.rewardClicked,today:s.today,week:s.week,friendship:s.friendship,friendStatus:s.friendStatus}));
    if(this.kind==='team' && this.phase==='list' && s.command==='ok' && s.today===0 && s.friendship>0 && s.friendStatus==='pending')return this.stop('无法确认当前队伍的友情奖励资格');
    const stage=s.loadingPlugin?'加载副本模块':this.phase==='closing'?'关闭'+this.label+'页面':this.phase==='list'?'读取副本列表':this.phase==='formation'?'切换出战编队':this.phase==='enter'?'进入副本':'副本战斗或领奖';
    return this.stop(stage+'等待超时，已停止');
   }
   if(this.phase==='list') {
    if(s.command==='failed')return this.stop('读取副本信息失败，已停止');
    if(s.command==='ok') {
     if(s.unavailableReason)return this.stop(s.unavailableReason);
     const friendship=s.friendship ?? 0;
     const quotas=this.rewardQuotas(s);
     this.remaining=this.fixedRounds ? Math.max(0,this.options.rounds-this.completed) : this.kind==='team' ? Math.max(0,s.today)+(s.friendStatus==='eligible'?friendship:0) : Math.max(0,Math.min(s.today,s.week));
     if(quotas){
      const previous=this.previousQuotas;
      if(previous && !quotas.some((count,i)=>count<previous[i])){
       if(this.rewardRefreshRetried)return this.stop('奖励次数未减少，已停止，请检查本次领奖结果');
       this.rewardRefreshRetried=true;
       const r=await this.call('list');if(!this.active || epoch!==this.epoch)return;
       if(r.status==='closed')return this.stop(CLOSED);
       if(!['ok','pending'].includes(r.status))return this.stop('刷新奖励次数失败，已停止');
       this.summary='正在重新检查奖励次数';this.schedule();return;
      }
      this.previousQuotas=null;
     }
     if(this.kind==='team' && !this.fixedRounds){
      if(friendship>0 && s.friendStatus==='pending'){
       this.summary='正在确认当前队伍的友情奖励资格';this.schedule();return;
      }
      if(this.remaining===0 && friendship>0 && s.friendStatus!=='ineligible')return this.stop('无法确认当前队伍的友情奖励资格');
     }
     if(this.remaining===0){
      const r=await this.call('closePanel');if(!this.active || epoch!==this.epoch)return;
      if(r.status==='ok')return this.stop(this.finishedReason);
      if(r.status!=='pending')return this.stop(this.finishedReason+'，副本页面未能自动关闭');
      this.phase='closing';this.summary=this.finishedReason+'，正在关闭'+this.label+'页面';this.deadline=this.clock.now()+5000;this.schedule();return;
     }
     if(!quotas && this.previousRemaining!==null && this.remaining>=this.previousRemaining)return this.stop('奖励次数未减少，已停止，请检查本次领奖结果');
     if(!s.available)return this.stop('所选副本或难度尚未开放');
     if(s.blockedReason)return this.stop(s.blockedReason);
     if(s.cooldown>0){this.phase='cooldown';this.cooldownUntil=this.clock.now()+s.cooldown*1000;this.summary='试炼冷却中，等待后继续';this.schedule();return;}
     const next=this.formationReady ? 'enter' : 'formation';
     if(next==='enter')this.previousQuotas=quotas;
     if(!quotas)this.previousRemaining=this.remaining;
     const r=await this.call(next);if(!this.active || epoch!==this.epoch)return;
     if(r.status==='closed')return this.stop(CLOSED);
     if(!['ok','pending'].includes(r.status))return this.stop(r.message || '无法进入所选副本');
     this.phase=next;this.summary=next==='formation'?'正在切换出战编队':'正在进入'+this.options.dungeon;this.deadline=this.clock.now()+30000;
    }
   } else if(this.phase==='closing') {
    if(s.panelClosed)return this.stop(this.finishedReason);
   } else if(this.phase==='formation') {
    if(s.command==='failed')return this.stop('出战编队切换失败，已停止');
    if(s.command==='ok') {
     this.formationReady=true;
     this.previousQuotas=this.rewardQuotas(s);
     const r=await this.call('enter');if(!this.active || epoch!==this.epoch)return;
     if(r.status==='closed')return this.stop(CLOSED);
     if(!['ok','pending'].includes(r.status))return this.stop(r.message || '进入副本失败');
     this.phase='enter';this.summary='正在进入'+this.options.dungeon;this.deadline=this.clock.now()+30000;
    }
   } else if(this.phase==='enter' || this.phase==='battle') {
    if(this.phase==='enter' && s.command==='failed')return this.stop('进入副本失败，已停止');
    if(s.rewardDone) {
     this.completed++;
     if(this.fixedRounds && this.completed===this.options.rounds)this.rewardedAt=this.clock.now();
     this.rewardRefreshRetried=false;this.summary=this.fixedRounds?'组队副本已完成 '+this.completed+'/'+this.options.rounds+' 场':'已完成 '+this.completed+' 次，正在更新奖励次数';
     const r=await this.call('list');if(!this.active || epoch!==this.epoch)return;
     if(r.status==='closed')return this.stop(CLOSED);
     if(!['ok','pending'].includes(r.status))return this.stop('刷新奖励次数失败，已停止');
     this.phase='list';this.deadline=this.clock.now()+30000;
    } else if(s.engaged && this.phase==='enter') {this.phase='battle';this.summary='正在挑战'+this.options.dungeon+(this.kind==='abundance'?'（简单）':'');this.deadline=this.clock.now()+20*60000;}
   }
   this.schedule();
  } catch(e) {if(this.active && epoch===this.epoch){this.log(this.label+'执行失败：'+e.message);await this.stop('执行失败，已停止');}}
 }
}
class Abundance extends TeamDungeon {constructor(api,contexts,log,clock){super(api,contexts,log,clock,'abundance');}}
module.exports={TeamDungeon,Abundance,DUNGEONS,options,abundanceOptions,CLOSED,ROUNDS_DONE};
