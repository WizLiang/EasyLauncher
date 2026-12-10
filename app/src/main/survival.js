'use strict';
const {NinjaQuiz}=require('./ninja-quiz');
const catalog=require('../shared/daily-tasks');
function flashCall(action,value,token){for(const movie of document.querySelectorAll('object,embed'))if(typeof movie.easySurvival==='function'){try{return JSON.parse(movie.easySurvival(action,value,token));}catch(_){}}return {status:'unsupported'};}
class Survival extends NinjaQuiz {
 constructor(...args){super(...args);this.label='生存演习';}
 state(){return {...super.state(),options:this.options,score:this.score,maxScore:this.maxScore};}
 async call(action,value=0){
  for(const contextId of this.contexts()){
   if(this.contextId!==undefined && this.contextId!==contextId)continue;
   const r=await this.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+[action,value,this.token].map(JSON.stringify).join(',')+')'});
   const v=r.result?.value;if(v && v.status!=='unsupported'){this.contextId=contextId;return v;}
  }return {status:'unsupported'};
 }
 async start(options={difficulty:2}){
  if(!options || ![1,2,3].includes(options.difficulty))throw Error('请选择有效的演习难度');
  if(this.stopCount)throw Error('上一项任务正在停止，请稍后重试');if(this.active)return this.state();
  this.options=catalog.normalize('survival',options);this.active=true;const epoch=++this.epoch;this.token=require('crypto').randomBytes(12).toString('hex');this.contextId=undefined;this.completed=0;this.didReset=false;this.score=null;this.maxScore=null;
  try{const r=await this.call('start');if(!this.active || epoch!==this.epoch)return this.state();if(r.status!=='ok')throw Error(r.message || '生存演习不可用，首次使用请刷新游戏');this.phase='opening';this.summary='正在打开生存演习';this.deadline=this.clock.now()+60000;this.schedule();return this.state();}
  catch(e){if(this.active && epoch===this.epoch)await this.stop('启动失败');throw e;}
 }
 async perform(action,value,next,summary,epoch){
  const r=await this.call(action,value);if(!this.active || epoch!==this.epoch)return;
  if(!['ok','pending'].includes(r.status))return this.stop(r.message || summary+'失败，已停止');
  this.phase='wait';this.nextPhase=next;this.summary=summary;this.deadline=this.clock.now()+60000;this.schedule();
 }
 async tick(){
  if(!this.active)return;const epoch=this.epoch;
  try{
   const s=await this.call('state',this.options.avoid.length ? 1 : 0);if(!this.active || epoch!==this.epoch)return;
   if(s.status!=='ok')return this.stop(s.message || '生存演习状态不可用，已停止');
   this.completed=s.completed||0;this.score=s.score;this.maxScore=s.maxScore;
   if(s.failed)return this.stop(s.failed);
   if(this.clock.now()>this.deadline)return this.stop('生存演习响应超时，已停止');
   if(this.phase==='closing'){if(s.closed)return this.stop('生存演习已完成');this.schedule();return;}
   if(this.phase==='battle'){
    if(!s.busy && s.completed>this.beforeBattle)return this.perform('refresh',this.difficulty,'round','正在刷新演习积分和次数',epoch);
    if(s.command==='failed')return this.stop('战斗请求失败，已停止');this.schedule();return;
   }
   if(s.busy){this.schedule();return;}
   if(this.phase==='wait'){
    if(s.command==='failed')return this.stop('生存演习操作失败，已停止');
    if(s.command!=='ok'){this.schedule();return;}this.phase=this.nextPhase;
   }
   if(!s.ready){this.schedule();return;}
   if(this.phase==='opening'){this.phase='round';this.difficulty=s.difficulty;}
   if(this.phase==='unlocking'){
    if(s.choices.find(c=>c.id===3)?.locked){this.schedule();return;}this.phase='choose';
   }
   if(this.phase==='choose'){
    this.difficulty=this.options.difficulty;let choice=s.choices.find(c=>c.id===this.difficulty);
    if(this.difficulty===3 && choice?.locked){
     const r=await this.call('unlock');if(!this.active || epoch!==this.epoch)return;
     if(r.status==='no-scroll'){this.difficulty=2;choice=s.choices.find(c=>c.id===2);this.log('极限之卷不足，改用精英难度');}
     else if(['ok','pending'].includes(r.status)){this.phase='wait';this.nextPhase='unlocking';this.summary='正在使用极限之卷解锁难度';this.deadline=this.clock.now()+60000;this.schedule();return;}
     else return this.stop('极限难度解锁失败，已停止');
    }
    if(!choice || choice.locked)return this.stop('所选生存演习难度尚未开放，已停止');
    return this.perform('select',this.difficulty,'round','正在切换演习难度',epoch);
   }
   if(this.phase==='afterClaim'){
    if(s.rewardPending){this.summary='正在确认演习奖励弹窗';this.schedule();return;}
    if(s.claimable)return this.stop('奖励领取未确认，已停止');
    if(!this.didReset && s.resets>0){this.didReset=true;return this.perform('reset',0,'choose','正在重置生存演习',epoch);}
    const r=await this.call('close');if(!this.active || epoch!==this.epoch)return;if(r.status!=='ok')return this.stop('关闭生存演习失败，已停止');this.phase='closing';this.summary='正在关闭生存演习';this.deadline=this.clock.now()+10000;this.schedule();return;
   }
   if(this.phase==='round'){
    if(!Number.isFinite(s.score) || !Number.isFinite(s.maxScore) || s.maxScore<=0 || !Array.isArray(s.stages))return this.stop('演习积分数据未准备好，已停止');
    const rankDirection=this.options.order==='low-first'?1:-1;
    const stages=s.stages.filter(row=>row.open && row.remaining>0).sort((a,b)=>rankDirection*(a.rank-b.rank) || b.score-a.score || b.id-a.id);
    if(s.score>=s.maxScore || !stages.length){
     if(s.claimable)return this.perform('claim',0,'afterClaim','正在领取演习奖励',epoch);
     this.phase='afterClaim';this.deadline=this.clock.now()+60000;this.schedule();return;
    }
    if(s.carry<4)return this.stop('请先在生存演习中携带至少4名忍者，再启动任务');
    if(s.dead>=s.carry)return this.stop('携带忍者已全部阵亡，已停止');
    let candidates=stages;
    // Preserve higher-priority avoidance even when a lower-priority opponent must be fought.
    for(const name of this.options.avoid){
     const withoutOpponent=candidates.filter(row=>!row.opponents?.includes(name));
     if(withoutOpponent.length)candidates=withoutOpponent;
    }
    const stage=candidates[0];
    if(stage.opponents?.some(name=>this.options.avoid.includes(name)))this.log('其余关卡已打完，积分不足，按避让优先级选择关卡');
    this.beforeBattle=s.completed;const r=await this.call('fight',stage.id);if(!this.active || epoch!==this.epoch)return;
    if(!['ok','pending'].includes(r.status))return this.stop('演习战斗未能启动，已停止');
    this.phase='battle';this.summary='正在挑战生存演习 '+({5:'SS',4:'S',3:'A',2:'B',1:'C'}[stage.rank] || '关卡')+'（积分 '+s.score+'/'+s.maxScore+'）';this.deadline=this.clock.now()+15*60000;
   }
   this.schedule();
  }catch(e){if(this.active && epoch===this.epoch)await this.stop('生存演习执行失败，已停止');}
 }
}
module.exports={Survival};
