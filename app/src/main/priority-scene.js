'use strict';
// Use only the game’s Flash control tree. Never guess a target from screen pixels.
function flashPriority(action,value){
 const movies=[...document.querySelectorAll('object,embed')].filter(m=>typeof m.easyPriorityScene==='function');
 if(movies.length!==1)return 'unknown';
 const movie=movies[0];
 if(action==='check')return typeof movie.easyEscortCheck==='function'?movie.easyEscortCheck(value):'unknown';
 if(action==='exit')return typeof movie.easyPriorityExit==='function'?movie.easyPriorityExit(value):'missing';
 return movie.easyPriorityScene();
}
function sceneUI(c,eligible){
 async function invoke(action,value){
  if(!eligible()||c.readyContexts.size!==1)return 'unknown';
  const [contextId]=c.readyContexts;
  const response=await c.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,
   expression:'('+flashPriority.toString()+')('+JSON.stringify(action)+','+JSON.stringify(value)+')'});
  return eligible()&&c.readyContexts.size===1&&c.readyContexts.has(contextId)?response?.result?.value:'unknown';
 }
 async function read(){
  const trust=c.trusteeship, epoch=trust?.epoch, page=trust?.page;
  const scene=await invoke('read',null);
  if(trust&&trust.epoch===epoch&&trust.page===page)trust.observeScene?.(scene);
  return scene;
 }
 async function click(state,valid){
  if(!valid()||!eligible())return false;
  return await invoke('exit',state)==='sent'&&valid();
 }
 async function checkEscort(valid){
  if(!valid()||c.readyContexts.size!==1)return 'unknown';
  const [id]=c.readyContexts;
  for(let i=0;i<17;i++){
   if(!valid()||!c.readyContexts.has(id))return 'unknown';
   const state=await invoke('check',i===0);
   if(state!=='pending')return state;
   await new Promise(resolve=>setTimeout(resolve,400));
  }
  return 'unknown';
 }
 async function insideBoss(kind,valid){
  if(!eligible()||!valid()||c.readyContexts.size!==1)return false;
  const check=()=>{if(!eligible()||!valid())throw Error('活动角色已切换');};
  try{
   const state=await require('./boss-entry').adapter(c,kind,check)('state');
   return /^inside:[1-9]\d*$/.test(state);
  }catch(_){return false;}
 }
 return {read,insideFox:valid=>insideBoss('fox',valid),insideBeast:valid=>insideBoss('beast',valid),click,checkEscort};
}
module.exports={sceneUI};
