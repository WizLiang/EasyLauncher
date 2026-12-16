'use strict';

const controlReasons=new Map([
 ['no-label','未找到剩余攻击次数文字'],['no-count','未读到剩余次数数字'],['no-timer','未找到副本倒计时'],
 ['no-title','未确认通灵兽名称'],['no-portrait','未找到可点击的通灵兽头像'],['hud-multiple','面板上出现多个候选控件'],
 ['stage-limit','活动界面元素过多'],['covered','活动控件被遮挡'],['aspect','游戏画布与显示区域比例不一致'],
 ['frame','无法确认游戏内页位置'],['control-error','读取游戏控件失败']
]);

async function autoBattle({kind,read,frame,check,click,notify,sleep,now}){
 if(!['beast','fox'].includes(kind))throw Error('活动无效');
 const initial=await read();
 const beast=kind==='beast';
 const matches=(s,battle)=>s.contextId===initial.contextId&&s.scene===initial.scene&&
  s.battling===battle&&s.fighting===battle;
 let type,target;
 async function observe(){
  check();
  const s=await read();
  if(s.contextId!==initial.contextId||s.scene!==initial.scene)throw Error('活动地图已变化，已停止');
  if(s.fighting&&type!==undefined&&type!==s.type)throw Error('战斗类型已变化，已停止');
  target=await frame();
  const view=target?.view||'unknown';
  check();
  const battle=view==='fight'||view==='confirm';
  if(!matches(s,battle))return 'unknown';
  if(battle){
   if(!Number.isInteger(s.type)||s.type<=0) return 'unknown';
   type=s.type;
  }
  return view;
 }
 async function waitFor(expected,ms,hold=180){
  const end=now()+ms;
  let previous,since,started=false;
  while(now()<end){
   const view=await observe();
   if(expected.includes('fight')){
    if(view==='fight')started=true;
    else if(started)throw Error('战斗中断或画面变化，已停止');
   }
   if(view!==previous){previous=view;since=now();}
   if(expected.includes(view)&&now()-since>=hold)return view;
   await sleep(220);
  }
  if(controlReasons.has(target?.reason))throw Error(controlReasons.get(target.reason)+'，已停止');
  const stage={fight:'开战',confirm:'撤退提示',reward:'通灵兽奖励'};
  throw Error('无法确认'+(stage[expected[0]]||'剩余攻击次数')+'控件，已停止，请核对游戏画面');
 }
 async function press(view){
  const previous=target;
  if(await observe()!==view)throw Error('画面已变化，未点击');
  const current=await read();
  check();
  const battle=view==='fight'||view==='confirm';
  if(!matches(current,battle)||(battle&&type!==current.type))throw Error('战斗状态变化，未点击');
  const point=await frame();
  check();
  if(!point||[previous,target].some(t=>t?.view!==point.view||t.x!==point.x||t.y!==point.y||
    t.width!==point.width||t.height!==point.height))throw Error('活动控件位置已变化，未点击');
  if(![point.x,point.y,point.width,point.height].every(Number.isFinite)||
     point.x<=0||point.y<=0||point.x>=point.width||point.y>=point.height)throw Error('活动控件位置无效，未点击');
  click(point.x,point.y,point.width,point.height);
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
