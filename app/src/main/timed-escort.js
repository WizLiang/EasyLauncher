'use strict';
const {COMPLETED,CLOSED}=require('./escort');

function escortWindow(now){
 const midnight=Math.floor((now+28800000)/86400000)*86400000-28800000;
 for(const [from,to] of [[11,14],[18,21],[35,38]]){
  const start=midnight+from*3600000,end=midnight+to*3600000;
  if(now<end)return {start,end,active:now>=start};
 }
}

function escortSettings(value){
 const {autoEscort=false,escortFormation=0,escortAfterFree='stop'}=value;
 if(typeof autoEscort!=='boolean'||!Number.isInteger(escortFormation)||escortFormation<0||escortFormation>8||
    !['stop','coins'].includes(escortAfterFree))throw Error('限时押镖设置无效');
 return {autoEscort,escortFormation,escortAfterFree};
}

function legacyEscort(profile){
 const old=profile?.configurations?.find(c=>c.id===profile.activeId)?.items?.find(i=>i.type==='escort');
 if(!old)return;
 try{return escortSettings({escortFormation:old.options?.formation,escortAfterFree:old.options?.afterFree});}
 catch{return;}
}

function escortItem(value){
 return {type:'escort',options:{formation:value.escortFormation,afterFree:value.escortAfterFree}};
}
function completed(profile,day,item){
 const {store,key}=profile;
 return store.hasCompleted(key,day,item)||store.hasCompleted(key,day,{type:'escort',options:{}});
}
// Between windows, use today's per-role record. A completed run is not proof
// that zero attempts remain (the player may have selected free attempts only).
function escortState(q,b,now){
 const window=escortWindow(now),day=q?.day?.(),profile=q?.profile;
 if(require('./activity-modes').modeOf(b.value,'autoEscort')==='off'||day===undefined||!profile||profile.key!==b.key)return {...window,status:'',finished:false};
 const done=completed(profile,day,escortItem(b.value)),same=b.escortDay===day;
 const empty=b.exhaustedDay===day;
 const stopped=b.escortStoppedUntil===window.end&&window.active;
 const status=empty?'今日押镖次数已用完（0/3）':
  done?(same&&b.escortCompleted||'今日已完成'):
   stopped?'已手动停止，可重新检测并押镖':same&&window.active?b.escortStatus:'';
 return {...window,status,finished:!!(done||empty)};
}

async function runEscort(c,b,valid,now=Date.now){
 const q=c.dailyQueue,profile=q.profile,window=escortWindow(now());
 if(!profile||profile.key!==b.key||!window.active||!valid())return;
 const day=q.day(),{store,key}=profile;
 const item=escortItem(b.value);
 const done=()=>completed(profile,day,item);
 if(b.escortDay!==day){b.escortDay=day;b.escortStatus='';b.escortCompleted='';b.lastCheck='';}
 const current=()=>valid()&&now()<window.end&&q.profile===profile&&b.escortStoppedUntil!==window.end;
 if(done()){
  // A previous launch may have finished the task. Retry transient read failures
  // at most twice per window. Never dispatch a completed escort again.
  if(b.quotaWindow!==window.end){b.quotaWindow=window.end;b.quotaReads=0;}
  b.escortStatus=b.escortCompleted||'今日已完成';
  if(!b.escortCompleted&&b.quotaReads<3&&b.priority.ui.checkEscort&&b.priority.live()&&current()){
   b.quotaReads++;
   const check=()=>current()&&b.priority.live()&&done();
   const state=await b.priority.ui.checkEscort(check);
   if(check()){
    const n=state==='empty'?'0':/^(?:free|coins):([1-3])$/.exec(state)?.[1];
    if(n!==undefined){
     b.escortStatus+='，剩余 '+n+'/3';
     b.escortCompleted=b.escortStatus;
     c.log?.('押镖：'+b.escortStatus);
    }
   }
  }
  return;
 }
 if(b.exhaustedDay===day){b.escortStatus='今日押镖次数已用完（0/3）';return;}
 if(b.escortStoppedUntil===window.end){b.escortStatus='已手动停止，本时段不再自动押镖';return;}
 if(store.historyUnavailable||store.interrupted?.get(key)?.type==='escort'&&store.interrupted.get(key).day===day){
  b.escortStatus='记录待核对，暂停自动押镖';return;
 }
 if(b.escortReserved(day)){
  if(!/本轮跳过押镖|再点「开始运行」/.test(b.escortStatus))
   b.escortStatus='押镖结果待核对，结算后点「开始运行」重新核对';
  return;
 }
 const report=message=>{
  if(b.lastCheck!==message){
   c.log?.('押镖：'+message);
   q.add('押镖：'+message);
   b.lastCheck=message;
  }
 };
 async function confirm(validNow){
  if(!b.priority.ui.checkEscort)return true;
  if(!b.priority.live()){b.escortStatus='等待角色就绪';return false;}
  const check=()=>validNow()&&current()&&b.priority.live()&&!b.escortReserved(day);
  const state=await b.priority.ui.checkEscort(check);
  if(!check()||done())return false;
  if(state==='empty')b.exhaustedDay=day;
  const reasons={empty:'今日押镖次数已用完（0/3）',busy:'等待战斗或副本结束',closed:'游戏中押镖尚未开放',guild:'尚未加入组织'};
  const ready=/^(free|coins):([1-3])$/.exec(state);
  if(ready?.[1]==='coins'){
   if(item.options.afterFree==='stop'){b.escortStatus='免费次数已用完，按设置停止';report(b.escortStatus);return false;}
  }
  if(!ready&&state!=='ongoing'){
   b.escortStatus=Object.prototype.hasOwnProperty.call(reasons,state)?reasons[state]:'押镖次数未确认，稍后重试';
   report(b.escortStatus);
   return false;
  }
  report(ready?'剩余 '+ready[2]+'/3':'已有押镖任务');
  return true;
 }
 if(!await confirm(current))return;
 if(q.active)b.escortStatus='等待当前日常结束';
 else if(b.priority.owner)b.escortStatus='等待其他限时活动结束';
 else if(!b.priority.live())b.escortStatus='等待角色就绪';
 else b.escortStatus='正在确认游戏场景';
 let dispatched=false;
 await b.priority.run('押镖',current,async alive=>{
  dispatched=true;
  if(!current()||done()||store.historyUnavailable||b.escortReserved(day))return true;
  b.escortStatus='正在押镖';
  // Reserve before dispatch so another tab or a restart cannot repeat a possibly accepted run.
  b.recordEscort(day);
  b.priority.owner.escortStarted=true;
  try{await c.escort.start(item.options);}
  catch(error){
   if(error?.notDispatched===true&&alive()&&current()){
    b.recordEscort(null);
    b.escortStatus='押镖模块未就绪，稍后重试';
    return true;
   }
   b.priority.owner.unconfirmed=true;
   b.escortStatus='押镖结果待核对，请检查在途任务';
   throw error;
  }
  while(c.escort.active||c.escort.stopCount){
   if(b.priority.owner.manualStop)return false;
   if(!alive()||!b.priority.live()||q.profile!==profile){
    b.priority.stopEscort();
    b.escortStatus='角色已切换，已停止自动押镖';
    return false;
   }
   const progress=c.escort.state?.();
   if(progress?.summary&&progress.summary!==b.escortProgress){
    b.escortProgress=progress.summary;
    q.add('押镖：'+progress.summary,'running');
   }
   await b.priority.sleep();
  }
  if(!alive()||q.profile!==profile)return false;
  const {summary:reason,remaining}=c.escort.state();
  b.escortStatus=reason;
  if(reason===CLOSED){b.recordEscort(null);return true;}
  if(reason!==COMPLETED){b.priority.owner.unconfirmed=true;q.add('押镖：'+reason,'stopped');return false;}
  store.markCompleted(key,day,item);
  store.markCompleted(key,day,{type:'escort',options:{}});
  const count=Number.isInteger(remaining)&&remaining>=0&&remaining<=3?'，剩余 '+remaining+'/3':'';
  b.escortStatus='今日已完成'+count;
  if(count)b.escortCompleted=b.escortStatus;
  report(reason+count);
  return true;
 },{key:'autoEscort',slot:window.end,confirm});
 if(!dispatched&&current()&&b.priority.lastWait)b.escortStatus=b.priority.lastWait;
}

function watchEscort(c,b,current,clock={now:Date.now,setTimeout,clearTimeout}){
 clock.clearTimeout(b.escortTimer);
 if(!b.value.autoEscort||!b.priority)return;
 const token=b.token;
 const valid=()=>current()&&token===b.token;
 async function tick(){
  if(!valid())return;
  try{if(!b.priority.pass)await runEscort(c,b,valid,clock.now);}
  catch{b.escortStatus='押镖异常，请检查游戏和完成记录';c.log?.(b.escortStatus);}
  finally{
   if(valid()){
    const now=clock.now(),window=escortWindow(now);
    b.escortTimer=clock.setTimeout(tick,window.active?30000:Math.min(30000,window.start-now));
   }
  }
 }
 const now=clock.now(),window=escortWindow(now);
 b.escortTimer=clock.setTimeout(tick,window.active?3000:Math.min(3000,window.start-now));
}
module.exports={escortWindow,escortState,escortSettings,legacyEscort,runEscort,watchEscort};
