'use strict';
const {NinjaQuiz}=require('./ninja-quiz');
const TARGET_SPAWN_WAIT = 3000;
function flashCall(action,data,token){for(const movie of document.querySelectorAll('object,embed'))if(typeof movie.easyWanted==='function'){try{return JSON.parse(movie.easyWanted(action,JSON.stringify(data),token));}catch(_){}}return {status:'unsupported'};}
class Wanted extends NinjaQuiz {
 constructor(...args){super(...args);this.label='通缉任务';this.remaining=null;}
 state(){return {...super.state(),remaining:this.remaining,options:this.options,managerRequired:this.managerRequired};}
 async call(action,data={}){for(const contextId of this.contexts()){
  if(this.contextId!==undefined && this.contextId!==contextId)continue;
  const payload={formation:this.options?.formation || 0,id:this.taskId || 0,soloTeam:this.options?.soloTeam ?? false,...data};const r=await this.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+[action,payload,this.token].map(JSON.stringify).join(',')+')'});
  const v=r.result?.value;if(v && v.status!=='unsupported'){this.contextId=contextId;return v;}
 }return {status:'unsupported'};}
 async start(options={formation:0}){
  if(!options || !Number.isInteger(options.formation) || options.formation<0 || options.formation>8)throw Error('请选择有效的出战编队');
  if(this.stopCount)throw Error('上一项任务正在停止，请稍后重试');if(this.active)return this.state();
  const mode=options.soloTeam===undefined?false:options.soloTeam;
  if(![false,true,'group'].includes(mode))throw Error('请选择有效的组队模式');
  this.options={formation:options.formation,soloTeam:mode};this.active=true;const epoch=++this.epoch;this.token=require('crypto').randomBytes(12).toString('hex');this.contextId=undefined;this.completed=0;this.remaining=null;this.taskId=0;this.managerRequired=false;this.formationReady=!options.formation;this.teamReady=false;
  try{const r=await this.call('start');if(!this.active || epoch!==this.epoch)return this.state();if(!['ok','pending'].includes(r.status))throw Error(r.message || this.label+'不可用，首次使用请刷新游戏');this.phase='initial';this.summary='正在读取'+this.label;this.deadline=this.clock.now()+60000;this.schedule();return this.state();}
  catch(e){if(this.active && epoch===this.epoch)await this.stop('启动失败');throw e;}
 }
 async request(action,phase,summary,epoch,timeout=60000){
  const r=await this.call(action);if(!this.active || epoch!==this.epoch)return;
  if(!['ok','pending'].includes(r.status) && !(action==='receive' && r.status==='failed') &&
    !(action==='navigate' && ['waiting','failed'].includes(r.status)))return this.stop(r.message || summary+'失败，已停止');
  this.phase=phase;this.summary=summary;this.deadline=this.clock.now()+timeout;this.schedule();
 }
 async refresh(next,epoch){this.listNext=next;return this.request('refresh','listing','正在核对通缉任务与剩余次数',epoch);}
 async navigate(s,epoch,retry=false){if(!retry){this.beforeBattles=s.battles;this.walkRetries=0;this.homeRecovered=false;this.battleSeen=false;this.spawnResumeUsed=false;}this.spawnWaitingSince=null;this.progressKey='';this.stillSince=this.clock.now();return this.request('prepareNavigation','preparing',retry?'正在清理旧路线，准备重新出发':'正在等待战后恢复并准备通缉路线',epoch);}
 async recoverRoute(s,epoch,waitingForTarget=false){
  if(this.walkRetries>=2)return this.stop(waitingForTarget?'等待通缉忍者出现超时，重新寻路后仍未找到目标，已停止':'通缉寻路多次未推进，已停止');
  this.walkRetries++;
  this.log((waitingForTarget?'等待通缉忍者出现超时':'通缉路线未推进')+'：地图 '+s.scene+'，位置 '+s.x+','+s.y+'，可行走 '+s.walkable);
  if(this.walkRetries===2 && !this.homeRecovered){this.homeRecovered=true;return this.request('home','recoveryHome','通缉寻路仍未推进，正在回木叶村重新出发',epoch);}
  return this.navigate(s,epoch,true);
 }
 async finish(s,epoch){
  if(s.village && !s.moving){if(s.joined && this.options.soloTeam===true)return this.request('leaveTeam','leaving','正在退出通缉队伍',epoch);await this.call('close');if(this.active && epoch===this.epoch)return this.stop('通缉任务已完成，已返回木叶村');return;}
  return this.request('home','finishHome','通缉任务已完成，正在返回木叶村',epoch);
 }
 async tick(){
  if(!this.active)return;const epoch=this.epoch;
  try{
   const s=await this.call('state');if(!this.active || epoch!==this.epoch)return;
   if(s.status==='loading' && this.clock.now()<=this.deadline){this.schedule();return;}
   if(s.status!=='ok' || s.failed || s.blockedReason)return this.stop(s.failed || s.blockedReason || s.message || '通缉任务状态不可用，已停止');
   if(this.clock.now()>this.deadline)return this.stop(this.summary+'等待超时，已停止');
   if(!Array.isArray(s.tasks) || !Number.isInteger(s.remaining) || s.remaining<0)return this.stop('通缉任务数据无效，已停止');this.remaining=s.remaining;
   if(this.options.soloTeam==='group' && !s.groupReady)return this.stop('无法确认多人队伍状态，请刷新游戏或确认队伍后重试');
   if(this.options.soloTeam===true && this.teamReady && this.phase!=='leaving' && !s.teamReady)return this.stop('单人队伍状态或自动加入设置已变化，已停止');
   if(s.busy){if(this.phase==='travel' && s.engaged && !this.battleSeen){this.battleSeen=true;this.deadline=this.clock.now()+15*60000;}this.schedule();return;}
   if(s.uiBusy){this.schedule();return;}
   if(this.phase==='leaving'){
    if(!s.joined)return this.finish(s,epoch);
    if(s.command==='failed')return this.stop('退出通缉队伍失败，请手动退出');this.schedule();return;
   }
   if(this.phase==='creatingTeam'){
    if(s.command==='failed')return this.stop('创建通缉队伍失败');
    if(s.joined)return this.request('lockTeam','lockingTeam','正在关闭允许他人自动加入',epoch);
    this.schedule();return;
   }
   if(this.phase==='lockingTeam'){
    if(s.command==='failed')return this.stop('关闭自动加入失败');
    if(!s.teamReady){this.schedule();return;}
    this.teamReady=true;this.phase='initial';
   }
   if(this.phase==='preparing'){
    if(s.command==='failed')return this.stop('清理通缉旧路线失败，已停止');
    if(s.walkable===false || s.moving){this.schedule();return;}
    this.stillSince=this.clock.now();return this.request('navigate','travel','正在寻路挑战当前通缉目标',epoch,10*60000);
   }
   if(this.phase==='recoveryHome'){
    if(s.village && !s.moving && s.walkable!==false)return this.navigate(s,epoch,true);
    if(s.command==='failed')return this.stop('通缉寻路恢复回村失败，已停止');this.schedule();return;
   }
   if(this.phase==='finishHome' || this.phase==='managerHome'){
    if(s.village && !s.moving){if(this.phase==='finishHome')return this.finish(s,epoch);return this.request('manager','manager','正在前往通缉任务管理人员',epoch,10*60000);}
    if(s.command==='failed')return this.stop('返回木叶村失败，已停止');this.schedule();return;
   }
   if(this.phase==='manager'){
    const current=s.tasks.find(t=>t.id===this.taskId);if(current && ['active','reward'].includes(current.state)){this.phase='scan';}
    else if(s.managerReady){this.atManager=true;return this.request('receive','receiving','正在管理人员处领取一个通缉任务',epoch);}
    else {if(s.command==='failed')return this.stop('前往通缉管理人员失败，已停止');this.schedule();return;}
   }
   if(this.phase==='initial' || this.phase==='formation' || this.phase==='listing'){
    if(s.command==='failed')return this.stop('读取通缉信息或切换编队失败，已停止');if(s.command!=='ok'){this.schedule();return;}
    if(this.phase==='initial' && this.options.soloTeam===true && !this.teamReady)return this.request('createTeam','creatingTeam','正在创建单人通缉队伍',epoch);
    if(this.phase==='initial' && !this.formationReady)return this.request('formation','formation','正在切换通缉出战编队',epoch);
    if(this.phase==='formation')this.formationReady=true;this.phase=this.phase==='listing'?this.listNext:'scan';
   }
   if(this.phase==='receiving'){
    const current=s.tasks.find(t=>t.id===this.taskId) || s.tasks.find(t=>['active','reward'].includes(t.state));
    if(current && ['active','reward'].includes(current.state)){this.taskId=current.id;this.phase='scan';if(!this.managerRequired)this.log('原地接取通缉任务成功，无需往返管理人员');}
    else if(s.command==='failed'){
     if(this.atManager)return this.stop('管理人员处接取通缉任务失败，已停止');
     this.managerRequired=true;this.log('原地接取未成功，改为回木叶村找管理人员接取');
     if(s.village && !s.moving)return this.request('manager','manager','正在前往通缉任务管理人员',epoch,10*60000);
     return this.request('home','managerHome','正在返回木叶村领取下一任务',epoch);
    }else {this.schedule();return;}
   }
   if(this.phase==='rewarding'){
    if(s.command==='failed')return this.stop('通缉奖励领取失败，已停止');if(s.command!=='ok'){this.schedule();return;}
    this.verifySince=this.clock.now();this.verifyRefreshed=false;return this.refresh('verify',epoch);
   }
   if(this.phase==='travel'){
    const current=s.tasks.find(t=>t.id===this.taskId);
    if((s.battles || 0)>this.beforeBattles || !current || current.state!=='active'){
     this.verifySince=this.clock.now();this.verifyRefreshed=false;return this.refresh('verify',epoch);
    }
    if(s.targetStatus==='waiting'){
     if(this.spawnWaitingSince===null)this.spawnWaitingSince=this.clock.now();
     if(this.clock.now()-this.spawnWaitingSince>=TARGET_SPAWN_WAIT)return this.recoverRoute(s,epoch,true);
     this.summary='已到达目标地图，正在等待通缉忍者出现';
     this.schedule();return;
    }
    if(s.targetStatus==='ready' && (this.spawnWaitingSince!==null || s.command==='waiting')){
     if(s.walkable===false){this.schedule();return;}
     if(this.spawnResumeUsed)return this.recoverRoute(s,epoch);
     this.spawnResumeUsed=true;
     return this.navigate(s,epoch,true);
    }
    this.spawnWaitingSince=null;
    if(s.command==='failed'){
     if(s.targetStatus==='ready')return this.recoverRoute(s,epoch);
     return this.stop('通缉寻路或战斗未能继续，已停止');
    }
    const key=s.scene+':'+s.x+':'+s.y;if(s.moving || key!==this.progressKey){this.progressKey=key;this.stillSince=this.clock.now();}
    else if(!s.engaged && this.clock.now()-this.stillSince>=20000)return this.recoverRoute(s,epoch);
    this.schedule();return;
   }
   if(this.phase==='verify'){
    const current=s.tasks.find(t=>t.id===this.taskId);
    if(!current || ['available','other'].includes(current.state)){this.completed++;this.log('已完成 '+this.completed+' 个通缉任务');this.taskId=0;this.phase='scan';}
    else if(current.state==='reward'){return this.request('reward','rewarding','正在领取当前通缉任务奖励',epoch);}
    else if(current.state==='failed')return this.stop('通缉任务已失败，请手动处理后重试');
    else {if(!this.verifyRefreshed && this.clock.now()-this.verifySince>=5000){this.verifyRefreshed=true;return this.refresh('verify',epoch);}this.summary='正在等待服务器确认当前通缉任务完成';this.schedule();return;}
   }
   if(this.phase==='scan'){
    const pending=s.tasks.filter(t=>['active','reward'].includes(t.state)).sort((a,b)=>(b.state==='reward'?1:0)-(a.state==='reward'?1:0) || b.id-a.id);
    if(pending.length){const current=pending[0];this.taskId=current.id;if(current.state==='reward')return this.request('reward','rewarding','正在领取当前通缉任务奖励',epoch);return this.navigate(s,epoch);}
    if(s.tasks.some(t=>t.state==='failed'))return this.stop('有失败的通缉任务，请手动处理后重试');
    if(s.remaining===0)return this.finish(s,epoch);
    const available=s.tasks.filter(t=>t.state==='available' && !t.cost && t.level<=s.level).sort((a,b)=>b.id-a.id)[0];
    if(!available)return this.stop('未找到可免费领取的通缉任务，已停止');this.taskId=available.id;
    if(this.managerRequired && !s.managerReady){if(s.village && !s.moving)return this.request('manager','manager','正在前往通缉任务管理人员',epoch,10*60000);return this.request('home','managerHome','正在返回木叶村领取下一任务',epoch);}
    this.atManager=!!s.managerReady;return this.request('receive','receiving','正在领取一个通缉任务',epoch);
   }
   this.schedule();
  }catch(e){if(this.active && epoch===this.epoch)await this.stop('通缉任务执行失败，已停止');}
 }
}
module.exports={Wanted};
