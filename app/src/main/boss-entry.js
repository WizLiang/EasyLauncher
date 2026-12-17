'use strict';

function callMovie(kind,action){
 const movies=Array.from(document.querySelectorAll('object,embed')).filter(m=>typeof m.easyBossActivity==='function');
 if(movies.length!==1)return 'missing';
 const movie=movies[0];
 const result=movie.easyBossActivity(kind,action);
 if(action!=='controls')return result;
 if(result==='map0'&&kind==='beast')return {view:'map0'};
 if(typeof result!=='string'||result.length>320)return null;
 if(/^(no-label|no-count|no-timer|no-title|no-portrait|portrait-dialog|retreat-dialog|no-retreat|no-confirm|covered|hud-multiple|stage-limit|control-error)$/.test(result))
  return {view:'unknown',reason:result};
 // Accept the single-point format from an already loaded movie as well.
 const [header,...points]=result.split(';');
 const [view,...coords]=header.split(':');
 if(!/^(fight|confirm|reward|map[12])$/.test(view)||
    (kind==='fox'&&view!=='fight'&&view!=='confirm'))return null;
 if(!points.length&&coords.length===4)points.push(coords.splice(0,2).join(':'));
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
   if(win===win.top)return {view,x,y,width:win.innerWidth,height:win.innerHeight};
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

function foxDelay(now){
 const bj=new Date(now+28800000);
 const minute=bj.getUTCHours()*60+bj.getUTCMinutes();
 if(bj.getUTCDay()!==4||minute<1210||minute>=1260)return null;
 return Math.max(0,(1220-minute)*60000-bj.getUTCSeconds()*1000-bj.getUTCMilliseconds());
}

// Reads may be retried while the game is loading. Never retry a dispatched entry.
async function enterBoss({kind,call,now,sleep,notify,reserve}){
 const limit=now()+18000;
 let sent=false,queried=false;
 while(now()<limit){
  const state=await call('state');
  if(/^inside:[1-9]\d*$/.test(state)){
   if(!sent)reserve?.();
   return {scene:Number(state.slice(7))};
  }
  if(state==='busy'&&!sent)return {message:'当前角色忙，已跳过'};
  if(!sent && state==='closed'){
   if(kind==='beast')return {message:'组织未开启抓捕，已跳过'};
   if(!queried){queried=true;await call('query');await sleep(1200);continue;}
   return {message:'九尾尚未开放，已跳过'};
  }
  if(!sent && state==='open'){
   reserve?.();
   notify('活动已开放，正在进场');
   const result=await call('enter');
   if(result!=='sent')return {message:'活动状态变化，未确认进场，已停止'};
   sent=true;
  }
  await sleep(600);
 }
 return {message:sent?'未确认进入活动地图，已停止，不会重复进场':'未读到活动状态，请打开游戏活动页再试'};
}
module.exports={adapter,enterBoss,foxDelay};
