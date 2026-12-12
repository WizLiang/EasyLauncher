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
   '<small>九尾流程未经测试。仅提醒，进场后请自行确认游戏内自动战斗状态。</small>';
  return '<div class="activity-days" role="group" aria-label="'+events[k]+'提醒星期">'+weekdays+'</div>'+
   '<small data-next="'+k+'"></small>'+hint;
 }
 root.innerHTML='<form><fieldset disabled><h3>自动报名及进入 · 北京时间</h3>'+
  Object.entries(events).map(([k,name])=>(k==='war'?'<h3>活动提醒 · 北京时间，时间留空关闭</h3>':'')+
   '<label><span>'+name+(k==='fox'?' · 未经测试':'')+'</span>'+(fairy(k)?'<small></small><input type="checkbox" name="'+k+'">':'<input type="text" maxlength="5" placeholder="HH:MM" name="'+k+'">')+'</label>'+extra(k)).join('')+
  '<button type="submit">保存设置</button></fieldset><p role="status">正在读取角色设置…</p></form>';
 const form=root.querySelector('form'),fields=form.querySelector('fieldset'),status=form.querySelector('p');
 let data,closed=false,interval,busy=false;
 const draw=()=>{
  const now=Date.now();
  for(const k of ['arena','battlefield']){
   const w=data.windows[k],d=Math.max(0,Math.ceil((w.start-now)/1000));
   const hint=d?Math.floor(d/86400)+' 天 '+new Date(d*1000).toISOString().slice(11,19):
    now>=w.end?'本场已结束':w.finished?'本场检查结束':data.value[k]?'本场监测中':'未开启';
   form.elements[k].previousElementSibling.textContent=(k==='arena'?'周六 15:30':'周二、周日 19:30')+' · '+hint;
  }
 };
 async function sync(save){
  if(busy||closed)return;
  busy=true;
  const value={};
  for(const k of Object.keys(events))value[k]=fairy(k)?form.elements[k].checked:form.elements[k].value.trim();
  if(save){
   for(const k of ['beast','fox'])value[k+'Days']=days.filter(d=>form.elements[k+d].checked);
   value.beastDate=data.value.beastDate;
   value.beastCount=Number(form.elements.beastCount.value);
   fields.disabled=true;
  }
  try{
   const next=await invoke('timed-activities',id,save?{value,token:data.token}:null);
   if(closed)return;
   if(!save&&data&&data.token!==next.token){status.textContent='角色或配置已变化，请重新打开活动页';clearInterval(interval);data=null;return;}
   if(!data||save||data.value.beastDate!==next.value.beastDate){
    form.elements.beastCount.value=String(next.value.beastCount||0);
   }
   for(const k of ['beast','fox']){
    const at=next.nextAt?.[k];
    const when=at?new Date(at+28800000).toISOString().slice(5,16).replace('T',' '):'关闭';
    form.querySelector('[data-next="'+k+'"]').textContent='已保存的下次提醒 · '+when;
   }
   if(!data||save){
    for(const k of ['beast','fox'])for(const d of days)form.elements[k+d].checked=(next.value[k+'Days']||days).includes(d);
    for(const k of Object.keys(events))form.elements[k][fairy(k)?'checked':'value']=next.value[k];
    status.textContent=save?'设置已保存':'';
   }
   data=next;draw();
  }catch(e){if(!closed)status.textContent=e.message;}
  finally{busy=false;fields.disabled=!data;}
 }
 form.onsubmit=e=>{e.preventDefault();if(data)sync(true);};
 let ticks=0;
 interval=setInterval(()=>{if(data)draw();if(++ticks%15===0)sync(false);},1000);
 sync(false);
 return ()=>{closed=true;clearInterval(interval);};
};
