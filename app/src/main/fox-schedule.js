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
// Keep diagnostics independent of raw Flash replies and role identifiers.
function report(c,b,message){
 if(b.foxMessage!==message)c.log?.('九尾巡检：'+message);
 b.foxMessage=message;
}
const reasons=new Map([
 ['closed','尚未确认开放'],['busy','角色忙'],['moving','正在切图'],
 ['loading','游戏加载中'],['missing','未找到九尾接口或入口']
]);
async function checkFox(c,b,current,manual=false,now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 const p=b.priority,token=b.token;
 const active=()=>current()&&token===b.token&&!p.closed&&phase(now())!=='closed'&&!b.foxRecord(now());
 const valid=()=>active()&&!p.owner&&p.live()&&(manual?p.pass?.key==='fox':!p.pass);
 const mode=modeOf(b.value,'fox');
 if(!active()||mode==='off'||(!manual&&mode!=='timed'))return;
 if(!valid()){
  if(active()&&!manual)report(c,b,p.owner||p.pass?'等待其他活动结束':'等待角色就绪');
  return;
 }
 if(c.readyContexts.size!==1){
  report(c,b,c.readyContexts.size?'多个游戏页面，暂停检查':'等待游戏页面就绪');
  if(manual)c.dailyQueue.add('九尾：'+b.foxMessage,'skipped');
  return;
 }
 const check=()=>{if(!valid())throw Error('九尾检查已停止');};
 const call=adapter(c,'fox',check);
 // A timeout cannot cancel Runtime.evaluate. Keep the read occupied until
 // it settles, but never let a stale page hold up a replacement context.
 const context=c.readyContexts.values().next().value;
 async function read(action){
  if(b.foxRead?.context===context&&b.foxRead.token===token)return 'pending';
  const slot=b.foxRead={context,token};
  const request=call(action).finally(()=>{if(b.foxRead===slot)b.foxRead=null;});
  let timer;
  const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve('timeout'),action==='query'?6000:2000);});
  try{return await Promise.race([request,timeout]);}
  finally{clearTimeout(timer);}
 }
 let state;
 try{
  state=await read('query');
  // The bridge returns the pre-query WBModel state. Read back the model
  // without dispatching more status requests while the response arrives.
  for(let n=0;n<3&&state==='closed';n++){
   await sleep(600);
   if(!valid())return;
   state=await read('state');
  }
 }catch(error){
  if(active()&&(p.owner||p.pass)&&!valid())return;
  throw error;
 }
 if(!valid())return;
 const inside=typeof state==='string'&&/^inside:[1-9][0-9]*$/.test(state);
 if(state!=='open'&&!inside){
  const reason=state==='pending'?'等待上次查询返回':state==='timeout'?'查询超时':reasons.get(state)||'未识别九尾状态';
  report(c,b,reason);
  if(manual)c.dailyQueue.add('九尾：'+reason+'，本次不进场','skipped');
  return;
 }
 if(!eligible(b,now(),manual)){
  report(c,b,inside?'已在九尾地图，等待 20:15':'已开放，等待 20:15');
  return;
 }
 report(c,b,inside?'已在九尾地图，尝试接管':'已开放，申请进场');
 const result=await b.fox(token,b.value.foxRetreat,manual);
 if(active())report(c,b,'未确认进场，等待复查');
 return result;
}
function watchFox(c,b,current,clock={now:Date.now,setTimeout,clearTimeout}){
 clock.clearTimeout(b.foxTimer);
 b.foxMessage='';
 if(!b.fox||modeOf(b.value,'fox')!=='timed')return;
 const token=b.token;
 const valid=()=>current()&&b.token===token;
 async function tick(){
  if(!valid())return;
  try{
   if(phase(clock.now())!=='closed')await checkFox(c,b,valid,false,clock.now);
   else b.foxMessage='';
  }catch{if(valid()&&!b.foxRecord(clock.now()))report(c,b,'检查异常，等待复查');}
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
 for(let n=0;n<1800&&valid();n++){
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
 if(valid())p.returnTimeout?.();
 return false;
}
module.exports={phase,eligible,checkFox,watchFox,awaitVillage,dailyDay};
