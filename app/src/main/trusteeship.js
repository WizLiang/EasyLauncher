'use strict';
const {Wanted}=require('./wanted');
class Trusteeship extends Wanted {
 async start(){
  if(this.active)return this.state();this.options={};this.token=require('crypto').randomBytes(12).toString('hex');this.contextId=undefined;this.active=true;this.epoch++;
  this.summary='正在读取游戏托管设置';this.deadline=this.clock.now()+60000;
  try{const r=await this.call('trustStart');if(!['pending','ok'].includes(r.status))throw Error(r.message || '游戏托管不可用');this.schedule();return this.state();}
  catch(error){await this.stop('进入游戏托管失败');throw error;}
 }
 async tick(){
  if(!this.active)return;const epoch=this.epoch;
  try{const r=await this.call('trustState');if(!this.active || epoch!==this.epoch)return;
   if(r.status==='done')return this.stop('已进入游戏托管');
   if(r.status!=='pending' || this.clock.now()>this.deadline)return this.stop(r.message || '进入游戏托管等待超时');
   this.schedule();
  }catch(error){if(this.active && epoch===this.epoch)await this.stop('进入游戏托管失败：'+error.message);}
 }
 async stop(reason='已停止进入游戏托管'){
  this.active=false;this.epoch++;this.clock.clearTimeout(this.timer);this.summary=reason;
  if(this.token)await this.call('trustCancel');return this.state();
 }
}
module.exports={Trusteeship};
