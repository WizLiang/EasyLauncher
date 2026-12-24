'use strict';
window.mountTimedActivities=function(root,invoke,id,shelf,overview,reveal,onControl){
 const events={autoEscort:'押镖',battlefield:'仙界战场',arena:'仙界竞技场',autoWar:'忍界大战',autoCross:'跨服忍战',beast:'组织通灵兽',fox:'九尾入侵'};
 const wars=['autoWar','autoCross'];
 const toggles=['battlefield','arena','autoEscort',...wars];
 const days=[1,2,3,4,5,6,0];
 const keys=Object.keys(events);
 // Build controls without parsing markup. Settings and game replies are text only.
 function el(tag,attrs,...children){
  const node=root.ownerDocument.createElement(tag);
  for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
  node.append(...children);
  return node;
 }
 const hint=text=>el('small',{class:'activity-hint'},text);
 const toggle=(name,text)=>el('label',{},el('span',{},text),el('input',{type:'checkbox',name}));
 const option=(value,text)=>el('option',{value},text);
 function options(k){
  if(k==='autoEscort')return [
   toggle(k,'开放时自动押镖'),
   el('label',{},'出战编队',el('select',{name:'escortFormation'},
    ...Array.from({length:9},(_,i)=>option(i,i?'编队 '+i:'当前编队')))),
   el('label',{},'免费 SS 用完后',el('select',{name:'escortAfterFree'},
    option('stop','结束'),option('coins','继续押铜币镖'))),
   hint('每天 11:00–14:00、18:00–21:00 检查。优先免费 SS，可能使用免费刷新。今日已完成则跳过。'),
   el('small',{'data-escort':''}),
   el('button',{type:'button',class:'activity-auto','data-escort-restart':'',hidden:''},'重新检测并押镖')
  ];
  if(wars.includes(k))return [
   toggle(k,'有资格时自动进场 · 实验性'),
   hint('普通忍战周三、周六 19:30–23:00 检查，跨服忍战每天 19:00–23:00 检查，可能打开组织页面。两项均可进场时按列表顺序选择。请自行报名和战斗。跨服忍战人满后停止本轮。未确认进场最多重试 3 次。'),
   ...(k==='autoWar'?[
    el('label',{},'人满后',el('select',{name:'warFull'},option('stop','停止本轮'),
     option('retry','约每 20 秒重试进场'),option('inspire','开战后加油助威'))),
    hint('助威待实服验证。仅在明确人满后尝试，每轮最多确认一次默认祝福。请自行核对结果并返回木叶。')
   ]:[]),
   el('small',{'data-gvg':''})
  ];
  const action={type:'button',class:'activity-auto','data-kind':k,'data-round':'auto'};
  if(k==='fox')return [
   hint('默认只进场。勾选下方选项后，助手会尝试开启游戏自动战斗，撤退一次后尝试关回原先关闭的开关。'),
   toggle('retreat','本次自动战斗，开战 3 秒后撤退一次'),
   el('button',action,'进入九尾')
  ];
  if(k==='beast')return [
   hint('先确认本组织的抓捕已开始。未开放或查不到预约时，自动检查不会打断其他任务。进场后按剩余次数开战，直读血量后撤退并领奖，尝试开启自动战斗和二倍速。'),
   toggle('beastCapture','自动抓捕组织通灵兽'),
   el('label',{},'进场编队',el('select',{name:'beastFormation'},...Array.from({length:9},(_,i)=>option(i,i?'编队 '+i:'当前编队')))),
   el('label',{},'撤退条件',el('select',{name:'beastRetreat'},option('damage','掉血即撤'),option('below447','低于满血同位数的 447 开头阈值'))),
   hint('先保存设置再手动抓捕。旧桥接无法直读时，默认模式回退到战斗三秒后撤退。'),
   el('div',{'data-schedule':'',hidden:''},
    el('div',{class:'activity-days'},
     el('label',{},el('input',{type:'radio',name:'beastMode',value:'auto',checked:''}),'自动识别'),
     el('label',{},el('input',{type:'radio',name:'beastMode',value:'manual'}),'手动设置')),
    el('div',{'data-reservation':'',hidden:''},
     el('div',{class:'activity-days'},...days.map((d,i)=>
      el('label',{},el('input',{type:'checkbox','data-day':d}),'周'+'一二三四五六日'[i]))),
     el('label',{},el('span',{},'预约时间（北京时间）'),
      el('input',{type:'text',name:'captureTime',maxlength:5,value:'18:00'}))),
    el('small',{'data-policy':''}),el('small',{'data-capture':''})),
   el('button',action,'检查并抓捕')
  ];
  return [toggle(k,'到点自动报名并尝试进场')];
 }
 function row(k){
  const title=events[k];
  const grip=el('button',{type:'button',draggable:'true',class:'timed-grip','aria-label':'调整'+title+'优先级',
   'aria-keyshortcuts':'Alt+ArrowUp Alt+ArrowDown',title:'拖动排序，点击展开上移和下移，或按 Alt + 上下键'},'⠿');
  const moveButton=(step,label)=>el('button',{type:'button','data-timed-step':step,'aria-label':label+title},label);
  return el('details',{class:'timed-row','data-activity':k},
   el('summary',{},grip,el('strong',{},title+(k==='fox'?' · 待实服验证':'')),
    el('span',{'data-timing':''}),el('small',{'data-state':''})),
   el('div',{class:'timed-options'},el('div',{class:'timed-order'},el('span',{}),
    moveButton(-1,'上移'),moveButton(1,'下移')),...options(k)));
 }
 const status=el('p',{role:'status'},'正在读取角色设置…');
 const fields=el('fieldset',{disabled:''},
  hint('拖动 ⠿ 或展开后点上移、下移。越靠上优先级越高。请保持角色标签可见。当前日常结束后暂停队列，可能退出托管、温泉和家园，离开温泉会失去加成。'),
  ...keys.map(row),el('div',{class:'timed-save'},status,el('button',{type:'submit'},'保存限时设置')));
 const form=el('form',{},fields);
 root.textContent='';
 root.append(el('h4',{class:'task-heading'},'限时活动 ',el('span',{},keys.length+' 项'),el('small',{},'按角色保存 · 北京时间')),form);
 shelf.textContent='';
 shelf.append(...keys.map(k=>el('button',{type:'button',class:'daily-available','data-timed':k},events[k],
  el('span',{},k==='fox'?'手动启动':'设置'))));
 const rows={};
 // Keep the choices above the scrolling list and the sticky save bar, inside the game window.
 const dismissChoices=window.enableSettingChoices(root.closest('.daily-overlay'));
 for(const k of keys){
  const item=rows[k]=root.querySelector('[data-activity="'+k+'"]');
  shelf.querySelector('[data-timed="'+k+'"]').onclick=()=>{
   item.open=true;
   reveal(item);
  };
 }
 let data,closed=false,interval,inFlight;
 form.elements.retreat.onchange=()=>{
  form.querySelector('[data-kind=fox]').textContent=form.elements.retreat.checked?'进场并自动战斗一次':'进入九尾';
 };
 const reservations=[...form.querySelectorAll('[data-day]')];
 function showSchedule(){
  const manual=form.elements.beastMode.value==='manual';
  form.querySelector('[data-schedule]').hidden=!form.elements.beastCapture.checked;
  form.querySelector('[data-reservation]').hidden=!manual;
  form.querySelector('[data-policy]').textContent=(manual?'每周选 1–2 天，预约时间起至 23:00':'每天 18:00–23:00（北京时间）')+
   '，角色在前台且空闲时每分钟检查。保存后生效，自动消耗剩余次数。';
 }
 form.elements.beastCapture.onchange=showSchedule;
 for(const mode of form.querySelectorAll('[name=beastMode]'))mode.onchange=showSchedule;
 const dirty=new Set();
 const restartButton=form.querySelector('[data-escort-restart]');
 let restartEscort=false;
 restartButton.onclick=()=>{if(data?.escort?.canRestart&&!dirty.size)sync(true,true);};
 let order=keys.slice(),dragging;
 function arrange(next){
  order=next.slice();
  for(const [index,key] of order.entries()){
   rows[key].querySelector('.timed-order span').textContent='优先级 '+(index+1)+' / '+order.length;
   for(const button of rows[key].querySelectorAll('[data-timed-step]')){
    const to=index+Number(button.dataset.timedStep);
    button.disabled=to<0||to>=order.length;
   }
   fields.insertBefore(rows[key],fields.querySelector('.timed-save'));
   shelf.appendChild(shelf.querySelector('[data-timed="'+key+'"]'));
  }
 }
 function move(key,to){
  if(!data||fields.disabled||to<0||to>=order.length||order.indexOf(key)===to)return;
  order.splice(order.indexOf(key),1);
  order.splice(to,0,key);
  arrange(order);
  dirty.add('order');
  status.textContent=events[key]+'已移到第 '+(to+1)+' 位，请保存限时设置';
 }
 function dropIndex(row,key,y){
  const bounds=row.getBoundingClientRect();
  const after=y>=bounds.top+bounds.height/2;
  const target=order.indexOf(key);
  return target+Number(after)-Number(order.indexOf(dragging)<target);
 }
 for(const key of keys){
  const row=rows[key],grip=row.querySelector('.timed-grip');
  grip.onclick=e=>{
   e.preventDefault();
   row.open=true;
   row.querySelector('[data-timed-step]:enabled')?.focus();
  };
  for(const button of row.querySelectorAll('[data-timed-step]')){
   button.onclick=()=>{
    move(key,order.indexOf(key)+Number(button.dataset.timedStep));
    (button.disabled?grip:button).focus();
   };
  }
  grip.ondragstart=e=>{
   e.stopPropagation();dragging=key;e.dataTransfer.setData('text/plain',key);e.dataTransfer.effectAllowed='move';
  };
  grip.ondragend=()=>{dragging=null;};
  row.ondragover=e=>{if(dragging){e.stopPropagation();e.preventDefault();e.dataTransfer.dropEffect='move';}};
  row.ondrop=e=>{
   if(!dragging)return;
   e.stopPropagation();e.preventDefault();
   if(dragging!==key)move(dragging,dropIndex(row,key,e.clientY));
   dragging=null;
  };
  grip.onkeydown=e=>{
   if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault();move(key,order.indexOf(key)+(e.key==='ArrowUp'?-1:1));grip.focus();
   }
  };
 }

 form.addEventListener('input',event=>{
  const key=event.target.closest('[data-activity]')?.dataset.activity;
  if(!data||!key||key==='fox')return;
  if(event.target===form.elements.autoEscort)restartEscort=event.target.checked && !!data.escort?.canRestart;
  dirty.add(key);
  status.textContent='限时设置尚未保存';
  draw();
 });
 const offset=8*3600000,day=86400000;
 function countdown(ms){
  const seconds=Math.ceil(ms/1000);
  return (seconds>=86400?Math.floor(seconds/86400)+' 天 ':'')+new Date(seconds*1000).toISOString().slice(11,19);
 }
 function draw(){
  const now=Date.now(),value=data.value,upcoming=[];
  const midnight=Math.floor((now+offset)/day)*day-offset;
  function next(week,hour,minute,endHour){
   for(let i=0;i<=7;i++){
    const date=midnight+i*day;
    if(week.includes(new Date(date+offset).getUTCDay())&&now<date+endHour*3600000)
     return date+(hour*60+minute)*60000;
   }
  }
  function display(k,label,start,enabled,live,finished=false){
   const remaining=!finished&&start>now?countdown(start-now):'';
   rows[k].querySelector('[data-timing]').textContent=dirty.has(k)?'':label;
   rows[k].querySelector('[data-state]').textContent=dirty.has(k)?'待保存':k==='fox'?(remaining?'手动 · '+remaining:live):
    !enabled?'未开启':remaining?remaining:live;
   rows[k].classList.toggle('is-enabled',enabled);
   if(enabled)upcoming.push({k,start,remaining,live,finished});
  }
  const escort=data.escort;
  display('autoEscort','每天 11:00 / 18:00',escort?.start||now,value.autoEscort,escort?.status||'检查中',!!escort?.finished);
  rows.autoEscort.querySelector('[data-escort]').textContent=escort?.status||'';
  restartButton.hidden=!escort?.canRestart||!value.autoEscort||dirty.size>0;
  restartButton.textContent=escort?.active?'重新检测并押镖':'重新开启，开放后检测';
  for(const k of ['arena','battlefield']){
   const w=data.windows[k];
   const finished=w.finished||now>=w.end;
   display(k,k==='arena'?'周六 15:30':'周二、周日 19:30',w.start,value[k],
    finished?'本场检查结束':'监测中',finished);
  }
  for(const k of wars){
   const war=k==='autoWar';
   display(k,war?'周三、周六 19:30–23:00':'每天 19:00–23:00',next(war?[3,6]:days,19,war?30:0,23),value[k],'监测中');
   rows[k].querySelector('[data-gvg]').textContent=value[k]?data.gvg||'':'';
  }
  const manual=value.beastMode==='manual',week=manual?value.captureDays:days;
  const time=manual?value.captureTime:'18:00';
  const [hour,minute]=time.split(':').map(Number);
  const label=manual&&week.length?week.map(d=>'周'+'日一二三四五六'[d]).join('、')+' '+time:'每天 18:00–23:00 检查';
  const reserved=data.captureStatus==='今日已启动，不再自动重试';
  const start=next(week,hour,minute,23);
  display('beast',label,start,value.beastCapture,data.captureStatus||'等待前台检查',reserved&&start<=now);
  const fox=next([4],20,10,21);
  display('fox','周四 20:10 进场 · 20:20 开战',fox,false,now<fox+600000?'开战前 '+countdown(fox+600000-now):'手动启动');
  upcoming.sort((a,b)=>Math.max(now,a.start)-Math.max(now,b.start)||order.indexOf(a.k)-order.indexOf(b.k));
  const first=upcoming.find(item=>!item.finished);
  overview.textContent='限时活动 · 已开启 '+upcoming.length+' 项'+(first?'　'+events[first.k]+' '+(first.remaining||first.live):'')+'　›';
 }
 async function sync(save,restart=false){
  if(closed || (inFlight && (!save || inFlight.save)))return;
  // A user write supersedes a pending poll. Ignore its late response and cleanup.
  const request={save};
  inFlight=request;
  const value={};
  for(const k of toggles)value[k]=form.elements[k].checked;
  if(save){
   value.activityOrder=order.slice();
   value.escortFormation=Number(form.elements.escortFormation.value);
   value.warFull=form.elements.warFull.value;
   value.escortAfterFree=form.elements.escortAfterFree.value;
   value.beastFormation=Number(form.elements.beastFormation.value);
   value.beastRetreat=form.elements.beastRetreat.value;
   value.beastCapture=form.elements.beastCapture.checked;
   value.beastMode=form.elements.beastMode.value;
   value.captureDays=reservations.filter(el=>el.checked).map(el=>Number(el.dataset.day));
   value.captureTime=form.elements.captureTime.value.trim();
   if(!value.beastCapture||value.beastMode==='auto'){
    value.captureTime=data.value.captureTime||'18:00';
    value.captureDays=data.value.captureDays||[];
   }
   if(value.beastCapture&&!data.value.beastCapture&&
      !window.confirm('保存后该角色会在活动开放时自动进场，用完剩余攻击次数。切换标签可停止，当天不会自动重试。确认开启？')){
    inFlight=null;return;
   }
   dismissChoices();
   fields.disabled=true;
  }
  try{
   const payload=save?{value,token:data.token}:null;
   if(save && value.autoEscort && (restart || restartEscort))payload.restartEscort=data.escort.end;
   const next=await invoke('timed-activities',id,payload);
   if(closed||inFlight!==request)return;
   if(!save&&data&&data.token!==next.token){dismissChoices();status.textContent='角色或配置已变化，请重新打开活动页';clearInterval(interval);overview.textContent='限时设置已变化，请重新打开';data=null;return;}
   form.querySelector('[data-capture]').textContent=next.captureStatus||'';
   if(!data||save){
    dirty.clear();
    restartEscort=false;
    arrange(next.value.activityOrder||keys);
    form.elements.escortFormation.value=String(next.value.escortFormation||0);
    form.elements.warFull.value=next.value.warFull||'stop';
    form.elements.escortAfterFree.value=next.value.escortAfterFree||'stop';
    form.elements.beastFormation.value=String(next.value.beastFormation||0);
    form.elements.beastRetreat.value=next.value.beastRetreat||'damage';
    form.elements.beastCapture.checked=!!next.value.beastCapture;
    form.elements.beastMode.value=next.value.beastMode||'auto';
    form.elements.captureTime.value=next.value.captureTime||'18:00';
    for(const el of reservations)el.checked=(next.value.captureDays||[]).includes(Number(el.dataset.day));
    showSchedule();
    for(const k of toggles)form.elements[k].checked=!!next.value[k];
    status.textContent=payload?.restartEscort?'已重新开启，将核对任务和次数':save?'设置已保存':'';
   }
   data=next;draw();
   if(onControl&&next.control)onControl(next.control);
  }catch(e){if(!closed&&inFlight===request)status.textContent=e.message;}
  finally{if(inFlight===request){inFlight=null;fields.disabled=!data;}}
 }
 for(const button of form.querySelectorAll('[data-round]')){
  button.onclick=()=>{
   if(!data||inFlight?.save)return;
   const {kind,round:action}=button.dataset;
   const retreat=kind==='fox'&&form.elements.retreat.checked;
   const message=kind==='beast'?'活动开放时会进场并用完剩余攻击次数（最多两次），直读血量后撤退并领奖，尝试开启自动战斗和二倍速。':
    retreat?'九尾自动流程待实服验证。将尝试开启游戏自动战斗，战斗持续 3 秒后撤退一次。撤退算战败，可能影响奖励。游戏可能继续消耗次数，停止后请核对开关。':'本次仅进场，不会更改自动战斗或撤退。';
   if(!window.confirm(message+'切换标签可停止。未保存的设置会丢失。确定继续？'))return;
   const token=data.token;
   window.EasyDailyPanel.close();
   invoke('activity-round',id,{action,kind,token,retreat}).catch(e=>window.alert(e.message));
  };
 }
 form.onsubmit=e=>{e.preventDefault();if(data)sync(true);};
 let ticks=0;
 interval=setInterval(()=>{if(data)draw();if(onControl||++ticks%3===0)sync(false);},1000);
 sync(false);
 return {count:keys.length,dismissChoices,dispose(){closed=true;dismissChoices();clearInterval(interval);}};
};
