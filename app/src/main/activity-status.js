'use strict';
const {names,modeOf}=require('./activity-modes');
const labels={off:'未启用',waiting:'等待开放',ready:'可检查',running:'运行中',stopped:'手动停止',
 uncertain:'结果待核对',completed:'今日已完成',exhausted:'次数用尽',skipped:'异常跳过'};
const day=86400000,offset=28800000;
function weekly(now,days,time,end){
 const midnight=Math.floor((now+offset)/day)*day-offset;
 const [hour,minute]=time.split(':').map(Number);
 for(let i=0;i<=7;i++){
  const date=midnight+i*day;
  if(days.includes(new Date(date+offset).getUTCDay())&&now<date+end*60000)return date+(hour*60+minute)*60000;
 }
 return null;
}
function warMessage(gvg,key,now){
 if(!gvg)return '';
 const kind=key==='autoCross'?'cross':'war';
 const entry=gvg.history?.get(kind+':'+gvg.currentRound);
 if(entry?.day===Math.floor((now+offset)/day)&&entry.stopped)return entry.message;
 const text=gvg.message||'';
 if(/手动停止/.test(text)||text.startsWith(kind==='war'?'跨服':'忍界'))return '';
 return text;
}
function monitor(b,state,now){
 const v=b.value,p=b.priority,manual=v.beastMode==='manual';
 const starts={autoEscort:state.escort.start,battlefield:state.windows.battlefield.start,arena:state.windows.arena.start,
  autoWar:weekly(now,[3,6],'19:30',1380),autoCross:weekly(now,[0,1,2,3,4,5,6],'19:00',1380),
  beast:weekly(now,manual?v.captureDays:[0,1,2,3,4,5,6],manual?v.captureTime:'18:00',1380),
  fox:weekly(now,[4],'20:10',1235)};
 const statuses={};
 let timedCount=0,next=null;
 for(const key of v.activityOrder){
  const mode=modeOf(v,key),start=starts[key],id=names[key];
  const reason=key==='fox'?b.foxMessage:key==='autoEscort'?state.escort.status:key==='beast'?state.captureStatus:
   key==='autoWar'||key==='autoCross'?warMessage(b.gvg,key,now):'';
  let code=start>now?'waiting':'ready';
  if(state.windows[key]?.finished||key==='autoEscort'&&state.escort.finished)code='completed';
  if(key==='beast'&&state.captureFinished||/次数已用完/.test(reason))code='exhausted';
  else if(state.windows[key]?.stopped||/手动停止/.test(reason))code='stopped';
  else if(/待确认|待核对|仍在途/.test(reason))code='uncertain';
  else if(/异常|失败|本轮跳过押镖/.test(reason))code='skipped';
  if(key==='fox')code=b.foxRecord?.(now)||(start<=now?'ready':'waiting');
  if(mode==='off')code='off';
  if(p?.owner?.key===key)code=p.owner.manualStop?'stopped':'running';
  const checking=key==='fox'&&mode==='timed'&&code==='ready';
  const label=checking?(reason||'等待首次检查'):labels[code];
  statuses[id]={mode,code,label,start,reason:reason||''};
  if(mode!=='timed')continue;
  timedCount++;
  if(start!=null&&['waiting','ready'].includes(code)&&(!next||Math.max(start,now)<Math.max(next.start,now)))next={key,start};
 }
 return {statuses,timedCount,next,lastTriggered:p?.lastTriggered??null};
}
module.exports={monitor};
