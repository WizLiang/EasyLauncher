'use strict';
const {TeamDungeon}=require('./team-dungeon');
const names=['火之国宝库·普通','火之国宝库·困难','晓之宝库·普通','晓之宝库·困难'];

function choose(rows,strength){
 if(!Array.isArray(rows)||rows.length!==4)throw Error('藏宝之间次数不完整');
 const ordered=names.map((_,i)=>rows.find(r=>r?.id===4501+i));
 if(ordered.some(r=>!Number.isSafeInteger(r?.remaining)||r.remaining<0||!Number.isFinite(r.cooldown)||r.cooldown<0))
  throw Error('藏宝之间次数或冷却时间无效');
 const todo=ordered.filter(r=>r.remaining);
 const next=todo.find(r=>!r.cooldown)||todo.slice().sort((a,b)=>a.cooldown-b.cooldown)[0];
 const total=todo.reduce((n,r)=>n+r.remaining,0);
 const result={today:total,week:total,available:!!next};
 if(next){
  if(!Number.isFinite(next.cost)||next.cost<=0||!Number.isFinite(strength))throw Error('无法核对藏宝之间体力');
  result.cooldown=next.cooldown;
  if(strength<next.cost)result.blockedReason='体力不足，藏宝之间已结束';
  result.target=next.id;
 }
 return result;
}
function invoke(action,id,formation,token){
 const movies=Array.from(document.querySelectorAll('object,embed')).filter(m=>typeof m.easyTreasure==='function');
 if(movies.length!==1)return null;
 return JSON.parse(movies[0].easyTreasure(action,id,formation,token));
}
class Treasure extends TeamDungeon{
 constructor(api,contexts,log,clock){super(api,contexts,log,clock,'treasure');}
 get label(){return '藏宝之间';}
 prepareOptions({formation=0}={}){
  if(!Number.isInteger(formation)||formation<0||formation>8)throw Error('无效的出战编队');
  this.last=null;
  return {formation};
 }
 async call(action){
  const ids=this.contexts(), epoch=this.epoch;
  if(ids.length!==1||ids[0]!== (this.contextId??ids[0]))return {status:'unsupported'};
  this.contextId=ids[0];
  const {target=0,formation}=this.options;
  const args=[action,target,formation,this.token].map(v=>JSON.stringify(v)).join(',');
  const response=await this.api.sendCommand('Runtime.evaluate',{contextId:ids[0],returnByValue:true,expression:'('+invoke.toString()+')('+args+')'});
  const s=response.result?.value;
  if(epoch!==this.epoch||!s)return {status:'unsupported'};
  if(action==='enter')this.last={id:target,count:this.before};
  if(action!=='state'||this.phase!=='list'||s.status!=='ok'||s.command!=='ok')return s;
  const state=choose(s.rows,s.strength);
  if(this.last && s.rows.find(r=>r.id===this.last.id).remaining!==this.last.count-1)
   return {status:'error',message:'藏宝之间上一关次数未确认，已停止'};
  this.last=null;
  if(state.target){
   this.options.target=state.target;
   this.options.dungeon=names[state.target-4501];
   this.before=s.rows.find(r=>r.id===state.target).remaining;
  }
  return {...s,...state};
 }
}
module.exports={Treasure,choose};
