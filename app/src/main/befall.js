'use strict';
const {TeamDungeon}=require('./team-dungeon');
function flashCall(action,options,token){for(const movie of document.querySelectorAll('object,embed'))if(typeof movie.easyBefall==='function'){try{return JSON.parse(movie.easyBefall(action,JSON.stringify(options),token));}catch(_){}}return {status:'unsupported'};}
class Befall extends TeamDungeon {
 constructor(api,contexts,log,clock){super(api,contexts,log,clock,'befall');}
 get label(){return '强者降临';}
 prepareOptions(value={formation:0}){if(!value || !Number.isInteger(value.formation) || value.formation<0 || value.formation>8)throw Error('请选择有效的出战编队');return {formation:value.formation,dungeon:'强者降临',task:'befall'};}
 async call(action){for(const contextId of this.contexts()){
  if(this.contextId!==undefined && this.contextId!==contextId)continue;
  const r=await this.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+[action,this.options || {},this.token].map(JSON.stringify).join(',')+')'});
  const v=r.result?.value;if(v && v.status!=='unsupported'){
   this.contextId=contextId;
   if(action==='state' && this.options && v.difficulty)this.options.dungeon='强者降临（'+({1:'天级',2:'夜叉级',3:'阿修罗级'}[v.difficulty] || '最高已开放难度')+'）';
   return v;
  }
 }return {status:'unsupported'};}
}
module.exports={Befall};
