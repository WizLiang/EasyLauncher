'use strict';
const {Wanted}=require('./wanted');
class Trusteeship extends Wanted {
 trace(phase,status,startedAt=this.startedAt){
  this.log?.('托管'+phase+' '+status+' 耗时 '+(this.clock.now()-startedAt)+'ms');
 }
 async checkedCall(action,phase){
  const startedAt=this.startedAt;
  try{
   const r=await this.call(action);
   const status=['done','pending','ok','stopped','unsupported','blocked','error'].includes(r.status)?r.status:'unknown';
   this.trace(phase,status,startedAt);
   return r;
  }catch(error){
   this.trace(phase,'异常',startedAt);
   throw error;
  }
 }
 // A verifier failure leaves the Flash bridge unsafe to call, including cancel.
 async fail(message){
  if(/#1014\b/.test(message)){
   this.trace('失败清理','跳过调用 #1014');
   this.verifyFailed=true;
   this.token=undefined;
   message='托管组件异常（#1014），本页自动托管已暂停，请核对后手动托管';
  }
  const stopped=this.stop(message,'失败清理');
  this.onFailure?.(this.verifyFailed?message:'进入游戏托管失败，已停止，请检查游戏内托管设置');
  return stopped;
 }
 async start(){
  if(this.verifyFailed)throw Error('本页自动托管已暂停（#1014），请手动托管');
  if(this.stopCount)throw Error('正在停止托管，请稍后重试');
  if(this.active)return this.state();this.options={};this.token=require('crypto').randomBytes(12).toString('hex');this.contextId=undefined;this.active=true;const epoch=++this.epoch;
  this.summary='正在读取游戏托管设置';this.startedAt=this.clock.now();this.deadline=this.startedAt+60000;
  this.trace('启动','开始');
  try{const r=await this.checkedCall('trustStart','启动');if(!this.active||epoch!==this.epoch)return this.state();if(r.status==='done')return this.stop('已进入游戏托管');
   if(!['pending','ok'].includes(r.status))throw Error(r.message || '游戏托管不可用');this.schedule();return this.state();}
  catch(error){if(!this.active||epoch!==this.epoch)return this.state();await this.fail(error.message || '进入游戏托管失败');throw error;}
 }
 async tick(){
  if(!this.active)return;const epoch=this.epoch;
  try{const r=await this.checkedCall('trustState','状态检查');if(!this.active || epoch!==this.epoch)return;
   if(r.status==='done')return this.stop('已进入游戏托管');
   if(r.status!=='pending' || this.clock.now()>this.deadline)return this.fail(r.message || '进入游戏托管等待超时');
   this.schedule();
  }catch(error){if(this.active && epoch===this.epoch)await this.fail('进入游戏托管失败：'+error.message);}
 }
 async stop(reason='已停止进入游戏托管',phase='清理'){
  this.active=false;this.epoch++;this.clock.clearTimeout(this.timer);this.summary=reason;
  if(this.token&&!this.stopCount){
   this.stopCount=1;
   try{await this.checkedCall('trustCancel',phase);}
   catch{this.log?.('托管清理未确认，请核对游戏状态');}
   finally{this.token=undefined;this.stopCount=0;}
  }
  return this.state();
 }
}
module.exports={Trusteeship};
