'use strict';
const {modeOf}=require('./activity-modes');
const {dailyDay}=require('./daily-plans');
const {adapter}=require('./boss-entry');

function phase(now){
 const bj=new Date(now+28800000);
 const minute=bj.getUTCHours()*60+bj.getUTCMinutes();
 if(bj.getUTCDay()!==4||minute<1210||minute>=1235)return 'closed';
 return minute<1215?'probe':'enter';
}
function eligible(b,now,manual){
 const mode=modeOf(b.value,'fox');
 return (mode==='timed'||manual&&mode==='run')&&phase(now)==='enter'&&!b.foxRecord(now);
}
async function checkFox(c,b,current,manual=false,now=Date.now){
 const p=b.priority,token=b.token;
 const valid=()=>current()&&token===b.token&&!p.closed&&!p.owner&&p.live()&&
  (manual?p.pass?.key==='fox':!p.pass)&&!b.foxRecord(now());
 if(!valid()||phase(now())==='closed'||modeOf(b.value,'fox')==='off'||!manual&&modeOf(b.value,'fox')!=='timed')return;
 const check=()=>{if(!valid())throw Error('九尾检查已停止');};
 const state=await adapter(c,'fox',check)('query');
 if(!valid())return;
 b.foxMessage=state==='open'?'九尾已开放，20:15 起进场':state==='closed'?'九尾尚未开放':'等待九尾状态';
 if(!eligible(b,now(),manual))return;
 if(state!=='open'&&!/^inside:[1-9][0-9]*$/.test(state)){
  if(manual)c.dailyQueue.add('九尾未确认开放，本次不进场','skipped');
  return;
 }
 return b.fox(token,b.value.foxRetreat,manual);
}
function watchFox(c,b,current,clock={now:Date.now,setTimeout,clearTimeout}){
 clock.clearTimeout(b.foxTimer);
 if(!b.fox||modeOf(b.value,'fox')!=='timed')return;
 const token=b.token;
 const valid=()=>current()&&b.token===token;
 async function tick(){
  if(!valid())return;
  try{
   if(phase(clock.now())!=='closed')await checkFox(c,b,valid,false,clock.now);
  }catch{if(valid())b.foxMessage='九尾状态查询异常，未重复进场';}
  finally{if(valid())arm();}
 }
 function arm(){
  const now=clock.now();
  const interval=phase(now)==='closed'?60000:15000;
  b.foxTimer=clock.setTimeout(tick,interval-now%interval);
 }
 b.foxTimer=clock.setTimeout(tick,1000);
}
async function awaitVillage(p,valid,leave){
 let sent=false,checks=0;
 while(valid()){
  const scene=await p.ui.read();
  if(!valid())return false;
  if(scene==='village')return true;
  if(leave&&!sent&&['ready','busy'].includes(scene)&&checks++%3===0){
   // Retry only explicit no-click replies. Never repeat an ambiguous dispatch.
   let result;
   try{result=await leave();}catch{result='unknown';}
   if(!valid())return false;
   sent=!['waiting','busy','moving'].includes(result);
   if(sent&&result!=='sent'&&result!=='missing')p.q.add('九尾回村未确认，请手动返回木叶','stopped');
   if(result==='missing')p.q.add('未找到九尾离开控件，请手动返回木叶','stopped');
  }
  await p.sleep();
 }
 return false;
}
module.exports={phase,eligible,checkFox,watchFox,awaitVillage,dailyDay};
