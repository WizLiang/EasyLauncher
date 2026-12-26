'use strict';

function callMovie(kind,action){
 const movies=Array.from(document.querySelectorAll('object,embed')).filter(m=>typeof m.easyBossActivity==='function');
 if(movies.length!==1)return 'missing';
 const movie=movies[0];
 const result=movie.easyBossActivity(kind,action);
 if(action!=='controls')return result;
 if(result==='map0'&&kind==='beast')return {view:'map0'};
 if(result==='fox0'&&kind==='fox')return {view:'fox0'};
 if(typeof result!=='string'||result.length>320)return null;
 if(kind==='beast' && /^portrait21-(layout|named)-(layer|listener|label|scene|button|ancestor|parent)$/.test(result))
  return {view:'unknown',reason:result};
 if(kind==='beast' && /^(confirm|reward)-(covered|dialog|child|disabled)$/.test(result))
  return {view:'unknown',reason:result};
 if(/^(no-label|no-count|no-fox-count|no-auto|auto-unknown|auto-dialog|no-timer|no-title|no-portrait|portrait-dialog|portrait-blocked|portrait-empty|retreat-dialog|no-retreat|no-confirm|covered|hud-multiple|stage-limit|control-error)$/.test(result))
  return {view:'unknown',reason:result};
 const control=/^flash-(click|mouseDown)-(map[12]|fight|confirm|reward|fox(?:On|Off)[12])$/.exec(result);
 if(control){
  const view=control[2];
  if(kind==='beast'?view.startsWith('fox'):/^(map|reward)/.test(view))return null;
  return {view,flash:control[1]};
 }
 // Accept the single-point format from an already loaded movie as well.
 const direct=kind==='beast'&&/^direct-(click|mouseDown)-(?=(?:map[12]|fight):)/.exec(result);
 const [header,...points]=(direct?result.slice(direct[0].length):result).split(';');
 const [view,...coords]=header.split(':');
 const allowed=kind==='fox'?/^(fight|confirm|fox(On|Off)[12])$/:/^(fight|confirm|reward|map[12])$/;
 if(!allowed.test(view))return null;
 if(!points.length&&coords.length===4)points.push(coords.splice(0,2).join(':'));
 if(view.startsWith('fox')&&points.length!==1)return null;
 if(coords.length!==2||!points.length||points.length>5)return null;
 const [sw,sh]=coords.map(Number);
 if(![sw,sh].every(v=>Number.isFinite(v)&&v>0))return null;
 const box=movie.getBoundingClientRect();
 if(!(box.width>0&&box.height>0)||Math.abs(box.width*sh/(box.height*sw)-1)>.01)return {view:'unknown',reason:'aspect'};
 let reason='outside';
 for(const pair of points){
  const values=pair.split(':').map(Number);
  const [sx,sy]=values;
  if(values.length!==2||!values.every(Number.isFinite)||sx<=0||sy<=0||sx>=sw||sy>=sh)return null;
  let x=box.left+sx*box.width/sw,y=box.top+sy*box.height/sh;
  let win=window,element=movie;
  for(let depth=0;depth<8;depth++){
   if(!(x>=0&&y>=0&&x<win.innerWidth&&y<win.innerHeight))break;
   if(win.document.elementFromPoint(x,y)!==element){reason='page-covered';break;}
   if(win===win.top)return {view,x,y,width:win.innerWidth,height:win.innerHeight,...(direct?{direct:direct[1]}:{})};
   const frame=win.frameElement;
   if(!frame)return {view:'unknown',reason:'frame'};
   const rect=frame.getBoundingClientRect();
   if(Math.abs(rect.width-frame.offsetWidth)>1||Math.abs(rect.height-frame.offsetHeight)>1)return null;
   x+=rect.left+frame.clientLeft;
   y+=rect.top+frame.clientTop;
   element=frame;
   win=win.parent;
  }
 }
 return {view:'unknown',reason};
}

function adapter(controller,kind,check){
 const contexts=[...controller.readyContexts];
 if(contexts.length!==1)throw Error('无法唯一确定游戏页面');
 const contextId=contexts[0];
 function verify(){
  check();
  if(controller.readyContexts.size!==1||!controller.readyContexts.has(contextId))throw Error('游戏页面已变化');
 }
 return async action=>{
  verify();
  const response=await controller.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,
   expression:'('+callMovie.toString()+')('+JSON.stringify(kind)+','+JSON.stringify(action)+')'});
  verify();
  return response.result?.value || 'unknown';
 };
}

function captureMessage(status){
 switch(status){
 case 'closed':return '本组织未开启通灵兽抓捕';
 case 'planned':return '本组织已预约通灵兽抓捕，还没到开场时间';
 case 'ended':return '本次组织通灵兽抓捕已结束';
 case 'busy':case 'moving':return '请等待角色空闲、切图完成后再检查通灵兽';
 default:return '未确认本组织的抓捕状态，未进场';
 }
}

function inside(state){
 return typeof state==='string'&&/^inside:[1-9]\d*$/.test(state);
}

// Only the booking check can grant admission from outside. Older bridges
// reporting "open" for the feature switch alone must not interrupt a task.
async function captureBlocker(call,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),timeout=8000){
 // The Flash timeout cannot help if the evaluation itself never returns.
 let timer,expired=false;
 const deadline=new Promise(resolve=>{
  timer=setTimeout(()=>{expired=true;resolve('unknown');},timeout);
 });
 try{
  let state=await Promise.race([call('booking'),deadline]);
  for(let i=0;i<22&&state==='pending';i++){
   await Promise.race([sleep(300),deadline]);
   if(expired)return captureMessage('unknown');
   state=await Promise.race([call('booking-result'),deadline]);
  }
  return state==='booked'||inside(state)?'':captureMessage(state);
 }finally{
  clearTimeout(timer);
 }
}

function foxDelay(now){
 const bj=new Date(now+28800000);
 const minute=bj.getUTCHours()*60+bj.getUTCMinutes();
 if(bj.getUTCDay()!==4||minute<1210||minute>=1260)return null;
 return Math.max(0,(1220-minute)*60000-bj.getUTCSeconds()*1000-bj.getUTCMilliseconds());
}

// Reads may be retried while the game is loading. Never retry a dispatched entry.
async function enterBoss({kind,call,now,sleep,notify,reserve,formation=0,preparation=0,wallTime=Date.now}){
 const fox=kind==='fox';
 const opening=now()+(fox?Math.max(0,Math.min(preparation,600000)):0);
 // Allow delayed status or manual entry during the short fight. A dispatched
 // entry still gets only 18 seconds to complete and will never be repeated.
 let limit=opening+(fox?90000:18000);
 const ended=()=>fox&&foxDelay(wallTime())===null;
 let sent=false,queried=false,waiting=false,refreshed=false;
 while(now()<limit){
  if(ended())return {message:'九尾活动时间已结束，已停止'};
  const state=await call('state');
  if(ended())return {message:'九尾活动时间已结束，已停止'};
  if(inside(state)){
   if(!sent)reserve?.();
   return {scene:Number(state.slice(7))};
  }
  if(state==='busy'&&!sent)return {message:'当前角色忙，已跳过'};
  if(!sent && !fox && ['closed','planned','ended','unverified'].includes(state))
   return {message:captureMessage(state)};
  if(!sent && fox && ['closed','missing','loading','unknown'].includes(state)){
   // WBModel may lag behind the real event. Let a manual map transition take
   // over this same job. Only refresh status, never infer permission from time.
   if(state==='closed'&&(!queried||(!refreshed&&now()>=opening))){
    queried=true;
    refreshed=now()>=opening;
    await call('query');
    await sleep(1200);
    continue;
   }
   if(!waiting){
    notify('等待九尾开放状态。也可从游戏入口手动进场，识别到九尾地图后会继续');
    waiting=true;
   }
   await sleep(opening-now()>5000?2000:500);
   continue;
  }
  if(!sent && state==='open'){
   if(!fox&&formation){
    let result=await call('formation:'+formation);
    for(let n=0;n<20&&['pending','sent'].includes(result);n++){
     await sleep(250);
     result=await call('selected:'+formation);
    }
    const confirmed=result==='ready'?await call('state'):result;
    if(inside(confirmed)){
     reserve?.();
     return {scene:Number(confirmed.slice(7))};
    }
    if(result!=='ready')throw Error('通灵兽出战编队未确认，未进场');
    if(confirmed!=='open')return {message:captureMessage(confirmed)};
   }
   const undo=reserve?.();
   notify(fox?'九尾已开放，正在进场':'组织通灵兽抓捕已开放，正在进场');
   if(ended())return {message:'九尾活动时间已结束，未进场'};
   const result=await call('enter');
   if(!fox&&inside(result))return {scene:Number(result.slice(7))};
   // Only these Flash replies prove it returned before calling the game.
   // A missing reply, exception or unconfirmed map still retains the guard.
   if(!fox&&['unverified','planned','closed','ended','moving','busy','pending'].includes(result)){
    if(typeof undo==='function')undo();
    return {message:captureMessage(result)};
   }
   if(result!=='sent')return {message:'活动状态变化，未确认进场，已停止'};
   sent=true;
   if(fox)limit=now()+18000;
  }
  await sleep(600);
 }
 return {message:sent?(fox?'未确认进入九尾地图':'未确认进入组织通灵兽地图')+'，已停止，不会重复进场':
  waiting?'未确认九尾开放或进场，已停止。可在九尾地图内重新启动':'未读到活动状态，请打开游戏活动页再试'};
}
module.exports={adapter,enterBoss,foxDelay,captureBlocker};
