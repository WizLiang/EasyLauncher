'use strict';
const {activityWindow}=require('./fairy-activity');
const {windowAt}=require('./gvg');
const {due}=require('./beast-schedule');
const {runEscort,escortWindow}=require('./timed-escort');
const {modeOf}=require('./activity-modes');
const labels={fox:'九尾入侵',autoEscort:'押镖',beast:'组织通灵兽',arena:'仙界竞技场',battlefield:'仙界战场',autoWar:'忍界大战',autoCross:'跨服忍战'};

function enabled(value,key){
 return !!labels[key] && modeOf(value,key)!=='off';
}

// Wake the existing listener. Never create a second timer or submit a second request.
async function poll(listener,priority,valid,war){
 if(!listener||listener.stopped||(!war&&!listener.active))return false;
 const initial=listener.checkCount||0;
 if(!listener.checking&&listener.timer!=null){
  listener.clock.clearTimeout(listener.timer);
  listener.schedule(0);
 }
 for(let n=0;n<16&&valid();n++){
  await priority.sleep();
  if(priority.owner||priority.pending.size)return true;
  if(listener.answered&&!listener.checking&&listener.checkCount>initial && !listener.request && !listener.attempt &&
     (war||listener.nextAction==='query'))return true;
 }
 return false;
}

// A manual exception applies to one failed check only. Never erase the
// per-role dispatch records or treat an unconfirmed match as completed.
async function safeSkip(c,b,key,current){
 const p=b.priority,profile=c.dailyQueue.profile;
 const idle=()=>current()&&p.live()&&!p.owner&&!p.pending.size&&profile===c.dailyQueue.profile&&
  profile?.key===b.key&&!c.escort?.active&&!c.escort?.stopCount&&
  !b.gvg?.attempt&&!b.gvg?.request&&!b.gvg?.checking&&!c.fairyActivity?.checking&&!c.fairyActivity?.request&&!c.fairyActivity?.entering;
 if(!idle())return false;
 if(key==='autoEscort'&&b.escortReserved?.(c.dailyQueue.day())){
  if(!await b.recheckEscort?.(idle)||!idle())return false;
 }else if(key==='autoEscort'){
  const first=await p.ui.checkEscort(idle);
  if(!idle()||!/^(empty|(?:free|coins):[1-3])$/.test(first))return false;
  await p.sleep();
  if(!idle()||first!==await p.ui.checkEscort(idle)||!idle())return false;
 }
 if(await p.ui.read()!=='village'||!idle())return false;
 await p.sleep();
 return idle()&&await p.ui.read()==='village'&&idle();
}

async function runPass(c,b,valid,skip){
 const p=b.priority,q=c.dailyQueue,token=b.token;
 const current=()=>valid()&&!p.closed&&b.token===token&&p.foreground();
 const pass={};
 if(skip){
  if(skip!==p.recovery||skip.token!==token||skip.day!==q.day()||skip.profile!==q.profile)return false;
  p.recovery=null;
 }
 p.pass=pass;
 let checked=0,errors=0;
 try{
  if(skip){
   pass.key=skip.key;
   // Check before other work, even if the event closed during confirmation.
   if(!await safeSkip(c,b,skip.key,current)){
    if(current()&&!q.passStopReason)q.passStopReason=labels[skip.key]+'状态未确认，请先结束活动并返回木叶';
    return false;
   }
   q.add('已核对，本轮跳过'+labels[skip.key],'skipped');
   pass.key=null;
  }
  for(const key of b.value.activityOrder){
   if(skip?.key===key)continue;
   if(!current())return false;
   if(!enabled(b.value,key))continue;
   const now=Date.now(),war=key==='autoWar'||key==='autoCross';
   if(key==='fox'&&(!b.fox||require('./fox-schedule').phase(now)==='closed'||b.foxRecord(now)))continue;
   if(key==='beast'&&!due(b.value,now,true)||key==='autoEscort'&&!escortWindow(now).active||
      war&&!windowAt(now,key==='autoWar'?'war':'cross').active)continue;
   if(key==='battlefield'||key==='arena'){
    const w=activityWindow(now);
    if(!w.active||w.kind!==key||c.fairyActivity.completed.has(w.key))continue;
   }
   pass.key=key;
   b.checkListener?.(key);
   checked++;
   q.summary='检查限时活动 · '+labels[key];
   q.add(q.summary);
   let failed=false;
   try{
    if(key==='fox')await require('./fox-schedule').checkFox(c,b,current,true);
    else if(key==='autoEscort'){
     if(b.retryStoppedEscort&&!await b.retryStoppedEscort(current))return false;
     const unresolved=()=>b.escortReserved?.(q.day())&&!require('./timed-escort').escortState(q,b,now).finished;
     if(!current())return false;
     if(unresolved()){
      if(!await b.recheckEscort?.(current)){
       if(current())q.add(q.passStopReason||'押镖结果待核对，未启动日常','stopped');
       return false;
      }
     }else{
      await runEscort(c,b,current);
      if(current()&&unresolved()){
       q.passStopReason='押镖结果待核对，请等结算后再点「开始运行」';
       q.add('押镖结果待核对，未启动日常','stopped');
       return false;
      }
     }
    }
    else if(key==='beast'){
     await b.capture(token,b.captureStopped===new Date(now+28800000).toISOString().slice(0,10));
     if(current()&&b.captureStatus&&!pass.admitted)q.add(labels[key]+'：'+b.captureStatus,'skipped');
    }
    else if(!await poll(war?b.gvg:c.fairyActivity,p,current,war)){
     if(current()){
      await p.ui.read();
      if(current())q.add(labels[key]+'查询未确认，已暂停本轮','stopped');
     }
     return false;
    }
   }catch{
    if(key==='autoEscort'&&b.escortReserved?.(q.day())){
     if(current())q.add('押镖结果待核对，未启动日常','stopped');
     return false;
    }
    failed=true;
   }
   // An offer can be awaiting ranking or holding the scene after Flash returned.
   while(current()&&(p.owner||p.pending.size))await p.sleep();
   if(!current()||pass.uncertain)return false;
   if(pass.skipped){errors++;pass.skipped=false;}
   if(failed){
    errors++;
    q.add(labels[key]+'异常，已跳过','skipped');
   }
   b.checkListener?.(null);
   pass.admitted=false;
   const scene=await p.ui.read();
   if(!current()||!['village','ready'].includes(scene))return false;
   pass.key=null;
  }
  if(current()&&checked)q.add('限时检查结束，共检查 '+checked+' 项，异常跳过 '+errors+' 项');
  return current();
 }finally{
  if(p.pass===pass){
   p.pass=null;
   if(current()){
    const key=pass.key;
    p.recovery=key?{key,label:labels[key],profile:q.profile,token,day:q.day(),id:require('crypto').randomBytes(12).toString('hex')}:null;
    if(key&&!q.passStopReason)q.passStopReason=labels[key]+'状态未确认，请核对游戏画面后重试';
   }
  }
 }
}
module.exports={runPass,enabled};
