'use strict';
// Coordinates in the 1440 × 810 game viewport, without the launcher toolbar.
// Flash supplies the scene, qualification and exact default input. Independently
// require visible controls before clicking, including both sides of a matchup.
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
 if(state==='qualified'&&has(1107,139,39,39,red,180)&&has(582,201,119,35,blue,950)&&
    has(582,241,119,35,blue,950)&&has(608,249,69,23,white,180)&&has(344,211,126,27,gold,155))return [640,260];
 if(state==='field'&&!has(635,60,78,33,red,45)&&has(1374,3,41,39,red,200)&&has(69,85,155,30,white,100)&&
    has(1214,85,146,30,white,100)&&has(1346,744,58,51,red,85)&&has(1346,744,58,51,gold,240))return [1375,769];
 if(state==='blessing'&&has(570,345,300,68,white,5300)&&has(611,351,213,27,gold,350)&&
    has(602,427,103,36,red,250)&&has(740,427,103,36,red,250)&&has(628,435,49,22,white,70))return [653,445];
}

function warScreen(guest,eligible){
 return async(state,valid,reserve)=>{
  if(!eligible()||!valid())return false;
  const zoom=guest.getZoomFactor();
  const {width,height}=await guest.executeJavaScript('({width:innerWidth,height:innerHeight})');
  if(!(zoom>0&&width>=720&&height>=405&&Math.abs(width/height-16/9)<.01))return false;
  const image=await guest.capturePage();
  const size=image.getSize();
  if(image.isEmpty()||Math.abs(size.width/size.height-16/9)>.01)return false;
  const frame=image.resize({width:1440,height:810,quality:'best'});
  const point=target(state,frame.toBitmap({scaleFactor:1}));
  if(!point||!eligible()||!valid()||zoom!==guest.getZoomFactor()||!await reserve())return false;
  if(!eligible()||!valid()||zoom!==guest.getZoomFactor())return false;
  const x=Math.round(point[0]*width*zoom/1440),y=Math.round(point[1]*height*zoom/810);
  for(const type of ['mouseDown','mouseUp'])guest.sendInputEvent({type,x,y,button:'left',clickCount:1});
  return true;
 };
}
module.exports={target,warScreen};
