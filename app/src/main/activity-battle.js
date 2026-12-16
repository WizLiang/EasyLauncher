'use strict';

const controlReasons=new Map([
 ['retreat-dialog','九尾撤退按钮上有游戏弹窗，请手动核对战斗状态'],
 ['portrait-dialog','通灵兽头像上有游戏弹窗，请关闭后重试'],
 ['no-retreat','已进入战斗，未识别到撤退按钮'],['no-confirm','已看到撤退提示，未找到确认按钮'],
 ['no-label','未找到剩余攻击次数文字'],['no-count','未读到剩余次数数字'],['no-timer','未找到副本倒计时'],
 ['no-title','未确认通灵兽名称'],['no-portrait','未找到可点击的通灵兽头像'],['hud-multiple','面板上出现多个候选控件'],
 ['stage-limit','活动界面元素过多'],['covered','游戏内按钮被遮挡或不可点击'],
 ['page-covered','游戏网页上有遮挡，请关闭浮层'],['outside','按钮不在可见游戏区域内'],['aspect','游戏画布与显示区域比例不一致'],
 ['frame','无法确认游戏内页位置'],['control-error','读取游戏控件失败']
]);

async function autoBattle({kind,read,frame,check,click,notify,sleep,now}){
 if(!['beast','fox'].includes(kind))throw Error('活动无效');
 const initial=await read();
 const beast=kind==='beast';
 const matches=(s,battle)=>s.contextId===initial.contextId&&s.scene===initial.scene&&
  s.battling===battle&&s.fighting===battle;
 let type,target;
 function failed(fallback){
  throw Error((controlReasons.get(target?.reason)||fallback)+'，已重试 2 次，已停止');
 }
 // Retry observations only. Every new sample must still belong to this battle.
 async function observe(required){
  for(let attempt=0;attempt<=2;attempt++){
   if(attempt)await sleep(400);
   check();
   const s=await read();
   if(s.contextId!==initial.contextId||s.scene!==initial.scene)throw Error('活动地图已变化，已停止');
   if(s.fighting&&type!==undefined&&type!==s.type)throw Error('战斗类型已变化，已停止');
   if(required&&!matches(s,required==='fight'||required==='confirm'))throw Error('战斗状态变化，未点击');
   target=await frame();
   check();
   const view=target?.view||'unknown';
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
 async function waitFor(expected,ms,hold=180){
  const end=now()+ms;
  let previous,since,started=false,retries=0;
  for(;;){
   const view=await observe(started?'fight':null);
   if(expected.includes('fight')&&view==='fight')started=true;
   if(view!==previous){previous=view;since=now();}
   if(expected.includes(view)&&now()-since>=hold)return view;
   // Give a late first sighting its full stability interval, including the 3s battle hold.
   if(now()>=end&&!expected.includes(view)){
    if(retries===2)break;
    retries++;
    await sleep(400);
   }else await sleep(220);
  }
  const stage={fight:'开战或撤退按钮',confirm:'撤退提示',reward:'通灵兽奖励'};
  failed('无法确认'+(stage[expected[0]]||'剩余攻击次数'));
 }
 async function press(view){
  const previous=target;
  for(let i=0;i<2;i++){
   if(await observe(view)!==view)throw Error('画面已变化，未点击');
   if(['x','y','width','height'].some(k=>target[k]!==previous[k]))throw Error('活动控件位置已变化，未点击');
  }
  // frame() crosses the Flash boundary. The fight can finish during its last sample.
  const current=await read();
  const battle=view==='fight'||view==='confirm';
  if(!matches(current,battle)||(battle&&current.type!==type))throw Error('战斗状态变化，未点击');
  const {x,y,width,height}=target;
  if(![x,y,width,height].every(Number.isFinite)||x<=0||y<=0||x>=width||y>=height)throw Error('活动控件位置无效，未点击');
  check();
  click(x,y,width,height);
 }
 let left=1;
 if(beast){
  const map=await waitFor(['map0','map1','map2'],5000);
  left=Number(map.slice(-1));
  if(!left)return '通灵兽剩余攻击次数为 0，未开战';
 }
 while(left>0){
  if(beast){
   notify('通灵兽剩余 '+left+' 次，准备点击头像');
   await press('map'+left);
   notify('已点击通灵兽头像，等待开战');
  }else notify('等待九尾原生自动战斗，请保持当前活动在前台');
  await waitFor(['fight'],45000,3000);
  notify('已检测到持续战斗 3 秒，正在核对撤退提示');
  await press('fight');
  await waitFor(['confirm'],5500);
  await press('confirm');
  if(!beast)return '已点击撤退确认，请在游戏内核对九尾奖励';
  await waitFor(['reward'],16000);
  await press('reward');
  left--;
  await waitFor(['map'+left],9000);
 }
 return '已确认通灵兽奖励，剩余攻击次数为 0';
}
module.exports={autoBattle};
