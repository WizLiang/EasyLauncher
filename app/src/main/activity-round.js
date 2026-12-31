'use strict';

// Only read the current scene and battle flags exposed by the existing client.
function inspectActivity(){
 const movies=Array.from(document.querySelectorAll('object,embed')).filter(m=>
  typeof m.easySealedNinja==='function' && typeof m.easyBattleReplay==='function');
 if(movies.length!==1)return null;
 const movie=movies[0];
 const map=JSON.parse(movie.easySealedNinja('state',0,0,''));
 const fight=JSON.parse(movie.easyBattleReplay('inspect',''));
 // EasySealedNinja.moving means sceneToId targets a DIFFERENT map. Walking changes x/y only.
 if(map.status!=='ok'||map.moving!==false||map.village!==false||fight.status!=='ok'||fight.replay!==false)return null;
 return {scene:map.scene,battling:map.battling,fighting:fight.fighting,type:fight.type};
}
async function inspect(controller){
 const contexts=[...controller.readyContexts];
 if(contexts.length!==1)throw Error('无法唯一确定当前游戏页面');
 const contextId=contexts[0];
 const r=await controller.api.sendCommand('Runtime.evaluate',{
  contextId,returnByValue:true,expression:'('+inspectActivity.toString()+')()'
 });
 const value=r.result?.value;
 if(!value||!Number.isSafeInteger(value.scene)||value.scene<=0||
    typeof value.battling!=='boolean'||typeof value.fighting!=='boolean'||
    !controller.readyContexts.has(contextId))throw Error('无法确认活动场景或战斗状态');
 return {...value,contextId};
}

// One explicitly requested pair of locally taught gestures. No scheduling or retries.
async function oneRound({enter,leave,read,valid,replay,now,sleep}){
 const deadline=now()+45000;
 function check(){
  if(!valid()||now()>=deadline)throw Error('操作已取消、页面变化或等待超时');
 }
 async function sample(){
  check();
  const s=await read();
  check();
  if(s.scene!==leave.scene)throw Error('与录制时的地图不一致');
  return s;
 }
 const initial=await sample();
 const same=s=>s.contextId===initial.contextId;
 if(enter){
  if(initial.battling||initial.fighting)throw Error('已在战斗，未回放开战动作');
  await replay(enter,check);
 }
 let since=null;
 for(;;){
  await sleep(250);
  const s=await sample();
  if(!same(s))throw Error('游戏页面已经变化');
  if(s.battling&&s.fighting){
   if(s.type!==leave.type)throw Error('战斗类型与录制时不一致');
   if(since===null)since=now();
   if(now()-since>=3000){
    await replay(leave,check);
    return '已回放一次撤退，请核对游戏结果并自行确认领奖';
   }
  }else if(since!==null){
   return '战斗已结束或状态变化，未回放撤退';
  }
 }
}
module.exports={inspect,oneRound};

const fs=require('fs');
const {createHash}=require('crypto');
const {performance}=require('perf_hooks');
const {atomicWrite}=require('./settings');
const now=()=>performance.now();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

class ActivityRounds {
 constructor(file){
  this.file=file;
  this.jobs=new Map();
 }
 library(){
  if(!this.saved)this.saved=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{};
  return this.saved;
 }
 cancel(guest,reason){
  this.jobs.get(guest)?.cancel(reason);
 }
 checkForeground(){
  for(const job of this.jobs.values())if(!job.valid())job.cancel('角色、标签或窗口状态变化，操作已停止');
 }
 async run({guest,controller,binding,service,valid,action,kind,notify,reserve,retreat=false,scheduledFox=false,onEntered,focused=()=>true,backgroundFlash=false,layoutRevision}){
  if(!['fox','beast'].includes(kind)||!['enter','leave','once','native','auto'].includes(action)||
    (action==='native'&&kind!=='fox'))throw Error('活动操作无效');
  if(this.jobs.has(guest)||service.state(guest).mode!=='idle')throw Error('请先停止当前录制或回放');
  const key=createHash('sha256').update(binding.key).digest('hex')+'-'+kind;
  const pair=action==='auto'?{}:this.library()[key]||{};
  const start=now();
  const limit=action==='auto'?(kind==='fox'?720000:480000):action==='enter'||action==='leave'?20000:48000;
  let abort;
  const cancelled=new Promise((_,reject)=>{abort=reject;});
  let stopped=false;
  const job={valid,cancel:(reason='已手动停止操作')=>{stopped=true;abort(Error(reason));}};
  this.jobs.set(guest,job);
  const check=()=>{
   if(stopped||this.jobs.get(guest)!==job||!valid()||now()-start>=limit)throw Error('活动已超时或页面状态已改变');
  };
  let monitor=null, pending=null;
  const timer=setInterval(()=>{
   try{
    check();
    if(monitor&&!pending){
     pending=monitor().catch(abort).finally(()=>{pending=null;});
    }
   }catch(e){abort(e);}
  },200);
  const read=async()=>{
   check();
   const s=await inspect(controller);
   check();
   return s;
  };
  const task=async()=>{
   if(action==='auto'){
    const {adapter,enterBoss,foxDelay}=require('./boss-entry');
    const {autoBattle}=require('./activity-battle');
    const invoke=adapter(controller,kind,check);
    const call=async action=>{
     if(!backgroundFlash&&!focused()){
      notify('等待游戏窗口回到前台，请在 10 秒内切回');
      const end=now()+10000;
      while(!focused()&&now()<end){await sleep(150);check();}
      if(!focused())throw Error('游戏窗口不在前台，操作已停止');
     }
     return invoke(action);
    };
    const preparation=kind==='fox'?foxDelay(Date.now()):0;
    if(preparation===null)return '九尾仅在北京时间周四 20:10–20:59 可启动';
    const formation=kind==='beast'?binding.value?.beastFormation:0;
    let enteredHere=false;
    const entry=await enterBoss({kind,call:async action=>{
     const reply=await call(action);
     if(action==='enter'&&reply==='sent')enteredHere=true;
     return reply;
    },now,sleep,notify,reserve,preparation,formation});
    if(entry.message)return entry.message;
    onEntered?.(entry.scene);
    if(kind==='fox'&&!scheduledFox&&retreat!==true)return '已进入九尾。本轮仅进场，不会自动撤退或更改自动战斗';
    const verifyMap=async()=>{
     if(await call('state')!=='inside:'+entry.scene)throw Error('活动地图已变化，已停止');
    };
    const scale=guest.getZoomFactor();
    if(!Number.isFinite(scale)||scale<=0)throw Error('游戏缩放无效');
    const stable=()=>{
     check();
     if(guest.getZoomFactor()!==scale)throw Error('游戏缩放已改变，请重新启动活动');
    };
    const readBoss=async()=>{
     await verifyMap();
     const s=await read();
     if(s.scene!==entry.scene)throw Error('未确认活动地图，已停止');
     return s;
    };
    if(kind==='beast'){
     const result=await require('./beast-controls').capture({scene:entry.scene,call,read:readBoss,notify,now,sleep,check,enteredHere,policy:binding.value?.beastRetreat});
     if(result!==null)return result;
    }
    return autoBattle({kind,flashOnly:scheduledFox,stay:scheduledFox&&!retreat,read:readBoss,check:stable,sleep,now,notify,layoutRevision,
     untilStart:()=>foxDelay(Date.now()),
     enableBattle:()=>call('auto:'+entry.scene),
     beastCall:kind==='beast'?call:null,enteredHere,
     beastConfirm:kind==='beast'?(press=>call(press?'activate:'+entry.scene+':confirm':'inspect:'+entry.scene)):null,
     beastReward:kind==='beast'?(press=>call(press?'activate:'+entry.scene+':reward':'inspect:'+entry.scene)):null,
     frame:()=>call('controls'),
     pressControl(view,eventType){
      stable();
      if(!backgroundFlash&&!focused())throw Error('游戏窗口不在前台，未点击');
      return invoke('press-'+view+'-'+eventType+':'+entry.scene);
     },
     click(x,y,width,height){
      stable();
      if(!focused())throw Error('游戏窗口不在前台，未点击');
      const px=Math.round(x*scale),py=Math.round(y*scale);
      if(px<0||py<0||px>=width*scale||py>=height*scale)throw Error('活动控件超出窗口');
      for(const type of ['mouseDown','mouseUp'])guest.sendInputEvent({type,x:px,y:py,button:'left',clickCount:1});
     }});
   }
   const state=await read();
   if(!Number.isInteger(state.contextId))throw Error('无法识别当前游戏页面');
   const size=()=>guest.executeJavaScript('({width: innerWidth, height: innerHeight})');
   const viewport=await size();
   const zoom=guest.getZoomFactor();
   check();
   if(action==='enter'||action==='leave'){
    const battle=action==='leave';
    if(state.battling!==battle||state.fighting!==battle||(battle&&(!Number.isInteger(state.type)||state.type<=0)))
     throw Error(battle?'请在目标战斗中录制撤退':'请在活动地图中录制开战');
    const verifySize=async()=>{
     const current=await size();
     check();
     if(current.width!==viewport.width||current.height!==viewport.height||guest.getZoomFactor()!==zoom)
      throw Error('录制期间窗口尺寸或缩放变化，请重新录制');
    };
    const verifyCapture=async()=>{
     const [current]=await Promise.all([read(),verifySize()]);
     if(current.contextId!==state.contextId || current.scene!==state.scene ||
        current.battling!==battle || current.fighting!==battle || (battle&&current.type!==state.type))
      throw Error('录制期间场景或战斗状态变化，请重新录制');
    };
    monitor=verifyCapture;
    const actions=await new Promise((resolve,reject)=>{
     let atPress;
     service.captureTap(guest,{
      press(){
       // Verify on mouse-down: the intended click itself can end the fight on mouse-up.
       monitor=null;
       atPress=Promise.all([pending,verifyCapture()]);
       atPress.catch(reject);
      },
      valid:()=>!stopped&&valid()&&controller.readyContexts.has(state.contextId),cancel:job.cancel,complete:actions=>atPress.then(()=>resolve(actions),reject)}).then(()=>{
      if(this.jobs.get(guest)===job)notify('请在游戏中单击一次'+(battle?'撤退':'目标头像')+'，操作会实际生效');
     }).catch(reject);
    });
    check();
    await verifySize();
    check();
    if(actions.length!==2 || Math.abs(actions[1].x-actions[0].x)>.005 ||
       Math.abs(actions[1].y-actions[0].y)>.005)throw Error('请只单击一次，不要拖动');
    const points=actions.map(({x,y,kind,t})=>({x,y,kind,t,dx:0,dy:0}));
    const tap={actions:points,scene:state.scene,type:state.type,zoom,width:viewport.width,height:viewport.height};
    const updated={...this.library(),[key]:{...pair,[action]:tap}};
    atomicWrite(this.file,JSON.stringify(updated));
    this.saved=updated;
    return '已保存'+(battle?'撤退':'开战')+'单击，场景 '+state.scene;
   }
   const enter=action==='native'?null:pair.enter;
   const leave=pair.leave;
   if(!leave||(!enter&&action!=='native'))throw Error('请先完成此角色的单击录制');
   function dimensions(tap,size,factor){
    if(tap.width!==size.width||tap.height!==size.height||tap.zoom!==factor||tap.scene!==state.scene)
     throw Error('地图、窗口尺寸或缩放已改变，请恢复录制环境');
   }
   dimensions(leave,viewport,zoom);
   if(enter)dimensions(enter,viewport,zoom);
   const replay=async(tap,guard)=>{
    guard();
    if(controller.readyContexts.size!==1||!controller.readyContexts.has(state.contextId))throw Error('游戏上下文已变化');
    const current=await read();
    const leaving=tap===leave;
    if(current.contextId!==state.contextId || current.scene!==state.scene ||
      current.fighting!==leaving || current.battling!==leaving || (leaving&&current.type!==leave.type))
     throw Error('战斗状态变化，未回放');
    await service.replayTap(guest,tap.actions,(size,factor)=>{
     check();guard();dimensions(tap,size,factor);
     if(!controller.readyContexts.has(state.contextId))throw Error('游戏上下文已变化');
    });
   };
   notify('等待战斗，切出当前标签可停止');
   return oneRound({enter,leave,read,valid:()=>!stopped&&this.jobs.get(guest)===job&&valid(),now,sleep,replay});
  };
  const stop=()=>job.cancel('游戏页面已关闭，操作已停止');
  const navigate=(_event,_url,_inPlace,isMainFrame)=>{
   if(kind==='beast'&&action==='auto'&&isMainFrame===false)return;
   job.cancel('游戏页面正在跳转，操作已停止');
  };
  guest.once('destroyed',stop);
  guest.on('did-start-navigation',navigate);
  try{
   return await Promise.race([task(),cancelled]);
  }finally{
   clearInterval(timer);
   guest.removeListener('destroyed',stop);
   guest.removeListener('did-start-navigation',navigate);
   this.jobs.delete(guest);
   service.stop(guest);
  }
 }
}
module.exports.ActivityRounds=ActivityRounds;
