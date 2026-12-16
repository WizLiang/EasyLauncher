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

async function runEscort(c,b,valid,now=Date.now){
 const q=c.dailyQueue,profile=q.profile,window=escortWindow(now());
 if(!profile||profile.key!==b.key||!window.active||!valid())return;
 const day=q.day(),{store,key}=profile;
 const item={type:'escort',options:{formation:b.value.escortFormation,afterFree:b.value.escortAfterFree}};
 const done=()=>store.hasCompleted(key,day,item)||store.hasCompleted(key,day,{type:'escort',options:{}});
 if(b.escortDay!==day){b.escortDay=day;b.escortStatus='';}
 if(done()){b.escortStatus='今日已完成';return;}
 if(store.historyUnavailable||store.interrupted?.get(key)?.type==='escort'&&store.interrupted.get(key).day===day){
  b.escortStatus='记录待核对，暂停自动押镖';return;
 }
 if(b.escortReserved(day)){
  b.escortStatus='本日已启动，请核对押镖结果';return;
 }
 const current=()=>valid()&&now()<window.end&&q.profile===profile;
 await b.priority.run('押镖',current,async alive=>{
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
   throw error;
  }
  while(c.escort.active||c.escort.stopCount){
   if(!alive()||!b.priority.live()||q.profile!==profile){
    b.priority.stopEscort();
    b.escortStatus='角色已切换，已停止自动押镖';
    return false;
   }
   await b.priority.sleep();
  }
  if(!alive()||q.profile!==profile)return false;
  const reason=c.escort.state().summary;
  b.escortStatus=reason;
  if(reason===CLOSED){b.recordEscort(null);return true;}
  if(reason!==COMPLETED)return false;
  store.markCompleted(key,day,item);
  store.markCompleted(key,day,{type:'escort',options:{}});
  b.escortStatus='今日已完成';
  return true;
 });
}

function watchEscort(c,b,current){
 clearTimeout(b.escortTimer);
 if(!b.value.autoEscort||!b.priority)return;
 const token=b.token;
 const valid=()=>current()&&token===b.token;
 async function tick(){
  if(!valid())return;
  try{await runEscort(c,b,valid);}
  catch{b.escortStatus='押镖异常，请检查游戏和完成记录';}
  finally{if(valid())b.escortTimer=setTimeout(tick,30000);}
 }
 b.escortTimer=setTimeout(tick,3000);
}
module.exports={escortWindow,escortSettings,legacyEscort,runEscort,watchEscort};
