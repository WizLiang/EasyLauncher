'use strict';

// The reward and its counter are updated independently by the game.
const rewardWaitMs=45000,settlementWaitMs=60000;
const retryIntervalMs=2000;

// Armed only after a verified close. The adapter also checks the original
// panel and button by object identity at dispatch, never screen coordinates.
function rewardRetry({now,check,notify,send}){
 const end=now()+settlementWaitMs;
 let next=now()+retryIntervalMs,armed=true,reported=false;
 return async visible=>{
  if(!visible||now()>=end)armed=false;
  if(!armed||now()<next)return;
  check();
  const result=await send();
  check();
  if(result!=='sent'){armed=false;return;}
  next=now()+retryIntervalMs;
  if(!reported)notify('同一通灵兽奖励弹窗仍在，正在重试关闭');
  reported=true;
 };
}

// Leave and go home are separate commands. Acknowledging either command
// does not confirm arrival. Never replay a command with an uncertain result.
async function finishBeast({call,scene,check,now,sleep,notify},message){
 check();
 let result=await call('leave:'+scene);
 if(result==='busy'){
  const until=now()+8000;
  while(result==='busy'&&now()<until){
   await sleep(400);
   check();
   result=await call('leave:'+scene);
  }
 }
 if(result!=='sent')return message+'，未确认退图，请手动返回木叶村';
 notify('已请求退出通灵兽副本，等待返回木叶村');
 const end=now()+45000;
 let landing,requested=false;
 while(now()<end){
  await sleep(500);
  check();
  const state=await call('return-state:'+scene);
  check();
  if(state==='village')return message+'，已返回木叶村';
  if(state==='moving'||state==='waiting'){landing=null;continue;}
  if(!/^outside:[1-9]\d*$/.test(state))break;
  if(requested)continue;
  if(state!==landing){landing=state;continue;}
  // The adapter checks the same landing scene again immediately before travel.
  if(await call('home:'+scene+':'+state.slice(8))!=='sent')break;
  requested=true;
  notify('已退出通灵兽副本，正在返回木叶村');
 }
 return message+'，回村未确认，请手动返回木叶村';
}

const confirmReasons=new Map([
 ['confirm-dialog','撤退确认框上有其他弹窗，请手动核对'],
 ['confirm-covered','撤退确认按钮被遮挡，点击会由其他控件接收'],
 ['confirm-child','撤退确认按钮内另有可点击控件，未操作'],
 ['confirm-detached','撤退确认按钮不在当前战斗面板内，未操作'],
 ['confirm-disabled','撤退确认按钮当前不可用，未操作'],
 ['confirm-unknown','撤退确认时未能核对其他游戏弹窗，未操作'],
 ['reward-dialog','通灵兽奖励弹窗上有其他弹窗，请手动核对'],
 ['reward-covered','通灵兽奖励的确定按钮被其他控件遮挡'],
 ['reward-child','通灵兽奖励按钮内另有可点击控件，未操作'],
 ['reward-disabled','通灵兽奖励面板或确定按钮当前不可用'],
 ['reward-ambiguous','检测到多个通灵兽奖励面板，未操作'],
 ['reward-open','通灵兽奖励弹窗尚未关闭，请手动核对'],
 ['reward-unverified','通灵兽奖励弹窗或剩余攻击次数未确认'],
 ['no-reward','未能再次确认通灵兽奖励弹窗']
]);

function damaged(text,policy){
 const match=/^(\d{1,15})\/(\d{1,15})$/.exec(text);
 if(!match)return false;
 const hp=Number(match[1]),max=Number(match[2]);
 return hp>0&&hp<max&&(policy==='damage'||(policy==='below447'&&hp<447*10**(String(max).length-3)));
}

// The native bridge re-resolves the control and checks the scene again at dispatch.
async function capture({scene,call,read,notify,now,sleep,check,enteredHere=false,policy='damage'}){
 const inspect='inspect:'+scene;
 let sample=await call(inspect);
 for(let i=0;i<12&&['unknown','missing','no-timer','no-timer:map2','no-count'].includes(sample);i++){
  await sleep(350);sample=await call(inspect);
 }
 const finish=message=>finishBeast({call,scene,check,now,sleep,notify},message);
 if(sample==='map0'){
  const message='通灵兽剩余攻击次数为 0，未开战';
  return enteredHere?finish(message):message;
 }
 if(sample==='native:reward:'||confirmReasons.has(sample)&&sample.startsWith('reward-'))
  throw Error('上一次通灵兽奖励弹窗尚未处理，请手动确认后再检查');
 if(!/^native:map[12]:$/.test(sample)){
  if(policy==='below447')throw Error('无法直读通灵兽血量，已停止');
  if(sample==='portrait-dialog'||sample==='no-timer'||sample==='no-timer:map2')throw Error('请确认通灵兽倒计时和游戏弹窗');
  return null;
 }
 const initial=await read();
 const state=async()=>{
  check();
  const s=await read();
  if(s.scene!==scene||s.contextId!==initial.contextId)throw Error('通灵地图或角色已变化');
  return s;
 };
 const send=async action=>{
  check();
  const result=await call(action);
  if(result!=='sent')throw Error(confirmReasons.get(result)||'未确认通灵操作结果，已停止');
 };
 let left=Number(sample.slice(-2,-1));
 while(left>0){
  const before=await state();
  if(before.battling||before.fighting||await call(inspect)!=='native:map'+left+':')
   throw Error('头像或次数已变化，未开战');
  notify('通灵兽剩余 '+left+' 次，直接点击头像');
  await send('activate:'+scene+':map'+left);
  let end=now()+90000;
  let type,asked=false,confirmed=false,settling=false,claimed=false,done=false,blocked,retry;
  while(now()<end){
   await sleep(300);
   const s=await state();
   const view=await call(inspect);
   if(retry)await retry(!s.battling&&!s.fighting&&view==='native:reward:');
   if(s.battling!==s.fighting)continue;
   if(s.battling){
    if(settling||!Number.isInteger(s.type)||s.type<=0||type!==undefined&&type!==s.type)
     throw Error('通灵战斗类型已变化，已停止');
    if(asked&&!confirmed&&confirmReasons.has(view)&&blocked!==view){
     blocked=view;
     notify(confirmReasons.get(view));
    }
    if(view==='native:confirm:'&&asked&&!confirmed){
     await send('activate:'+scene+':confirm');
     confirmed=true;
     notify('已确认撤退，等待通灵兽奖励');
    }else if(view.startsWith('native:fight:')&&!asked){
     if(type===undefined){
      type=s.type;
      await send('auto:'+scene);
      notify(policy==='damage'?'等待通灵兽掉血':'等待通灵兽血量达到撤退条件');
     }
     if(!damaged(view.slice(13),policy))continue;
     const again=await state();
     if(!again.battling||!again.fighting||again.type!==type)throw Error('战斗状态变化，未撤退');
     const latest=await call(inspect);
     if(!latest.startsWith('native:fight:')||!damaged(latest.slice(13),policy))continue;
     await send('activate:'+scene+':fight');
     asked=true;
     notify('已点击撤退，等待确认框');
    }
   }else if(type!==undefined){
    if(!settling){settling=true;end=now()+rewardWaitMs;}
    if(!claimed && view.startsWith('reward-') && confirmReasons.has(view) && blocked!==view){
     blocked=view;
     notify(confirmReasons.get(view));
    }
    if(view==='native:reward:'&&!claimed){
     await send('activate:'+scene+':reward');
     claimed=true;
     // A slow fight must not use up the time reserved for the counter.
     // The enclosing activity deadline and cancellation still take priority.
     end=now()+settlementWaitMs;
     retry=rewardRetry({now,check,notify,send:()=>call('retry-reward:'+scene)});
     notify('已请求关闭通灵兽奖励弹窗，核对剩余攻击次数');
    }else if(claimed&&view===(left===1?'map0':'native:map1:')){
     done=true;break;
    }
   }
  }
  if(!done)throw Error(claimed?'奖励后剩余次数未确认，已停止':asked?'撤退或结算未确认，已停止':'通灵战斗或血量未确认，已停止');
  left--;
 }
 return finish('已确认通灵兽奖励，剩余攻击次数为 0');
}
module.exports={capture,damaged,confirmReasons,rewardWaitMs,settlementWaitMs,rewardRetry,finishBeast};
