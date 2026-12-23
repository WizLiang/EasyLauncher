'use strict';
const {activityWindow}=require('./fairy-activity');
const {windowAt}=require('./gvg');
const {due}=require('./beast-schedule');
const {runEscort,escortWindow}=require('./timed-escort');
const labels={autoEscort:'押镖',beast:'组织通灵兽',arena:'仙界竞技场',battlefield:'仙界战场',autoWar:'忍界大战',autoCross:'跨服忍战'};

function enabled(value,key){
 return !!labels[key] && (key==='beast'?value.beastCapture:value[key]);
}

// Wake the existing listener. Never create a second timer or submit a second request.
async function poll(listener,priority,valid,war){
 if(!listener||listener.stopped||(!war&&!listener.active))return;
 const initial=listener.checkCount||0;
 if(listener.timer!=null){
  listener.clock.clearTimeout(listener.timer);
  listener.schedule(0);
 }
 for(let n=0;n<16&&valid();n++){
  await priority.sleep();
  if(priority.owner||priority.pending.size)break;
  if(listener.checkCount>initial && !listener.request && !listener.attempt &&
     (war||listener.nextAction==='query'))break;
 }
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
   if(key==='beast'&&!due(b.value,now)||key==='autoEscort'&&!escortWindow(now).active||
      war&&!windowAt(now,key==='autoWar'?'war':'cross').active)continue;
   if(key==='battlefield'||key==='arena'){
    const w=activityWindow(now);
    if(!w.active||w.kind!==key||c.fairyActivity.completed.has(w.key))continue;
   }
   checked++;
   q.summary='检查限时活动 · '+labels[key];
   q.add(q.summary);
   let failed=false;
   try{
    if(key==='autoEscort')await runEscort(c,b,current);
    else if(key==='beast'){
     await b.capture(token);
     if(current()&&b.captureStatus&&!pass.admitted)q.add(labels[key]+'：'+b.captureStatus,'skipped');
    }
    else await poll(war?b.gvg:c.fairyActivity,p,current,war);
   }catch{failed=true;}
   // An offer can be awaiting ranking or holding the scene after Flash returned.
   while(current()&&(p.owner||p.pending.size))await p.sleep();
   if(!current())return false;
   if(pass.skipped){errors++;pass.skipped=false;}
   if(failed){
    errors++;
    q.add(labels[key]+'异常，已跳过','skipped');
   }
   if(failed||pass.admitted){
    pass.admitted=false;
    const scene=await p.ui.read();
    if(!current()||!['village','ready'].includes(scene))return false;
   }
  }
  if(current()&&checked)q.add('限时检查结束，共检查 '+checked+' 项，异常跳过 '+errors+' 项');
  return current();
 }finally{if(p.pass===pass)p.pass=null;}
}
module.exports={runPass,enabled};
