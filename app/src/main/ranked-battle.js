'use strict';
const {NinjaQuiz}=require('./ninja-quiz');
const {normalize}=require('../shared/daily-tasks');
const COMPLETED='排位战次数已用完';
const CUSTOM_COMPLETED='已完成指定场数的排位战';
function flashCall(action,value,token){for(const movie of document.querySelectorAll('object,embed'))if(typeof movie.easyRankedBattle==='function'){try{return JSON.parse(movie.easyRankedBattle(action,value,token));}catch(_){}}return {status:'unsupported'};}
class RankedBattle extends NinjaQuiz {
 constructor(...args){super(...args);this.label='排位战';this.remaining=null;}
 state(){return {...super.state(),remaining:this.remaining};}
 async call(action,value=0){for(const contextId of this.contexts()){
  if(this.contextId!==undefined && this.contextId!==contextId)continue;
  const r=await this.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+[action,value,this.token].map(JSON.stringify).join(',')+')'});
  const v=r.result?.value;if(v && v.status!=='unsupported'){this.contextId=contextId;return v;}
 }return {status:'unsupported'};}
 async start(options){
  if(this.stopCount)throw Error('上一项任务正在停止，请稍后重试');if(this.active)return this.state();
  this.options=normalize('ranked-battle',options);
  this.active=true;const epoch=++this.epoch;this.token=require('crypto').randomBytes(12).toString('hex');this.contextId=undefined;this.completed=0;this.remaining=null;this.previousRemaining=null;
  try{const r=await this.call('start');if(!this.active || epoch!==this.epoch)return this.state();if(r.status!=='ok')throw Error(r.message || '排位战不可用，首次使用请刷新游戏');this.phase='opening';this.summary='正在打开排位战';this.deadline=this.clock.now()+60000;this.schedule();return this.state();}
  catch(e){if(this.active && epoch===this.epoch)await this.stop('启动失败');throw e;}
 }
 async refresh(epoch){const r=await this.call('refresh');if(!this.active || epoch!==this.epoch)return;if(r.status!=='ok')return this.stop('排位战次数读取失败，已停止');this.phase='list';this.summary='正在读取剩余次数和对手';this.deadline=this.clock.now()+60000;this.schedule();}
 async tick(){
  if(!this.active)return;const epoch=this.epoch;
  try{
   const s=await this.call('state');if(!this.active || epoch!==this.epoch)return;
   if(s.status!=='ok' || s.failed)return this.stop(s.failed || s.message || '排位战状态不可用，已停止');this.completed=s.completed||0;
   if(this.clock.now()>this.deadline)return this.stop('排位战响应超时，已停止');
   if(this.phase==='closing'){if(s.closed)return this.stop(this.finishReason);this.schedule();return;}
   if(this.phase==='battle'){if(!this.battleSeen && s.engaged){this.battleSeen=true;this.deadline=this.clock.now()+15*60000;}if(!s.busy && s.completed>this.beforeBattle)return this.refresh(epoch);this.schedule();return;}
   if(s.busy || !s.ready){this.schedule();return;}
   if(this.phase==='opening')return this.refresh(epoch);
   if(!s.fresh){this.schedule();return;}
   if(!Number.isInteger(s.remaining) || s.remaining<0)return this.stop('排位战剩余次数无效，已停止');this.remaining=s.remaining;
   if(s.remaining===0 || (this.options.attemptMode==='custom' && this.completed>=this.options.attemptCount)){
    const r=await this.call('close');if(!this.active || epoch!==this.epoch)return;
    if(r.status!=='ok')return this.stop('关闭排位战失败，已停止');
    this.finishReason=s.remaining===0?COMPLETED:CUSTOM_COMPLETED;
    this.phase='closing';this.summary=this.finishReason+'，正在关闭排位战';this.deadline=this.clock.now()+10000;this.schedule();return;
   }
   if(this.previousRemaining!==null && s.remaining>=this.previousRemaining)return this.stop('排位战次数未变化，已停止');
   const rivals=(s.rivals||[]).filter(x=>Number.isInteger(x.rank)&&x.rank>0&&Number.isFinite(x.power)&&x.power>0);
   if(!rivals.length)return this.stop('没有可挑战的排位战对手，已停止');
   const target=this.options.opponent==='random'
    ? rivals[Math.floor(Math.random()*rivals.length)]
    : rivals.reduce((lowest,rival)=>rival.power<lowest.power?rival:lowest);
   this.previousRemaining=s.remaining;this.beforeBattle=s.completed;const r=await this.call('fight',target.rank);if(!this.active || epoch!==this.epoch)return;
   if(r.status!=='ok')return this.stop(r.message || '排位战挑战失败，已停止');this.phase='battle';this.battleSeen=false;this.summary='正在挑战排位 '+target.rank+'（战力 '+target.power+'）';this.deadline=this.clock.now()+60000;this.schedule();
  }catch(e){if(this.active && epoch===this.epoch)await this.stop('排位战执行失败，已停止');}
 }
}
module.exports={RankedBattle,COMPLETED,CUSTOM_COMPLETED};
