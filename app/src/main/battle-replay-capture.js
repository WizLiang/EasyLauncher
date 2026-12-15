'use strict';
function flashCall(action,value){
 for(const movie of document.querySelectorAll('object,embed'))if(typeof movie.easyBattleReplay==='function')return JSON.parse(movie.easyBattleReplay(action,value || ''));
 return {status:'unsupported'};
}
class BattleReplayCapture {
 constructor(controller,store,enabled,log){Object.assign(this,{controller,store,enabled,log});}
 async call(action,value,context){
  for(const contextId of context===undefined?this.controller.readyContexts:[context]){
   if(!this.controller.readyContexts.has(contextId))continue;
   const r=await this.controller.api.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+flashCall.toString()+')('+JSON.stringify(action)+','+JSON.stringify(value || '')+')'});
   if(r.result && r.result.value && r.result.value.status!=='unsupported')return {...r.result.value,contextId};
  }return {status:'unsupported'};
 }
 async read(snapshot,context){
  if(snapshot.status!=='ok')throw Error(snapshot.message || '请在战斗结束并确认结算后保存；首次使用请刷新游戏');
  try{
   if(!Number.isInteger(snapshot.bytes) || snapshot.bytes<20 || snapshot.bytes>16*1024*1024)throw Error('录像长度无效');
   const bytes=Buffer.allocUnsafe(snapshot.bytes);
   for(let offset=0;offset<snapshot.bytes;offset+=32768){const r=await this.call('chunk',String(offset),context),n=Math.min(32768,snapshot.bytes-offset);if(r.status!=='ok' || typeof r.hex!=='string' || r.hex.length!==n*2 || !/^[a-f0-9]+$/.test(r.hex))throw Error('读取录像中断，请重试');bytes.write(r.hex,offset,n,'hex');}
   const result=await this.store.save(bytes);if(snapshot.sequence!==undefined)await this.call('ack',String(snapshot.sequence),context);return result;
  }finally{await this.call('release',undefined,context).catch(()=>{});}
 }
 async save(){if(this.busy)throw Error('正在保存录像，请稍后');this.busy=true;try{const snapshot=await this.call('freeze');return await this.read(snapshot,snapshot.contextId);}finally{this.busy=false;void this.drain();}}
 notify(context){
  if(this.stopped || !this.enabled())return;
  this.pendingContext=context;
  return this.drain();
 }
 async drain(){
  if(this.busy || this.stopped || this.pendingContext===undefined)return;
  const context=this.pendingContext;this.pendingContext=undefined;
  if(!this.enabled() || !this.controller.readyContexts.has(context))return;
  this.busy=true;
  try{
   const snapshot=await this.call('pendingFreeze',undefined,context);
   if(snapshot.status!=='empty')await this.read(snapshot,context);
  }catch(e){if(!this.stopped)this.log('战斗录像自动保存失败：'+e.message);}
  finally{this.busy=false;void this.drain();}
 }
 stop(){this.stopped=true;this.pendingContext=undefined;}
}
module.exports={BattleReplayCapture};
