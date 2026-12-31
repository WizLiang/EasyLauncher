'use strict';

const {confirmReasons,rewardWaitMs,settlementWaitMs,rewardRetry,finishBeast}=require('./beast-controls');
// Only explicit counts can contradict the separate control frame. Older
// adapters can report a missing timer without providing a count.
const rewardCounts=new Map([
 ['map0',0],['native:map1:',1],['hud:map1:',1],
 ['native:map2:',2],['hud:map2:',2],['no-timer:map2',2]
]);
const controlReasons=new Map([
 ['no-fox-count','未读到九尾剩余次数'],['no-auto','未找到九尾自动战斗标签'],
 ['auto-unknown','未确认九尾自动战斗勾选状态'],['auto-dialog','九尾自动战斗上有弹窗'],
 ['retreat-dialog','撤退按钮上有游戏弹窗，请手动核对战斗状态'],
 ...confirmReasons,
 ['portrait-dialog','通灵兽头像上有游戏弹窗，请关闭后重试'],
 ['portrait-blocked','旧桥接报告头像区域由其他控件接收'],
 ['portrait-empty','已找到头像，但没有找到能接收点击的位置'],
 ['no-retreat','已进入战斗，未识别到撤退按钮'],['no-confirm','已看到撤退提示，未找到确认按钮'],
 ['no-label','未找到剩余攻击次数文字'],['no-count','未读到剩余次数数字'],['no-timer','未找到副本倒计时'],
 ['no-title','未确认通灵兽名称'],['no-portrait','未找到可点击的通灵兽头像'],['hud-multiple','面板上出现多个候选控件'],
 ['stage-limit','活动界面元素过多'],['covered','游戏内按钮被遮挡或不可点击'],
 ['page-covered','游戏网页上有遮挡，请关闭浮层'],['outside','按钮不在可见游戏区域内'],['aspect','游戏画布与显示区域比例不一致'],
 ['frame','无法确认游戏内页位置'],['control-error','读取游戏控件失败']
]);

for(const [mode,label] of [['named','名称'],['layout','布局']]){
 for(const [code,reason] of Object.entries({layer:'控件分层',listener:'头像没有点击监听',label:'次数文字接收点击',
  scene:'场景层接收点击',button:'其他按钮接收点击',ancestor:'上层控件监听点击',parent:'父容器接收点击'})){
  controlReasons.set('portrait21-'+mode+'-'+code,'通灵桥接21，按'+label+'定位头像，'+reason);
 }
}

async function autoBattle({kind,stay=false,flashOnly=false,enableBattle,read,frame,check,click,pressControl,beastConfirm,beastReward,beastCall,enteredHere=false,notify,sleep,now,untilStart=()=>0,layoutRevision=()=>0}){
 if(!['beast','fox'].includes(kind))throw Error('活动无效');
 let revision=layoutRevision();
 const initial=await read();
 const beast=kind==='beast';
 const matches=(s,battle)=>s.contextId===initial.contextId&&s.scene===initial.scene&&
  s.battling===battle&&s.fighting===battle;
 let type,target,panel=null;
 function failed(fallback){
  const prefix=target?.reason==='retreat-dialog'?(beast?'通灵兽':'九尾'):'';
  if(panel?.view==='reward'&&target?.reason==='covered')throw Error('通灵兽奖励按钮被遮挡或不可点击，已重试 2 次，已停止');
  throw Error(prefix+(controlReasons.get(target?.reason)||fallback)+'，已重试 2 次，已停止');
 }
 // Retry observations only. Every new sample must still belong to this battle.
 let awaitingFight=false,battleSince,lastNotice;
 async function controls(s){
  // The portrait, retreat prompt and reward can use different UI versions.
  // Bind to the native panel only for this step, never a later fight.
  if(panel?.probe){
   if(!matches(s,panel.view==='confirm'))return {view:'unknown'};
   const state=await panel.probe(false);
   check();
   // The map counter can update behind the open reward. Confirm that the
   // native dialog went away before accepting the next map observation.
   if(panel.closing){
    if(state==='native:reward:')return {view:'unknown',reason:'reward-open'};
    if(state==='portrait-dialog')return {view:'unknown',reason:'reward-dialog'};
    if(typeof state==='string' && state.startsWith('reward-'))return {view:'unknown',reason:state};
    // Missing legacy HUD fields occur after the native box scan. A broken
    // bridge or a conflicting native count is not evidence of dismissal.
    // A HUD-only reading still requires a stable matching control frame
    // and the usual preflight before another attack.
    const count=rewardCounts.get(state);
    if(count!==undefined&&count!==panel.remaining)return {view:'unknown',reason:'reward-count',count};
    if(count===undefined&&!['missing','no-count','no-timer'].includes(state))
     return {view:'unknown',reason:'reward-unverified'};
    return frame();
   }
   if(state==='native:'+panel.view+':'){
    panel.pinned=true;
    return {view:panel.view,native:true};
   }
   if(typeof state==='string' && state.startsWith(panel.view+'-')){
    panel.pinned=true;
    return {view:'unknown',reason:state};
   }
   // A disappearing native prompt must never redirect us to a different button.
   if(panel.pinned)return {view:'unknown',reason:'no-'+panel.view};
  }
  return frame();
 }
 async function settleLayout(){
  if(revision===layoutRevision())return;
  notify('窗口尺寸已变化，正在重新定位活动控件');
  const end=now()+5000;
  do{
   check();
   if(now()>=end)throw Error('窗口尺寸持续变化，未点击');
   revision=layoutRevision();
   await sleep(350);
   check();
  }while(revision!==layoutRevision());
 }
 async function observe(required){
  for(let attempt=0;attempt<=2;attempt++){
   if(attempt)await sleep(400);
   await settleLayout();
   check();
   const s=await read();
   if(s.contextId!==initial.contextId||s.scene!==initial.scene)throw Error('活动地图已变化，已停止');
   if(panel?.closing&&s.battling&&s.fighting)throw Error('核对通灵兽奖励时已进入其他战斗，已停止');
   if(s.fighting&&type!==undefined&&type!==s.type)throw Error('战斗类型已变化，已停止');
   if(required&&!matches(s,required==='fight'||required==='confirm'))throw Error('战斗状态变化，未点击');
   target=await controls(s);
   check();
   if(revision!==layoutRevision())continue;
   const view=target?.view||'unknown';
   if(beast && awaitingFight){
    const fighting=matches(s,true);
    if(fighting)battleSince=battleSince??now();
    else battleSince=undefined;
    const message=fighting?(view==='fight'?'已进入战斗，已定位撤退按钮':
     controlReasons.get(target?.reason)||'已进入战斗，等待撤退按钮加载'):
     (s.battling||s.fighting||view==='fight'?'战斗状态正在同步':'');
    if(message && message!==lastNotice)notify(message);
    lastNotice=message;
   }
   if(required&&view==='unknown')continue;
   if(required&&view!==required)throw Error('画面已变化，未点击');
   const battle=view==='fight'||view==='confirm';
   if(!matches(s,battle))return 'unknown';
   if(battle){
    if(!Number.isInteger(s.type)||s.type<=0)return 'unknown';
    type=s.type;
   }
   return view;
  }
  failed('无法重新确认活动控件');
 }
 function settlementReason(){
  if(target?.view==='reward'||target?.reason==='reward-open')return '奖励弹窗仍未关闭';
  const count=target?.count??(/^map[012]$/.test(target?.view)?Number(target.view.slice(-1)):null);
  if(count!==null&&count!==panel.remaining)return '奖励弹窗关闭后，剩余攻击次数仍为 '+count+'，预期为 '+panel.remaining;
  if(target?.reason==='reward-unverified')return '未能确认奖励弹窗是否关闭和剩余攻击次数';
  if(target?.reason==='reward-dialog')return '奖励弹窗状态受其他弹窗影响';
  return controlReasons.get(target?.reason)||'奖励弹窗关闭后，剩余攻击次数未稳定';
 }
 async function waitFor(expected,ms,hold=180){
  const start=now(),end=start+ms;
  // Allow a late control its full hold and two retries, but bound unstable views.
  const latest=end+hold+2*400+2*220;
  let previous,since,started=false,retries=0,slow=false;
  for(;;){
   const view=await observe(started?'fight':null);
   if(now()>latest)break;
   if(expected.includes('fight')&&view==='fight')started=true;
   if(view!==previous){previous=view;since=now();}
   if(expected.includes(view)&&now()-(battleSince??since)>=hold)return view;
   if(panel?.retry){
    const visible=panel.pinned?target?.reason==='reward-open':
     view==='reward'&&target.flash===panel.event;
    await panel.retry(visible);
   }
   // A delayed counter alone never authorizes another close.
   if(panel?.closing&&!slow&&now()-start>=9000){
    slow=true;
    notify('通灵兽结算较慢，'+settlementReason()+'，继续核对');
   }
   // Give a late first sighting its full stability interval, including the 3s battle hold.
   if(now()>=end&&!expected.includes(view)){
    if(retries===2)break;
    retries++;
    await sleep(400);
   }else await sleep(slow?500:220);
  }
  if(panel?.closing)throw Error('通灵兽结算超时，'+settlementReason()+'，已停止');
  const stage={fight:'开战或撤退按钮',confirm:'撤退提示',reward:'通灵兽奖励'};
  failed('无法确认'+(stage[expected[0]]||(beast?'剩余攻击次数':'九尾自动战斗或剩余次数')));
 }
 // Only retry the preflight. Once input is sent there is no resize retry.
 async function press(view,retries=2){
  const sampled=revision;
  async function relocate(){
   if(!retries)throw Error('窗口尺寸持续变化，未点击');
   if(await observe(view)!==view)throw Error('画面已变化，未点击');
   return press(view,retries-1);
  }
  const previous=target;
  for(let i=0;i<2;i++){
   if(await observe(view)!==view)throw Error('画面已变化，未点击');
   if(sampled!==revision)return relocate();
   if(['x','y','width','height','direct','flash','native'].some(k=>target[k]!==previous[k]))throw Error('活动控件位置已变化，未点击');
  }
  // frame() crosses the Flash boundary. The fight can finish during its last sample.
  const current=await read();
  const battle=view==='fight'||view==='confirm';
  if(!matches(current,battle)||(battle&&current.type!==type))throw Error('战斗状态变化，未点击');
  if(sampled!==layoutRevision())return relocate();
  if(target.native){
   if(!beast || !panel?.pinned || panel.view!==view || !panel.probe)
    throw Error('通灵兽弹窗已变化，未操作');
   check();
   const sent=await panel.probe(true);
   if(sent!=='sent')throw Error(controlReasons.get(sent)||
    (view==='reward'?'通灵兽奖励弹窗关闭结果不明，请手动核对':'通灵兽撤退确认结果不明，请手动核对'));
   return;
  }
  if(target.flash){
   const allowed=beast?/^(map[12]|fight|confirm|reward)$/:/^(fight|confirm|fox(On|Off)[12])$/;
   if(!allowed.test(view)||!pressControl||!['click','mouseDown'].includes(target.flash))throw Error('Flash 控件无效，未操作');
   check();
   const sent=await pressControl(view,target.flash);
   if(sent!=='sent')throw Error(controlReasons.get(sent)||'未确认 Flash 控件操作，已停止');
   if(!beast && view==='confirm')notify('已向撤退确认按钮发送点击，等待游戏返回');
   return;
  }
  if(flashOnly)throw Error('未识别九尾 Flash 控件，未点击');
  const {x,y,width,height}=target;
  if(![x,y,width,height].every(Number.isFinite)||x<=0||y<=0||x>=width||y>=height)throw Error('活动控件位置无效，未点击');
  check();
  if(target.direct){
   if(!beast||!/^(map[12]|fight)$/.test(view)||!pressControl||!['click','mouseDown'].includes(target.direct))
    throw Error('控件事件无效，未点击');
   const label=view==='fight'?'撤退按钮':'头像';
   notify('准备向'+label+'发送'+(target.direct==='click'?'点击':'鼠标按下')+'事件');
   if(await pressControl(view,target.direct)!=='sent')
    throw Error('未确认'+label+'点击结果，请检查战斗状态');
   return;
  }
  click(x,y,width,height);
 }
 async function handlePanel(view,probe,timeout,remaining){
  panel=beast?{view,probe,pinned:false,remaining}:null;
  try{
   await waitFor([view],timeout);
   await press(view);
   if(view==='reward'){
    notify('已请求关闭通灵兽奖励弹窗，核对剩余攻击次数');
    if(!panel.pinned)panel.probe=null;
    panel.closing=true;
    if(beastCall&&(panel.pinned||target.flash)){
     panel.event=target.flash;
     panel.retry=rewardRetry({now,check,notify,send:()=>beastCall('retry-reward:'+initial.scene)});
    }
    await waitFor(['map'+remaining],settlementWaitMs);
   }
  }finally{panel=null;}
 }
 async function retreat(){
  awaitingFight=true;
  await waitFor(['fight'],45000,3000);
  awaitingFight=false;
  battleSince=undefined;
  lastNotice=undefined;
  notify('已检测到持续战斗 3 秒，正在核对撤退提示');
  await press('fight');
  if(beast)notify('已点击撤退，等待确认框');
  await handlePanel('confirm',beastConfirm,5500);
 }
 if(!beast){
  // The game keeps auto-battle enabled after retreat. Restore only a switch
  // turned on by this run, and only after a verified decrease in attempts.
  let changed=false,attempts=0,mapAuto=false;
  try{
   if(!initial.battling&&!initial.fighting){
    notify('已进入九尾，正在核对自动战斗和剩余次数');
    const view=await waitFor(['fox0','foxOff1','foxOff2','foxOn1','foxOn2','fight'],5000);
    if(view==='fox0')return '九尾剩余次数为 0，未开战';
    if(view!=='fight'){
     attempts=Number(view.slice(-1));
     if(view.startsWith('foxOff')){
      if(untilStart()===null)throw Error('九尾活动时间已结束');
      await press(view);
      changed=true;
      await waitFor(['foxOn'+attempts,'fight'],4000);
     }
     mapAuto=true;
    }
   }
   if(stay&&!mapAuto){
    const current=await read();
    check();
    if(!matches(current,true)||!enableBattle||await enableBattle()!=='sent')
     throw Error('未确认九尾战斗自动设置，请在游戏中核对');
    notify('九尾已请求开启本场自动战斗，战后核对地图剩余次数');
    const end=now()+180000;
    for(;;){
     await sleep(900);
     check();
     const battle=await read();
     check();
     if(matches(battle,false))break;
     if(battle.contextId!==initial.contextId||battle.scene!==initial.scene)throw Error('九尾地图已变化，已停止');
     if(now()>=end)throw Error('九尾战斗未结束，请核对剩余次数');
    }
    const back=await waitFor(['fox0','foxOn1','foxOff1','fight'],8000);
    if(back==='fox0')return '九尾剩余次数为 0，等待回村';
    if(back==='foxOff1'){
     if(untilStart()===null)throw Error('九尾活动时间已结束');
     await press(back);
     await waitFor(['foxOn1','fight'],4000);
    }
   }
   if(stay)return '已进入九尾，保持免费自动战斗，等待活动结束后回村';
   let delay=untilStart();
   if(delay>0)notify('九尾自动战斗已开启，等待 20:20 开战');
   while(delay>0){
    await sleep(Math.min(2000,delay));
    check();
    const s=await read();
    if(s.contextId!==initial.contextId||s.scene!==initial.scene)throw Error('九尾地图已变化，已停止');
    delay=untilStart();
   }
   if(delay===null)throw Error('九尾活动时间已结束');
   notify('等待九尾原生自动战斗，切换标签后仍会继续');
   await retreat();
   if(!changed)return '已点击撤退确认，保留原有自动战斗设置，请核对剩余次数';
   notify('已确认撤退，等待返回九尾地图核对剩余次数');
   const back=await waitFor(attempts===2?['foxOn1','foxOff1','fox0']:['fox0'],18000);
   if(back==='fox0')return '已返回九尾地图，剩余次数为 0，请核对奖励';
   if(back==='foxOn1'){
    await press(back);
    await waitFor(['foxOff1'],3500);
   }
   return '已返回九尾地图，自动战斗已关闭，剩余 1 次，请核对奖励';
  }catch(error){
   if(changed)throw Error(error.message+'。请手动核对九尾自动战斗开关和剩余次数');
   throw error;
  }
 }
 const map=await waitFor(['map0','map1','map2'],5000);
 let left=Number(map.slice(-1));
 const finish=message=>beastCall?finishBeast({call:beastCall,scene:initial.scene,check,now,sleep,notify},message):message;
 if(!left){
  const message='通灵兽剩余攻击次数为 0，未开战';
  return enteredHere?finish(message):message;
 }
 while(left>0){
  notify('通灵兽剩余 '+left+' 次，准备点击头像');
  await press('map'+left);
  notify('已点击通灵兽头像，等待开战');
  await retreat();
  notify('已发送撤退确认，等待通灵兽奖励弹窗');
  await handlePanel('reward',beastReward,rewardWaitMs,left-1);
  left--;
 }
 return finish('已确认通灵兽奖励，剩余攻击次数为 0');
}
module.exports={autoBattle};
