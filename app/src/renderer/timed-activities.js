'use strict';
window.mountTimedActivities=function(root,invoke,id,overview,onControl){
 const events={autoEscort:'押镖',battlefield:'仙界战场',arena:'仙界竞技场',autoWar:'忍界大战',autoCross:'跨服忍战',beast:'组织通灵兽',fox:'九尾入侵'};
 const wars=['autoWar','autoCross'];
 const ids={autoEscort:'escort',autoWar:'war',autoCross:'cross'};
 const idOf=k=>ids[k]||k;
 const modes={},lastModes={};
 let showAll=!!onControl;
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
 const option=(value,text)=>({value:String(value),text});
 const choices={};
 function choice(caption,name,...items){
  const summary=el('summary',{}),input=el('input',{type:'hidden',name});
  const options=el('div',{class:'daily-choice-options',role:'group','aria-label':caption});
  const detail=el('details',{class:'daily-choice'},summary,options,input);
  choices[name]=value=>{
   input.value=value;
   for(const button of options.children){
    const match=button.dataset.choice===input.value;
    button.setAttribute('aria-pressed',String(match));
    if(match){
     summary.textContent=button.textContent;
     summary.setAttribute('aria-label',caption+'，'+button.textContent);
    }
   }
  };
  for(const item of items){
   const b=el('button',{type:'button','data-choice':item.value},item.text);
   b.onclick=e=>{
    e.preventDefault();detail.open=false;summary.focus();
    if(input.value===item.value)return;
    choices[name](item.value);
    input.dispatchEvent(new Event('change',{bubbles:true}));
   };
   options.append(b);
  }
  return detail;
 }
 function options(k){
  if(k==='autoEscort')return [

   el('div',{class:'choice-field'},el('span',{},'出战编队'),choice('出战编队','escortFormation',
    ...Array.from({length:9},(_,i)=>option(i,i?'编队 '+i:'当前编队')))),
   el('div',{class:'choice-field'},el('span',{},'免费 SS 用完后'),choice('免费 SS 用完后','escortAfterFree',
    option('stop','结束'),option('coins','继续押铜币镖'))),
   hint('每天 11:00–14:00、18:00–21:00 检查。优先免费 SS，可能使用免费刷新。今日已完成则跳过。'),
   el('small',{'data-escort':''}),
   el('button',{type:'button',class:'activity-auto','data-escort-restart':'',hidden:''},'重新检测并押镖')
  ];
  if(wars.includes(k))return [

   hint('忍界大战含混战（乱斗），周三、周六 19:30–23:00 检查。跨服忍战每天 19:00–23:00 检查。每轮只进游戏确认的一个战场。可能打开组织页面，请自行报名和战斗。混战每轮只发起一次匹配，普通和跨服未确认进场最多重试 3 次。人满就停止本轮，请手动鼓舞。'),
   el('small',{'data-gvg':''})
  ];
  const action={type:'button',class:'activity-auto','data-kind':k,'data-round':'auto'};
  if(k==='fox')return [
   hint('周四 20:10 检测，20:15–20:35 可进场，20:20 开战。定时或开始运行会开启免费自动战斗，不使用元宝。手动入口未勾选撤退时仅进场。'),
   toggle('retreat','开战 3 秒后撤退一次（可能影响奖励），不勾选则打完'),
   el('small',{'data-fox':''}),el('button',action,'进入九尾')
  ];
  if(k==='beast')return [
   hint('切换标签后仍在原角色后台运行。需要鼠标时请切回前台。未开放或查不到预约时，自动检查不会打断其他任务。进场后按剩余次数开战，直读血量后撤退并领奖，尝试开启自动战斗和二倍速。'),

   el('div',{class:'choice-field'},el('span',{},'进场编队'),choice('进场编队','beastFormation',...Array.from({length:9},(_,i)=>option(i,i?'编队 '+i:'当前编队')))),
   el('div',{class:'choice-field'},el('span',{},'撤退条件'),choice('撤退条件','beastRetreat',option('damage','掉血即撤'),option('below447','低于满血同位数的 447 开头阈值'))),
   hint('旧桥接无法直读时，默认模式回退到战斗三秒后撤退。'),
   el('div',{'data-schedule':'',hidden:''},
    el('div',{class:'activity-days'},
     el('label',{},el('input',{type:'radio',name:'beastMode',value:'auto',checked:''}),'自动识别'),
     el('label',{},el('input',{type:'radio',name:'beastMode',value:'manual'}),'手动设置')),
    el('div',{'data-reservation':'',hidden:''},
     el('small',{class:'time-error',role:'alert'}),
     el('div',{class:'activity-days'},...days.map((d,i)=>
      el('label',{},el('input',{type:'checkbox','data-day':d}),'周'+'一二三四五六日'[i]))),
     el('label',{},el('span',{},'预约时间（北京时间）'),
      el('input',{type:'text',name:'captureTime',maxlength:5,value:'18:00'}))),
    el('small',{'data-policy':''}),el('small',{'data-capture':''})),
   el('button',action,'检查并抓捕')
  ];
  return [hint('开放时尝试报名并进场。')];
 }
 function row(k){
  const title=events[k];
  const grip=el('button',{type:'button',draggable:'true',class:'timed-grip','aria-label':'调整'+title+'优先级',
   'aria-keyshortcuts':'Alt+ArrowUp Alt+ArrowDown',title:'拖动排序，点击展开上移和下移，或按 Alt + 上下键'},'⠿');
  const moveButton=(step,label)=>el('button',{type:'button','data-timed-step':step,'aria-label':label+title},label);
  return el('details',{class:'timed-row','data-activity':k},
   el('summary',{},grip,
    el('label',{class:'daily-trust-option'},el('input',{type:'checkbox',name:k==='beast'?'beastCapture':k,'aria-label':'启用'+title})),
    el('strong',{},title),el('span',{'data-timing':''}),el('small',{'data-state':''}),
    el('button',{type:'button',class:'mode-pill',hidden:'','aria-label':title+'到点自动'})),
   el('div',{class:'timed-options'},el('div',{class:'timed-order'},el('span',{}),
    moveButton(-1,'上移'),moveButton(1,'下移')),...options(k)));
 }
 const status=el('p',{role:'status'},id?'正在读取角色设置…':'请先选择游戏标签页');
 root.classList.add('is-waiting');
 const message=e=>String(e?.message||'操作失败，请重试').replace(/^.*?Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,'');
 const tip=hint('拖动 ⠿ 排序，越靠上越优先。触发时会暂停日常，可能退出托管、家园或温泉并失去温泉加成。');
 const fold=el('button',{type:'button',class:'activity-fold',hidden:''});
 const fields=el('fieldset',{disabled:''},tip,
  ...keys.map(row),status);
 const form=el('form',{},fields);
 root.textContent='';
 root.append(el('h4',{class:'task-heading'},'限时活动 ',el('span',{},keys.length+' 项'),el('small',{},'按角色共用 · 北京时间'),fold),form);
 const rows={};
 fold.onclick=()=>{
  showAll=!showAll;
  if(data)draw();
 };
 function dismissChoices(focus=false){
  const choice=root.querySelector('.daily-choice[open]');
  if(!choice)return false;
  choice.open=false;
  if(focus)choice.querySelector('summary').focus();
  return true;
 }
 root.addEventListener('click',e=>{
  if(!e.target.closest('.daily-choice[open]'))dismissChoices();
 });
 for(const k of keys){
  const item=rows[k]=root.querySelector('[data-activity="'+k+'"]');
  const pill=item.querySelector('.mode-pill');
  pill.onclick=e=>{
   e.preventDefault();
   modes[k]=modes[k]==='timed'?'run':'timed';
   dirty.add(k);sync(true);
  };
  const input=item.querySelector('summary input');
  input.parentElement.onclick=e=>{
   if(e.target===input){e.stopPropagation();return;}
   e.preventDefault();input.click();
  };
  input.onchange=()=>{
   if(!input.checked)lastModes[k]=modes[k];
   modes[k]=input.checked?lastModes[k]:'off';
   if(!input.checked)showAll=true;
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
   '，角色空闲时每分钟检查，窗口可隐藏。抓捕会消耗剩余次数。';
 }

 for(const mode of form.querySelectorAll('[name=beastMode]'))mode.onchange=showSchedule;
 const dirty=new Set();
 const restartButton=form.querySelector('[data-escort-restart]');

 restartButton.onclick=()=>{if(data?.escort?.canRestart&&!dirty.size)sync(true,true);};
 let order=keys.slice(),dragging;
 function stepIndex(key,step){
  let to=order.indexOf(key)+step;
  while(order[to]&&rows[order[to]].hidden)to+=step;
  return to;
 }
 function arrange(next){
  order=next.slice();
  for(const [index,key] of order.entries()){
   rows[key].querySelector('.timed-order span').textContent='优先级 '+(index+1)+' / '+order.length;
   for(const button of rows[key].querySelectorAll('[data-timed-step]')){
    const to=stepIndex(key,Number(button.dataset.timedStep));
    button.disabled=to<0||to>=order.length;
   }
   if(fields.querySelectorAll('.timed-row')[index]!==rows[key])fields.insertBefore(rows[key],fields.querySelectorAll('.timed-row')[index]||status);

  }
 }
 function move(key,to){
  if(!data||fields.disabled||to<0||to>=order.length||order.indexOf(key)===to)return;
  order.splice(order.indexOf(key),1);
  order.splice(to,0,key);
  arrange(order);
  dirty.add('order');
  sync(true);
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
    move(key,stepIndex(key,Number(button.dataset.timedStep)));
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
    e.preventDefault();move(key,stepIndex(key,e.key==='ArrowUp'?-1:1));grip.focus();
   }
  };
 }

 form.addEventListener('change',event=>{
  const key=event.target.closest('[data-activity]')?.dataset.activity;
  if(!data||!key)return;
  dirty.add(key);
  showSchedule();
  sync(true);
 });
 form.elements.captureTime.onkeydown=e=>{
  if(e.key==='Enter'){e.preventDefault();e.target.blur();}
 };
 const clock=at=>new Date(at+28800000).toISOString().slice(11,16);
 function draw(){
  const v=data.value;
  const off=keys.filter(k=>modes[k]==='off').length;
  fold.hidden=!off;
  fold.textContent=showAll?'收起未启用 ('+off+')':off===keys.length?'均未启用 · 展开':'显示未启用 ('+off+')';
  fold.setAttribute('aria-expanded',String(showAll));
  tip.hidden=!showAll&&off===keys.length;
  let visibilityChanged=false;
  const times={autoEscort:'每天 11:00 / 18:00',battlefield:'周二、日 19:30',arena:'周六 15:30',
   autoWar:'周三、六 19:30',autoCross:'每天 19:00',fox:'周四 20:15 进场',
   beast:v.beastMode==='manual'?v.captureDays.map(d=>'周'+'日一二三四五六'[d]).join('、')+' '+v.captureTime:'自动识别 · 18:00–23:00'};
  for(const k of keys){
   const row=rows[k],mode=modes[k],s=data.statuses[idOf(k)];
   const hidden=!showAll&&mode==='off';
   if(row.hidden!==hidden){
    if(hidden)row.open=false;
    row.hidden=hidden;
    visibilityChanged=true;
   }
   const input=row.querySelector('summary input');
   input.checked=mode!=='off';
   input.title=input.disabled?'仅支持手动进场':input.checked?'关闭'+events[k]:'开启后'+(lastModes[k]==='timed'?'到点自动':'仅点运行')+'，可切换模式';
   row.classList.toggle('is-enabled',mode!=='off');
   const pill=row.querySelector('.mode-pill');
   pill.hidden=mode==='off';
   pill.textContent=mode==='timed'?'◷ 到点自动':'▷ 仅点运行';
   pill.title=mode==='timed'?'切换为仅点运行':'切换为到点自动';
   pill.setAttribute('aria-label',events[k]+'，'+pill.textContent+'，点击'+pill.title);
   pill.setAttribute('aria-pressed',String(mode==='timed'));
   const state=row.querySelector('[data-state]');
   state.textContent=dirty.has(k)?'未保存':s.label;
   state.title=mode==='off'?input.title:s.reason;
   if(mode==='off'&&s.label==='未启用'&&!input.disabled&&!dirty.has(k))state.textContent='未启用 · '+(lastModes[k]==='timed'?'到点自动':'仅点运行');
   row.querySelector('[data-timing]').textContent=times[k];
   if(wars.includes(k))row.querySelector('[data-gvg]').textContent=s.reason;
   if(k==='fox')row.querySelector('[data-fox]').textContent=mode==='off'?'':s.reason;
  }
  if(visibilityChanged)arrange(order);
  rows.autoEscort.querySelector('[data-escort]').textContent=data.escort.status||'';
  restartButton.hidden=!data.escort.canRestart||modes.autoEscort!=='timed'||dirty.size>0;
  const next=data.next;
  overview.classList.toggle('listening',data.timedCount>0);
  let preview='';
  if(next){
   if(next.start>Date.now())preview='下次 '+clock(next.start)+' '+events[next.key];
   else if(next.key==='fox')preview=events.fox+' · '+data.statuses.fox.label;
   else preview='检测中 '+events[next.key];
  }
  overview.textContent=data.timedCount?'定时监听 '+data.timedCount+' 项'+(preview?' · '+preview:''):'未开启定时监听';
  overview.title=data.lastTriggered?'最近触发 '+clock(data.lastTriggered.at)+' '+events[data.lastTriggered.key]:'';
 }
 async function sync(save,restart=false){
  if(!id || closed || (inFlight && (!save || inFlight.save)))return;
  // A user write supersedes a pending poll. Ignore its late response and cleanup.
  const focus=save&&form.contains(document.activeElement)?document.activeElement:null;
  const request={save};
  inFlight=request;
  const value={};

  if(save){
   value.foxRetreat=form.elements.retreat.checked;
   value.order=order.map(idOf);
   value.activities=Object.fromEntries(keys.map(k=>[idOf(k),{mode:modes[k],lastMode:lastModes[k]}]));
   value.escortFormation=Number(form.elements.escortFormation.value);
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
   const error=form.querySelector('.time-error');
   error.textContent='';
   if(value.beastCapture&&value.beastMode==='manual'&&(!/^(18|19|20|21|22):[0-5][0-9]$/.test(value.captureTime)||![1,2].includes(value.captureDays.length))){
    error.textContent='请选择 1–2 天，时间请填 18:00 至 22:59';
    status.textContent='通灵预约未保存';inFlight=null;draw();return;
   }
   if(modes.fox==='timed'&&data.model.activities.fox.mode!=='timed'&&
      !window.confirm('周四 20:15 起自动进场并开启免费自动战斗，可能消耗活动次数。确认开启？')){
    modes.fox=data.model.activities.fox.mode;dirty.delete('fox');inFlight=null;draw();return;
   }
   if(modes.beast==='timed'&&data.model.activities.beast.mode!=='timed'&&
      !window.confirm('保存后该角色会在活动开放时自动进场，用完剩余攻击次数。切换标签不会停止。请用「停止」结束本轮。确认开启？')){
    modes.beast=data.model.activities.beast.mode;dirty.delete('beast');inFlight=null;draw();showSchedule();return;
   }
   dismissChoices();
   fields.disabled=true;
  }
  try{
   const payload=save?{value,token:data.token}:null;
   if(save && modes.autoEscort==='timed' && restart)payload.restartEscort=data.escort.end;
   const next=await invoke('timed-activities',id,payload);
   if(closed||inFlight!==request)return;
   const role=root.closest('.daily-page')?.querySelector('.daily-role');
   if(role)role.textContent=data&&data.token!==next.token?'':next.roleLabel||'';
   if(!save&&data&&data.token!==next.token){dismissChoices();status.textContent='角色或配置已变化，请重新打开活动页';clearInterval(interval);overview.textContent='限时设置已变化，请重新打开';data=null;return;}
   form.querySelector('[data-capture]').textContent=next.captureStatus||'';
   if(!data||save){
    dirty.clear();

    arrange(next.value.activityOrder||keys);
    choices.escortFormation(String(next.value.escortFormation||0));
    choices.escortAfterFree(next.value.escortAfterFree||'stop');
    choices.beastFormation(String(next.value.beastFormation||0));
    choices.beastRetreat(next.value.beastRetreat||'damage');
    for(const k of keys){
     const entry=next.model.activities[idOf(k)];
     modes[k]=entry.mode;
     lastModes[k]=entry.mode==='timed'||(entry.mode==='off'&&entry.lastMode==='timed')?'timed':'run';
     rows[k].querySelector('summary input').checked=modes[k]!=='off';
    }
    form.elements.beastMode.value=next.value.beastMode||'auto';
    form.elements.captureTime.value=next.value.captureTime||'18:00';
    for(const el of reservations)el.checked=(next.value.captureDays||[]).includes(Number(el.dataset.day));
    form.elements.retreat.checked=!!next.value.foxRetreat;
    form.elements.retreat.onchange();
    showSchedule();

    if(save)status.textContent='';else if(status.textContent==='正在读取角色设置…')status.textContent='';
   }
   if(root.classList.contains('is-waiting'))status.textContent='';
   root.classList.remove('is-waiting');
   data=next;draw();
   if(onControl&&next.control)onControl(next.control);
  }catch(e){
   if(closed||inFlight!==request)return;
   const reason=message(e);
   if(reason==='请先进入游戏角色'||reason==='请先选择游戏标签'){
    root.classList.add('is-waiting');
    const role=root.closest('.daily-page')?.querySelector('.daily-role');
    if(role)role.textContent='';
    overview.textContent='';
    data=null;
    fields.disabled=true;
   }
   status.textContent=reason;
   if(save){data=null;inFlight=null;sync(false);}
  }
  finally{
   if(inFlight===request){
    inFlight=null;fields.disabled=!data;
    if(focus&&data&&!closed&&document.activeElement===document.body)focus.focus({preventScroll:true});
   }
  }
 }
 for(const button of form.querySelectorAll('[data-round]')){
  button.onclick=()=>{
   if(!data||inFlight?.save||dirty.size)return;
   const {kind,round:action}=button.dataset;
   const retreat=kind==='fox'&&form.elements.retreat.checked;
   const message=kind==='beast'?'活动开放时会进场并用完剩余攻击次数（最多两次），直读血量后撤退并领奖，尝试开启自动战斗和二倍速。':
    retreat?'九尾自动流程待实服验证。将尝试开启游戏自动战斗，战斗持续 3 秒后撤退一次。撤退算战败，可能影响奖励。游戏可能继续消耗次数，停止后请核对开关。':'本次仅进场，不会更改自动战斗或撤退。';
   if(!window.confirm(message+'切换标签不会停止，请用「停止」结束。未保存的设置会丢失。确定继续？'))return;
   const token=data.token;
   window.EasyDailyPanel.close();
   invoke('activity-round',id,{action,kind,token,retreat}).catch(e=>window.alert(message(e)));
  };
 }
 form.onsubmit=e=>{e.preventDefault();if(data)sync(true);};
 let ticks=0;
 interval=setInterval(()=>{if(data)draw();if(onControl||++ticks%3===0)sync(false);},1000);
 sync(false);
 return {count:keys.length,dismissChoices,dispose(){closed=true;dismissChoices();clearInterval(interval);}};
};
