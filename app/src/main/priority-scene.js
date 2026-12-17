'use strict';
// Coordinates in the 1440 × 810 game viewport, without the launcher toolbar.
// Confirm visible controls independently of the Flash scene classification.
function target(state,data){
 if(data.length!==1440*810*4)return;
 const blue=(r,g,b)=>b>100&&b>r+55&&g>60;
 const white=(r,g,b)=>Math.min(r,g,b)>185&&Math.max(r,g,b)-Math.min(r,g,b)<35;
 const red=(r,g,b)=>r>130&&g<85&&b<85;
 const gold=(r,g,b)=>r>155&&g>105&&b<r-42;
 const ink=(r,g,b)=>Math.abs(r-28)<10&&Math.abs(g-37)<10&&Math.abs(b-51)<10;
 function has(x,y,w,h,test,min){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
   const k=4*(1440*j+i);
   if(test(data[k+2],data[k+1],data[k])&&--min===0)return true;
  }
  return false;
 }
 if(state==='trust'&&has(20,467,79,34,blue,650)&&has(117,467,81,34,blue,650)&&has(126,474,65,21,white,35))return [159,486];
 if(state==='spring'&&has(1177,134,38,38,red,160)&&has(1177,134,38,38,white,65)&&has(862,150,194,44,gold,170))return [1195,153];
 if(state==='home'&&has(1348,690,90,44,red,290)&&has(1390,749,48,25,white,70))return [1398,752];
 for(const offset of [0,21])if(["leave","exit","stop"].includes(state)&&has(570,320+offset,300,65,ink,7400)&&
    has(583,392+offset,103,43,red,240)&&has(753,392+offset,103,43,blue,800)&&has(609,401+offset,52,25,white,65))return [634,412+offset];
}

function clickScene(guest,eligible){
 return async(state,valid,reserve)=>{
  if(!eligible()||!valid())return false;
  const zoom=guest.getZoomFactor();
  const viewport=()=>guest.executeJavaScript('({width:innerWidth,height:innerHeight})');
  const {width,height}=await viewport();
  if(!(zoom>0&&width>=720&&height>=405&&Math.abs(width/height-16/9)<.01))return false;
  const image=await guest.capturePage();
  const size=image.getSize();
  if(image.isEmpty()||Math.abs(size.width/size.height-16/9)>.01)return false;
  const frame=image.resize({width:1440,height:810,quality:'best'});
  const point=target(state,frame.toBitmap({scaleFactor:1}));
  if(!point||!eligible()||!valid()||zoom!==guest.getZoomFactor()||!await reserve())return false;
  const current=await viewport();
  if(current.width!==width||current.height!==height||!eligible()||!valid()||zoom!==guest.getZoomFactor())return false;
  const x=Math.round(point[0]*width*zoom/1440),y=Math.round(point[1]*height*zoom/810);
  for(const type of ['mouseDown','mouseUp'])guest.sendInputEvent({type,x,y,button:'left',clickCount:1});
  return true;
 };
}
function readScene(){
 const movies=[...document.querySelectorAll('object,embed')].filter(m=>typeof m.easyPriorityScene==='function');
 return movies.length===1?movies[0].easyPriorityScene():'unknown';
}
function sceneUI(c,guest,eligible){
 async function read(){
  if(!eligible()||c.readyContexts.size!==1)return 'unknown';
  const [contextId]=c.readyContexts;
  const response=await c.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+readScene.toString()+')()'});
  return eligible()&&c.readyContexts.size===1&&c.readyContexts.has(contextId)?response?.result?.value:'unknown';
 }
 const click=clickScene(guest,eligible);
 async function insideFox(valid){
  if(!eligible()||!valid()||c.readyContexts.size!==1)return false;
  const check=()=>{if(!eligible()||!valid())throw Error('九尾角色已切换');};
  try{
   const state=await require('./boss-entry').adapter(c,'fox',check)('state');
   return /^inside:[1-9]\d*$/.test(state);
  }catch(_){return false;}
 }
 return {read,insideFox,click:(state,valid)=>click(state,valid,async()=>await read()===state)};
}
module.exports={sceneUI,target};
