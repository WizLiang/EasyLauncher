'use strict';
const {randomBytes}=require('crypto');
const titles={autoWar:'忍界大战',autoCross:'跨服忍战',battlefield:'仙界战场',arena:'仙界竞技场'};
// A pending owner prevents next() from advancing without cancelling a running task.
class ActivityPriority {
 constructor(c,ui,live,sleep=()=>new Promise(resolve=>setTimeout(resolve,1000))){
  Object.assign(this,{c,ui,live,sleep,q:c.dailyQueue});
  this.pending=new Map();
  this.foreground=live;
  this.q.priority=this;
 }
 // Only expose a handle for the current run. A delayed click must never stop its successor.
 status(){
  const o=this.owner;
  if(!o?.id)return null;
  return {id:o.id,title:o.title,waiting:o.waiting,stopping:!!o.manualStop,returning:!!o.returning};
 }
 async stopControl(request,stopActivity){
  const o=this.owner,q=this.q;
  const {scope,id,epoch,queued}=request;
  if(!['daily','activity','all'].includes(scope)||id!==(o?.id??null)||epoch!==q.epoch||
     queued!==!!o?.queued||q.stopping||(scope!=='daily'&&(!o?.id||o.manualStop))||
     (scope!=='activity'&&!q.active&&!o?.queued))throw Error('运行状态已变化，请重新选择');
  if(scope!=='daily'){
   o.manualStop=true;
   o.ready=false;
   o.restore=false;
   o.cleanup=stopActivity(o);
   q.add('手动停止'+o.title+'，本轮不再自动触发','stopped');
  }
  if(scope!=='activity'){
   if(o)o.dailyStopped=true;
   await q.stop();
  }
  if(scope!=='daily')await o.cleanup;
  return q.state();
 }
 cancelBattle(){
  const owner=this.owner;
  if(!owner||owner.manualStop||!['组织通灵兽','九尾'].includes(owner.label))return;
  if(owner.label==='九尾'){
   try{this.stopFox?.();}catch{this.c.log?.('九尾停止记录保存失败');}
  }
  owner.cancelled=true;
  if(this.q.active)this.q.stop('已手动停止活动和日常队列');
 }
 stopEscort(){
  if(!this.owner?.escortStarted)return;
  this.owner.cancelled=true;
  if(this.c.escort?.active)this.c.escort.stop('角色已切换，限时押镖停止');
 }
 close(){
  this.closed=true;
  if(this.pending.size)this.choose();
  if(this.q.priority===this){
   if(this.owner&&(this.q.active||this.owner.queued))this.q.stop('限时活动角色已切换，日常已停止');
   this.q.priority=null;
  }
  this.stopEscort();
 }
 async prepare(valid,owner){
  const clicked=new Set();
  let unsettled=0;
  for(let i=0;i<24&&valid();i++){
   if(owner.outcome==='entered')return true;
   const scene=await this.ui.read();
   if(!valid())break;
   if(owner.outcome==='entered')return true;
   if(owner.scene!==scene){
    owner.scene=scene;
    const hint={busy:'等待战斗、组队或切图结束',unknown:'等待 Flash 场景就绪',blocked:'等待游戏界面就绪',trust:'等待退出托管',spring:'等待退出温泉',home:'等待返回木叶'};
    this.lastWait=hint[scene]||'';
    if(this.lastWait)this.c.log?.(owner.label+'：'+this.lastWait);
   }
   if(scene==='unknown'||scene==='blocked'||(scene==='busy'&&owner.label==='押镖')){
    // Closing the spring and travelling home can each cost a loading frame.
    if(++unsettled>=3&&!clicked.has('spring'))return false;
    await this.sleep();
    continue;
   }
   unsettled=0;
   if(scene==='village'||(scene==='ready'&&!clicked.has('spring')))return true;
   if(scene==='escort')return owner.label==='押镖'&&await this.ui.checkEscort?.(valid)==='ongoing'&&valid();
   // Transport can be disabled inside the event map. Only the matching
   // activity can resume there, after a separate map read.
   if(scene==='busy'&&owner.label==='九尾'&&await this.ui.insideFox?.(valid))return valid();
   if(scene==='busy'&&owner.label==='组织通灵兽'&&await this.ui.insideBeast?.(valid))return valid();
   if(['trust','spring','home','exit','leave','stop'].includes(scene)&&!clicked.has(scene)){
    const before={exit:'home',leave:'spring',stop:'trust'}[scene];
    if(before&&!clicked.has(before))return false;
    if(await this.ui.click(scene,valid)){
     clicked.add(scene);
     if(scene==='trust'){owner.restore=true;this.q.add('限时活动优先，正在退出托管');}
    }
   }
   await this.sleep();
  }
  if(valid()&&owner.scene==='spring'){
   this.lastWait=clicked.has('spring')?'已请求退出温泉，尚未确认离开':'未找到可用的温泉关闭按钮，请手动退出温泉';
   this.c.log?.(owner.label+'：'+this.lastWait);
  }
  return false;
 }
 // Polling activities must recheck eligibility after waiting for a boundary.
 claim(label,valid,key,slot){
  if(this.owner){
   const o=this.owner;
   if(o.label!==label||!o.ready||o.manualStop)return false;
   if(o.key!==key||o.slot!==slot){this.finish(label,'idle');return false;}
   return this.live()&&valid();
  }
  this.run(label,valid,async alive=>{
   const owner=this.owner;
   owner.ready=true;
   const deadline=Date.now()+(label==='忍战'?180000:35*60000);
   while(alive()&&valid()&&owner.outcome===undefined&&Date.now()<deadline)await this.sleep();
   owner.ready=false;
   if(owner.outcome==='entered')return this.untilVillage(alive);
   return owner.outcome==='idle';
  },{key,slot}).catch(()=>this.c.log?.(label+'调度异常，请检查当前场景'));
  return false;
 }
 async untilVillage(alive){
  // Never close a battle panel or infer a personal settlement from another field.
  for(let n=0;n<1800&&alive();n++){
   if(this.live()&&await this.ui.read()==='village')return alive()&&this.live();
   await this.sleep();
  }
  if(alive())this.returnTimeout();
  return false;
 }
 returnTimeout(){
  const o=this.owner;
  if(!o)return;
  this.needsVillage=true;
  o.stopReason=o.title+'等待回村超时，请结束活动并返回木叶后重新核对';
  this.q.add(o.stopReason,'stopped');
 }
 observeEntry(label,key,slot){
  // An existing map is not an offer to enter. Reserve the boundary synchronously,
  // without opening an activity, clicking through dialogs or waiting for ranking.
  if(!this.owner){
   this.run(label,()=>true,alive=>this.untilVillage(alive),{key,slot,entered:true})
    .catch(()=>this.c.log?.(label+'进场状态未确认，请检查游戏场景'));
  }
  const owner=this.owner;
  if(!owner||owner.label!==label||owner.key!==key||owner.slot!==slot||owner.manualStop)return false;
  this.finish(label,'entered');
  return owner.outcome==='entered';
 }
 finish(label,outcome){
  if(this.owner?.label===label&&outcome==='cancelled'&&!this.owner.manualStop)this.owner.cancelled=true;
  if(this.owner?.label===label&&this.owner.outcome===undefined){
   this.owner.ready=false;
   this.owner.outcome=outcome;
  }
 }
 // Collect simultaneous eligibility replies before claiming the daily boundary.
 // Losers re-check their own eligibility next tick. Never preempt an admitted action.
 offer(key,valid){
  if(this.pending.has(key))return Promise.resolve(false);
  return new Promise(resolve=>{
   this.pending.set(key,{valid,resolve});
   if(this.pending.size===1)this.offerTimer=setTimeout(()=>this.choose(),2200);
  });
 }
 choose(){
  clearTimeout(this.offerTimer);
  let taken=false;
  for(const key of this.order){
   const item=this.pending.get(key);
   if(!item)continue;
   let selected=false;
   try{selected=!taken&&!this.closed&&!this.owner&&this.live()&&item.valid();}
   catch{selected=false;}
   item.resolve(selected);
   if(selected)taken=true;
  }
  this.pending.clear();
 }
 async run(label,valid,work,{restore=true,key,slot,confirm,entered=false}={}){
  const q=this.q,before=q.epoch,bound=q.profile,running=q.active;
  const pass=this.pass;
  if(pass&&!entered&&key!==pass.key)return false;
  if(!entered&&key&&this.order&&(!this.order.includes(key)||this.owner||!await this.offer(key,valid)))return false;
  // A daily start during the collection window waits at next(). A stop invalidates the offer.
  if((pass&&!entered&&(this.pass!==pass||pass.key!==key))||q.profile!==bound||(q.epoch!==before&&(running||!q.active||q.epoch!==before+1))||
     this.owner||this.closed||!valid()||!this.live()||q.stopping)return false;
  this.lastWait='';
  const title=titles[key]||label;
  const owner=this.owner={label,key,slot,title,waiting:!!q.active,outcome:entered?'entered':undefined,
   id:label==='退出托管'?null:randomBytes(12).toString('hex')};
  this.recovery=null;
  if(key)this.lastTriggered={key,at:Date.now()};
  if(pass)pass.admitted=true;
  const epoch=q.epoch,profile=q.profile;
  const wasRunning=q.active;
  const sameRole=()=>!owner.cancelled&&this.foreground()&&!this.closed&&this.owner===owner&&q.profile===profile&&this.c.hasAuthenticatedPlayer();
  const alive=()=>!owner.manualStop&&sameRole();
  const ready=()=>alive()&&(owner.outcome==='entered'||valid())&&this.live()&&(epoch===q.epoch||owner.dailyStopped)&&!q.stopping;
  const resumableScene=async()=>{
   if(!alive()||!this.live())return null;
   const scene=await this.ui.read();
   return ['ready','village'].includes(scene)&&alive()&&this.live()?scene:null;
  };
  // A skipped or failed admission has not established that the daily queue can run.
  let safe=false;
  try{
   while(ready()&&q.active&&!q.paused)await this.sleep();
   if(owner.dailyStopped&&q.stopping)await q.stopWork;
   if(!ready()||(wasRunning&&!q.active&&!owner.dailyStopped)||
      (confirm&&(wasRunning||label==='组织通灵兽')&&(!await confirm(ready)||!ready()))){
    if(q.paused||owner.queued)safe=!!await resumableScene();
    return false;
   }
   owner.waiting=false;
   const trust=q.services.trusteeship;
   if(Object.values(q.services).some(s=>s!==trust&&(s.active||s.stopCount)))return false;
   if(trust?.active){
    await trust.stop('限时活动优先，暂停进入托管');
    owner.restore=true;
   }
   if(trust?.stopCount||!ready())return false;
   if(!await this.prepare(ready,owner)||!ready()){
    // An escort accepted outside the scheduler owns the map until a verified return.
    // Drop this admission and let the listener recheck eligibility after that.
    if(owner.scene==='escort'&&label!=='押镖'&&alive()&&(q.paused||owner.queued)){
     safe=await this.waitForVillage(owner,alive,'已有押镖任务');
    }
    return false;
   }
   if(owner.id)q.add('开始执行'+title,'running');
   try{safe=await work(alive)&&alive();}
   catch(error){
    if(!pass||owner.escortStarted||!['押镖','组织通灵兽'].includes(label))throw error;
    if(Object.values(q.services).some(s=>s.active||s.stopCount))throw error;
    safe=false;
   }
   if(!safe&&pass&&!owner.escortStarted&&alive()&&!owner.unconfirmed&&!['unknown','entered'].includes(owner.outcome)&&
      ['押镖','组织通灵兽'].includes(label)&&await resumableScene()==='village'){
    safe=true;
    pass.skipped=true;
    q.add(title+'异常，已跳过，请核对游戏结果','skipped');
    return true;
   }
   if(owner.id&&safe&&!pass?.skipped)q.add(title+'已结束','success');
   else if(!safe&&owner.id&&!owner.manualStop&&sameRole())q.add(title+'未确认完成，请检查游戏状态','stopped');
   const restoreTrust=()=>restore&&owner.restore&&!owner.queued&&epoch===q.epoch&&!q.active&&!q.stopping;
   if(safe&&(wasRunning||owner.queued||restoreTrust())){
    // A daily start can arrive while the final map read for trusteeship is in flight.
    safe=false;
    const scene=await resumableScene();
    safe=!!scene;
    if(scene==='village'&&restoreTrust()&&alive()&&this.live()){
     owner.restoring=true;
     q.add('限时活动结束，正在恢复托管');
     await this.c.trusteeship.start();
    }
   }
   return safe;
  }finally{
   if(pass&&!safe&&owner.escortStarted)pass.uncertain=true;
   await this.release(owner,epoch,safe,sameRole);
  }
 }
 async waitForVillage(owner,sameRole,reason=owner.title+'自动操作已停止'){
  // Cancelling automation does not abandon an accepted escort or exit a battle.
  owner.returning=true;
  const waiting=()=>this.q.paused||owner.queued;
  for(let i=0;i<1800&&waiting()&&sameRole()&&this.live();i++){
   const scene=await this.ui.read();
   if(scene==='village')return sameRole()&&this.live();
   if(!['ready','busy','escort'].includes(scene))break;
   if(i===0)this.q.add(reason+'，等待返回木叶后运行日常');
   await this.sleep();
  }
  return false;
 }
 async release(owner,epoch,safe,sameRole){
  const q=this.q;
  if(owner.manualStop){
   safe=false;
   try{
    await owner.cleanup;
    if(owner.unconfirmed){
     owner.stopReason=owner.label==='押镖'?'押镖已停止，请核对在途任务后重新运行':owner.label==='仙界'?
      owner.title+'仍可能自动进场，请核对游戏内「自动进入」和战场状态后重新运行日常':
      owner.title+'进场请求已发送，结果未确认，请检查战场后重新运行日常';
     q.add(owner.stopReason,'stopped');
    }else if((owner.queued||q.paused)&&(owner.queued?.epoch??epoch)===q.epoch){
     safe=await this.waitForVillage(owner,sameRole);
    }
   }catch{this.c.log?.(owner.title+'停止状态未确认');}
  }
  // Release even when stop() or the final role check fails. Never run two queues.
  try{
   if(!safe&&q.active&&(q.paused||owner.unconfirmed)&&epoch===q.epoch)
    await q.stop(owner.stopReason||owner.title+'状态未确认，请核对后继续日常');
  }finally{
   if(this.owner===owner)this.releaseQueue(owner,safe,sameRole);
  }
 }
 releaseQueue(owner,safe,sameRole){
  const q=this.q,queued=owner.queued;
  try{
   if(!queued||q.profile!==queued.profile)return;
   if(!safe||owner.restoring||queued.epoch!==q.epoch||!sameRole()||!this.live()||this.allowDaily?.()===false)
    throw Error(owner.stopReason||'未确认可以开始日常，请检查角色和游戏场景');
   this.owner=null;
   q.start(queued.expectedId,queued.expectedRevision,queued.retry);
  }catch(error){q.summary=error.message;q.add(q.summary,'stopped');}
  finally{if(this.owner===owner)this.owner=null;}
 }
}
module.exports={ActivityPriority};
