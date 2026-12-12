'use strict';
window.mountTimedActivities=function(root,invoke,id){
 const events={battlefield:'仙界战场',arena:'仙界竞技场',war:'忍界大战',cross:'跨服忍战',beast:'组织通灵兽',fox:'九尾入侵'};
 const fairy=k=>k==='battlefield'||k==='arena';
 const days=[1,2,3,4,5,6,0];
 function extra(k){
  if(k!=='beast'&&k!=='fox')return '';
  const weekdays=days.map(d=>'<label><input type="checkbox" name="'+k+d+'">周'+'日一二三四五六'[d]+'</label>').join('');
  const hint=k==='beast'?
   '<small>按组织预约日设置。日常锻炼 → 限时活动 → 通灵兽抓捕。进场后以剩余攻击次数为准。</small>'+
   '<div class="activity-days">今日已用（手动，零点重置）'+[0,1,2].map(n=>'<label><input type="radio" name="beastCount" value="'+n+'">'+n+' / 2</label>').join('')+'</div>':
   '<label><span>今日已领奖（手动，零点重置）</span><input type="checkbox" name="foxDone"></label>';
  const steps=k==='beast'?
   '在组织通灵兽中选择「抓捕」，核对预约难度后点「立即参加」。进场后核对剩余次数，点顶部通灵兽头像寻路。':
   '九尾未经测试。请从游戏活动入口进场，检查游戏内自动战斗开关。以实际结算为准。';
  const guide='<details class="activity-guide"><summary>进场与领奖指引</summary><p>'+steps+'</p>'+
   '<button type="button" data-start="'+k+'">已进入战斗，计时 3 秒</button>'+
   '<small role="status" data-timer="'+k+'"></small>'+
   '<button type="button" data-reward="'+k+'">已在游戏确认奖励，记一次</button>'+
   '<small data-result="'+k+'"></small></details>';
  return '<div class="activity-days" role="group" aria-label="'+events[k]+'提醒星期">'+weekdays+'</div>'+
   '<small data-next="'+k+'"></small>'+hint+guide;
 }
 root.innerHTML='<form><fieldset disabled><h3>自动报名及进入 · 北京时间</h3>'+
  Object.entries(events).map(([k,name])=>(k==='war'?'<h3>活动提醒 · 北京时间，时间留空关闭</h3>':'')+
   '<label><span>'+name+(k==='fox'?' · 未经测试':'')+'</span>'+(fairy(k)?'<small></small><input type="checkbox" name="'+k+'">':'<input type="text" maxlength="5" placeholder="HH:MM" name="'+k+'">')+'</label>'+extra(k)).join('')+
  '<button type="submit">保存设置</button></fieldset><p role="status">正在读取角色设置…</p></form>';
 const form=root.querySelector('form'),fields=form.querySelector('fieldset'),status=form.querySelector('p[role=status]');
 let data,closed=false,interval,inFlight;
 const started=new Map();
 function progress(value){
  if(!data||data.value.beastDate!==value.beastDate)started.clear();
  form.elements.beastCount.value=String(value.beastCount||0);
  form.elements.foxDone.checked=!!value.foxDone;
  for(const k of ['beast','fox']){
   const done=k==='fox'?value.foxDone:value.beastCount===2;
   form.querySelector('[data-reward="'+k+'"]').disabled=!!done;
   form.querySelector('[data-start="'+k+'"]').disabled=!!done;
   if(done)started.delete(k);
   if(!started.has(k))form.querySelector('[data-timer="'+k+'"]').textContent='';
   form.querySelector('[data-result="'+k+'"]').textContent=done?
    '今天已记录完毕，请在游戏内确认结算后退出活动。':
    k==='beast'&&value.beastCount===1?'已记录一次。如果还有机会，可再点顶部头像。':'';
  }
 }
 const draw=()=>{
  const now=Date.now();
  for(const [k,start] of started){
   const left=Math.ceil((start+3000-now)/1000);
   form.querySelector('[data-timer="'+k+'"]').textContent=left>0?'还剩 '+left+' 秒':
    '计时结束。请自行决定是否撤退，看到奖励并点「确定」后再记录。';
  }
  for(const k of ['arena','battlefield']){
   const w=data.windows[k],d=Math.max(0,Math.ceil((w.start-now)/1000));
   const hint=d?Math.floor(d/86400)+' 天 '+new Date(d*1000).toISOString().slice(11,19):
    now>=w.end?'本场已结束':w.finished?'本场检查结束':data.value[k]?'本场监测中':'未开启';
   form.elements[k].previousElementSibling.textContent=(k==='arena'?'周六 15:30':'周二、周日 19:30')+' · '+hint;
  }
 };
 async function sync(save,reward){
  if(closed || (inFlight && (!save || inFlight.save)))return;
  // A user write supersedes a pending poll. Ignore its late response and cleanup.
  const request={save};
  inFlight=request;
  const value={};
  for(const k of Object.keys(events))value[k]=fairy(k)?form.elements[k].checked:form.elements[k].value.trim();
  if(save){
   for(const k of ['beast','fox'])value[k+'Days']=days.filter(d=>form.elements[k+d].checked);
   value.beastDate=data.value.beastDate;
   value.beastCount=Number(form.elements.beastCount.value);
   value.foxDone=form.elements.foxDone.checked;
   if(reward && (value.beastCount!==(data.value.beastCount||0)||value.foxDone!==!!data.value.foxDone)){
    status.textContent='请先保存手动修改的领奖记录';inFlight=null;return;
   }
   fields.disabled=true;
  }
  try{
   const payload=reward?{reward,date:data.value.beastDate,token:data.token}:save?{value,token:data.token}:null;
   const next=await invoke('timed-activities',id,payload);
   if(closed||inFlight!==request)return;
   if(!save&&data&&data.token!==next.token){status.textContent='角色或配置已变化，请重新打开活动页';clearInterval(interval);data=null;return;}
   if(!data||save||data.value.beastDate!==next.value.beastDate){
    if(reward)started.delete(reward);
    progress(next.value);
   }
   for(const k of ['beast','fox']){
    const at=next.nextAt?.[k];
    const when=at?new Date(at+28800000).toISOString().slice(5,16).replace('T',' '):'关闭';
    form.querySelector('[data-next="'+k+'"]').textContent='已保存的下次提醒 · '+when;
   }
   if(!data||(save&&!reward)){
    for(const k of ['beast','fox'])for(const d of days)form.elements[k+d].checked=(next.value[k+'Days']||days).includes(d);
    for(const k of Object.keys(events))form.elements[k][fairy(k)?'checked':'value']=next.value[k];
    status.textContent=save?'设置已保存':'';
   }
   if(reward)status.textContent='已保存领奖记录。其他设置如有改动，请另点保存设置。';
   data=next;draw();
  }catch(e){if(!closed&&inFlight===request)status.textContent=e.message;}
  finally{if(inFlight===request){inFlight=null;fields.disabled=!data;}}
 }
 for(const button of form.querySelectorAll('[data-start]')){
  button.onclick=()=>{if(data){started.set(button.dataset.start,Date.now());draw();}};
 }
 for(const button of form.querySelectorAll('[data-reward]')){
  button.onclick=e=>{if(data&&e.detail<=1)sync(true,button.dataset.reward);};
 }
 form.onsubmit=e=>{e.preventDefault();if(data)sync(true);};
 let ticks=0;
 interval=setInterval(()=>{if(data)draw();if(++ticks%15===0)sync(false);},1000);
 sync(false);
 return ()=>{closed=true;clearInterval(interval);};
};
