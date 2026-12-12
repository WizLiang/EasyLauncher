'use strict';
function flashCall(action,token){
 for(const movie of document.querySelectorAll('object,embed'))if(typeof movie.easyNinjaQuiz==='function'){
  try{return JSON.parse(movie.easyNinjaQuiz(action,token));}catch(_){}
 }
 return {status:'unsupported'};
}
class NinjaQuiz {
 constructor(api,contexts,log,clock={now:Date.now,setTimeout,clearTimeout}){Object.assign(this,{api,contexts,log,clock});this.active=false;this.epoch=0;this.completed=0;this.summary='未启动';}
 state(){return {active:this.active,stopping:!!this.stopCount,completed:this.completed,summary:this.summary};}
 async call(action){
  for(const contextId of this.contexts()){
   if(this.contextId!==undefined && this.contextId!==contextId)continue;
   const r=await this.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+[action,this.token].map(JSON.stringify).join(',')+')'});
   const v=r.result?.value;if(v && v.status!=='unsupported'){this.contextId=contextId;return v;}
  }return {status:'unsupported'};
 }
 async start(){
  if(this.stopCount)throw Error('上一项任务正在停止，请稍后重试');if(this.active)return this.state();
  this.active=true;const epoch=++this.epoch;this.token=require('crypto').randomBytes(12).toString('hex');this.contextId=undefined;this.completed=0;
  try{
   const r=await this.call('start');if(!this.active || epoch!==this.epoch)return this.state();
   if(r.status!=='ok')throw Error(r.message || '忍者测验不可用，首次使用请刷新游戏');
   this.summary='正在打开忍者测验';this.deadline=this.clock.now()+60000;this.progress='';this.schedule();return this.state();
  }catch(e){if(this.active && epoch===this.epoch)await this.stop('启动失败');throw e;}
 }
 schedule(){if(this.active)this.timer=this.clock.setTimeout(()=>{this.timer=null;this.tick();},1000);}
 async tick(){
  if(!this.active)return;const epoch=this.epoch;
  try{
   const r=await this.call('state');if(!this.active || epoch!==this.epoch)return;
   if(r.status==='done'){this.completed=r.completed;return this.stop('忍者测验已完成');}
   if(r.status!=='ok')return this.stop(r.message || '测验状态不可用，已停止');
   this.completed=r.completed || 0;
   const progress=r.phase+':'+this.completed;if(progress!==this.progress){this.progress=progress;this.deadline=this.clock.now()+60000;}
   if(this.clock.now()>this.deadline)return this.stop('测验响应超时，已停止');
   this.summary=({opening:'正在打开忍者测验',answer:'正在答题（固定选择第一项）',reward:'正在领取测验奖励',closing:'正在关闭测验窗口'})[r.phase] || '正在忍者测验';this.schedule();
  }catch(e){if(this.active && epoch===this.epoch)await this.stop('测验执行失败，已停止');}
 }
 async stop(reason='已停止'){
  this.finishedAt=this.clock.now();
  this.stopCount=(this.stopCount||0)+1;this.active=false;this.epoch++;this.clock.clearTimeout(this.timer);this.timer=null;this.summary=reason;
  try{if(this.token){try{await this.call('stop');}catch(_){}this.log((this.label || '忍者测验')+'：'+reason);}}finally{this.stopCount--;}
  return this.state();
 }
}
module.exports={NinjaQuiz};
