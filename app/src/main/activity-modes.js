'use strict';
const names={autoEscort:'escort',battlefield:'battlefield',arena:'arena',autoWar:'war',autoCross:'cross',beast:'beast',fox:'fox'};
const keys=Object.keys(names);
const flag=k=>k==='beast'?'beastCapture':k;
function modeOf(v,k){
 if(v?.activities)return v.activities[names[k]]?.mode??'off';
 return k!=='fox'&&v?.[flag(k)]===true?'timed':'off';
}
function model(v){
 const activities={};
 for(const k of keys){
  const mode=modeOf(v,k);
  if(!['off','run','timed'].includes(mode))throw Error('限时活动模式无效');
  const last=v.activities?.[names[k]]?.lastMode;
  activities[names[k]]=mode==='off'&&last==='timed'?{mode,lastMode:last}:{mode};
 }
 return {activities,order:(v.activityOrder??keys).map(k=>names[k])};
}
function project(v,manual=false){
 const result={...v};
 for(const k of keys){
  const mode=modeOf(v,k);
  result[flag(k)]=manual?mode!=='off':mode==='timed';
 }
 return result;
}
function decode(v){
 if(!v?.activities)return v;
 if(!Array.isArray(v.order)||!keys.every(k=>Object.prototype.hasOwnProperty.call(v.activities,names[k])))throw Error('限时活动设置不完整');
 const activityOrder=v.order.map(id=>keys.find(k=>names[k]===id));
 return {...project(v),activityOrder};
}
module.exports={modeOf,model,project,decode,names};
