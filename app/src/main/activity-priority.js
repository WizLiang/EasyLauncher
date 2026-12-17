'use strict';
// A pending owner prevents next() from advancing without cancelling a running task.
class ActivityPriority {
 constructor(c,ui,live,sleep=()=>new Promise(resolve=>setTimeout(resolve,1000))){
  Object.assign(this,{c,ui,live,sleep,q:c.dailyQueue});
  this.foreground=live;
  this.q.priority=this;
 }
 cancelBattle(){
  const owner=this.owner;
  if(!owner||!['组织通灵兽','九尾'].includes(owner.label))return;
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
  if(this.q.priority===this){
   if(this.owner&&this.q.active)this.q.stop('限时活动角色已切换，日常已停止');
   this.q.priority=null;
  }
  this.stopEscort();
 }
 async prepare(valid,owner){
  const clicked=new Set();
  for(let i=0;i<24&&valid();i++){
   const scene=await this.ui.read();
   if(!valid())break;
   if(scene==='ready'||scene==='village')return true;
   // Transport can be disabled inside the event map. Only the matching
   // manually started fox job can resume there, after a separate map read.
   if(scene==='busy'&&owner.label==='九尾'&&await this.ui.insideFox?.(valid))return valid();
   if(['trust','spring','home','exit','leave','stop'].includes(scene)&&!clicked.has(scene)){
    const before={exit:'home',leave:'spring',stop:'trust'}[scene];
    if(before&&!clicked.has(before))return false;
    if(await this.ui.click(scene,valid)){
     clicked.add(scene);
     if(scene==='trust')owner.restore=true;
    }
   }
   await this.sleep();
  }
  return false;
 }
 // Polling activities must recheck eligibility after waiting for a boundary.
 claim(label,valid){
  if(this.owner)return this.owner.label===label&&this.owner.ready===true&&this.live()&&valid();
  this.run(label,valid,async alive=>{
   const owner=this.owner;
   owner.ready=true;
   const deadline=Date.now()+(label==='忍战'?180000:35*60000);
   while(alive()&&valid()&&owner.outcome===undefined&&Date.now()<deadline)await this.sleep();
   owner.ready=false;
   if(owner.outcome==='entered'){
    // Never close a battle panel or infer a personal settlement from another field.
    while(alive()){
     if(this.live()&&await this.ui.read()==='village')return true;
     await this.sleep();
    }
    return false;
   }
   return owner.outcome==='idle';
  }).catch(()=>this.c.log?.(label+'调度异常，请检查当前场景'));
  return false;
 }
 finish(label,outcome){
  if(this.owner?.label===label&&outcome==='cancelled')this.owner.cancelled=true;
  if(this.owner?.label===label&&this.owner.outcome===undefined){
   this.owner.ready=false;
   this.owner.outcome=outcome;
  }
 }
 async run(label,valid,work,restore=true){
  const q=this.q;
  if(this.owner||this.closed||!valid()||!this.live()||q.stopping)return false;
  const owner=this.owner={label};
  const epoch=q.epoch,profile=q.profile;
  const wasRunning=q.active;
  const alive=()=>!owner.cancelled&&this.foreground()&&!this.closed&&this.owner===owner&&q.profile===profile&&this.c.hasAuthenticatedPlayer();
  const ready=()=>alive()&&valid()&&this.live()&&epoch===q.epoch&&!q.stopping;
  let safe=true;
  try{
   while(ready()&&q.active&&!q.paused)await this.sleep();
   if(!alive()){safe=false;return false;}
   if(!ready()||(wasRunning&&!q.active))return false;
   safe=false;
   const trust=q.services.trusteeship;
   if(Object.values(q.services).some(s=>s!==trust&&(s.active||s.stopCount)))return false;
   if(trust?.active){
    await trust.stop('限时活动优先，暂停进入托管');
    owner.restore=true;
   }
   if(trust?.stopCount||!ready())return false;
   if(!await this.prepare(ready,owner)||!ready())return false;
   safe=await work(alive)&&!owner.cancelled;
   if(safe&&wasRunning){
    safe=false; // A rejected scene read must never preserve the successful work result.
    safe=alive()&&this.live()&&['ready','village'].includes(await this.ui.read())&&alive()&&this.live();
   }
   if(restore&&safe&&owner.restore&&alive()&&epoch===q.epoch&&!q.active&&!q.stopping&&this.live()&&
      await this.ui.read()==='village'&&alive()&&epoch===q.epoch&&this.live())await this.c.trusteeship.start();
   return safe;
  }finally{
   try{
    if(!safe&&q.active&&q.paused&&epoch===q.epoch)await q.stop(label+'状态未确认，请核对后继续日常');
   }finally{
    if(this.owner===owner)this.owner=null;
   }
  }
 }
}
module.exports={ActivityPriority};
