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

async function runPass(c,b,valid){
 const p=b.priority,q=c.dailyQueue,token=b.token;
 const current=()=>valid()&&!p.closed&&b.token===token&&p.foreground();
 const pass={};
 p.pass=pass;
 let checked=0,errors=0;
 try{
  for(const key of b.value.activityOrder){
   if(!current())return false;
   if(!enabled(b.value,key))continue;
   pass.key=key;
   const now=Date.now(),war=key==='autoWar'||key==='autoCross';
   if(key==='fox'&&(!b.fox||require('./fox-schedule').phase(now)==='closed'||b.foxRecord(now)))continue;
   if(key==='beast'&&!due(b.value,now,true)||key==='autoEscort'&&!escortWindow(now).active||
      war&&!windowAt(now,key==='autoWar'?'war':'cross').active)continue;
   if(key==='battlefield'||key==='arena'){
    const w=activityWindow(now);
    if(!w.active||w.kind!==key||c.fairyActivity.completed.has(w.key))continue;
   }
   b.checkListener?.(key);
   checked++;
   q.summary='检查限时活动 · '+labels[key];
   q.add(q.summary);
   let failed=false;
   try{
    if(key==='fox')await require('./fox-schedule').checkFox(c,b,current,true);
    else if(key==='autoEscort'){
     if(b.retryStoppedEscort&&!await b.retryStoppedEscort(current))return false;
     await runEscort(c,b,current);
     if(current()&&b.escortReserved?.(q.day())&&!require('./timed-escort').escortState(q,b,now).finished){
      q.add('押镖结果待核对，未启动日常','stopped');
      return false;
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
  }
  if(current()&&checked)q.add('限时检查结束，共检查 '+checked+' 项，异常跳过 '+errors+' 项');
  return current();
 }finally{if(p.pass===pass)p.pass=null;}
}
module.exports={runPass,enabled};
