'use strict';

function inspectWar(action){
 const movies=[...document.querySelectorAll('object,embed')].filter(m=>typeof m.easyWarScreen==='function');
 return movies.length===1?movies[0].easyWarScreen(action):'unknown';
}

// Beijing 19:30, 20:15 and 21:00. An eligibility reply is still required.
// A late login must not reset the game's ten-minute preparation clock.
function supportWindow(now){
 const midnight=Math.floor((now+28800000)/86400000)*86400000-28800000;
 const slot=Math.floor((now-midnight-1170*60000)/(45*60000));
 if(slot<0||slot>2)return null;
 const start=midnight+(1170+45*slot)*60000;
 return {start,opens:start+600000,end:start+45*60000};
}
class WarSupport {
 constructor({click,reserve,inspire,interrupt}){
  Object.assign(this,{click,reserve,inspire,interrupt});
 }
 async step({read,valid,now,entry,inside,finished}){
  if(!valid()||!this.click||entry.kind!=='war'||entry.sent)return;
  if(inside&&(!entry.full||!entry.lastSupport))return;
  if(finished&&!entry.full)return;
  if(!entry.full&&!this.interrupt)return;
  if(entry.full){
   const window=supportWindow(entry.at);
   if(!this.inspire||!window||now>=window.end)return;
   if(now<window.opens)return '本轮人满，等待 10 分钟准备结束';
  }
  const state=await read('state');
  if(!valid())return;
  const exit=['trust','stop','spring','leave','home','exit'].includes(state);
  if(!exit&&['home','exit'].includes(entry.last)&&!entry.returned){
   if(state!=='village')return '等待确认已返回木叶村';
   entry.returned=true;
  }
  if(exit){
   if(!this.interrupt||finished||inside)return;
   if(['stop','leave','exit'].includes(state)&&
     (entry.last!==({stop:'trust',leave:'spring',exit:'home'})[state]||now-entry.clicked>12000))
    return '请手动确认离开当前场景';
  }else if(!this.inspire||!entry.full)return;
  else if(state==='outside'||state==='village'){
   if(!entry.lastSupport&&(!entry.opened||now-entry.opened>60000)&&(entry.opens||0)<3){
    if(await read('page')==='opening'){
     entry.opened=now;
     entry.opens=(entry.opens||0)+1;
    }
   }
   return '人满，等待本轮加油助威入口';
  }else if(state==='qualified'){
   if(entry.lastSupport)return;
  }else if(state==='field'){
   if(!inside||entry.last!=='qualified'||now-entry.clicked>30000)return;
  }else if(state==='blessing'){
   if(!inside||entry.last!=='field'||now-entry.clicked>12000)return '请手动确认祝福';
  }else return;
  if(entry.last===state)return now-entry.clicked<12000?'等待游戏响应':'未确认操作结果，请手动检查';
  const ok=await this.click(state,valid,async()=>{
   if(!valid()||await read('state')!==state||!valid()||entry.sent)return false;
   if(state==='blessing'){
    entry.sent=true;
    if(!this.reserve(entry))return false;
   }
   if(state==='qualified')entry.lastSupport=true;
   entry.last=state;
   entry.clicked=now;
   return true;
  });
  if(!ok&&entry.sent)return '已保留本轮发送记录，请手动核对，避免重复发送';
  if(!ok)return exit?'等待确认托管或家园退出按钮':'等待准备结束及可用的鼓舞按钮';
  if(state==='blessing')return '已点击默认祝福确认，本轮不再发送，请在游戏内核对';
  return exit?'正在退出托管或家园，等待返回木叶':'正在打开本轮鼓舞';
 }
}
module.exports={inspectWar,WarSupport,supportWindow};
