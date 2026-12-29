'use strict';
window.EasyDailyPanel=(()=>{
 const catalog=window.EasyDailyTasks;
 const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const resultLabels={running:'运行中',success:'已完成',incomplete:'未完成',skipped:'已跳过',error:'已中止',stopped:'已停止'};
 const timeFormat=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
 let currentPanel=null;
 function open({guestId,invoke,restoreFocus,activitiesOnly=false}){
  currentPanel?.close();
  const overlay=document.createElement('div');overlay.className='daily-overlay daily-automation';
  overlay.innerHTML=`<section class="daily-page" role="dialog" aria-modal="true" aria-labelledby="dailyTitle">
   <header class="daily-header"><div><h2 id="dailyTitle">自动日常与活动</h2><span class="daily-role"></span></div><button type="button" class="daily-close" aria-label="关闭面板">×</button></header>
   <div class="daily-workspace">
    <section class="daily-plan" aria-label="我的任务">
     <div class="task-scroll">
      <section class="activity-view" aria-label="限时活动"></section>
      <section class="queue-section">
     <div class="daily-configurations">
      <h3>日常任务 <span class="queue-count"></span></h3>
      <div class="daily-config-tabs" role="group" aria-label="角色配置"></div>
      <div class="daily-config-actions">
       <button type="button" class="daily-config-create" aria-label="新建配置" title="新建配置">＋</button>
       <button type="button" class="config-more" aria-label="管理当前配置" aria-expanded="false">⋯</button>
       <div class="config-menu" hidden>
       <button type="button" class="daily-config-rename">重命名</button>
       <button type="button" class="daily-copy">复制</button>
       <button type="button" class="daily-config-delete">删除</button></div>
      </div>
      <button type="button" class="daily-add-toggle" aria-expanded="false">＋ 选择任务</button></div>
     <div class="daily-shelf" hidden>
      <div class="daily-shelf-cards"></div>
     </div>

       <div class="queue-options">
     <label class="daily-trust-option" title="按角色记录本机完成进度，每天北京时间 05:00 重置。封印忍者跨配置共用当天进度。按奖励次数的组队副本会重新核对友情资格。全部跳过时仍按下方托管开关执行。"><input type="checkbox" class="daily-skip"> 跳过今日已完成的任务</label>
     <label class="daily-trust-option" title="普通运行没有勾选任务或全部跳过时也会进入托管，仅重试失败任务时除外。使用游戏内已配置的托管项目，当日首次托管可能消耗1张已有托管卡，不自动购买。"><input type="checkbox" class="daily-trust"> 完成后进入游戏托管</label>
       </div>
       <div class="daily-list"></div>
      </section>

     </div>
     <p class="daily-profile-warning" role="status" hidden></p><p class="daily-copy-result" role="status" hidden></p><p class="daily-error" role="alert" hidden></p>
    </section>
    <aside class="daily-monitor" aria-label="运行监控">
     <div class="daily-run-controls"><p class="daily-run-status" role="status">正在读取队列…</p><div class="daily-run-buttons"><button type="button" class="daily-run" disabled>▷ 开始运行</button><button type="button" class="daily-stop" disabled>停止</button></div></div>
     <div class="daily-report" style="padding:10px 16px;font-size:13px;line-height:1.7;border-bottom:1px solid var(--border)">
      <div title="封印忍者按当前角色的今日进度统计，其他任务按相同选项统计。按奖励次数的组队副本不计入今日进度。"></div>
      <div></div><div class="daily-incomplete" role="status" hidden></div><button type="button" class="daily-skip-activity" hidden>本轮跳过</button><button type="button" class="daily-retry" hidden>仅重试失败任务</button>
     </div>
     <div class="timed-overview"></div>
     <div class="daily-feed-heading"><h3>运行动态</h3><button type="button" class="daily-clear">清空</button></div>
     <div class="daily-feed" role="log" aria-live="polite" aria-label="运行动态"></div>
    </aside>
   </div>
   <footer class="daily-footer">关闭面板不会停止日常。活动设置自动保存，不计入日常进度。切换标签后活动继续在原角色运行，需停止时请点「停止」。</footer>
  </section>`;
  const query=s=>overlay.querySelector(s),list=query('.daily-list'),shelf=query('.daily-shelf');
  const shelfCards=query('.daily-shelf-cards'),error=query('.daily-error'),feed=query('.daily-feed');
  let closed=false,pending=false,state=null,timer=null,request=0,shelfOpen=false,initialized=false,dragType=null,info=null;
  let queueKey='',feedKey='',shelfKey='',configurationKey='';const expanded=new Set();
  const locked=()=>pending || !!state?.queued || !!state?.active || !!state?.stopping;
  function showError(message){error.textContent=message;error.hidden=!message;}
  function render(){
   const items=state?.items || [],disabled=locked();
   const canEdit=!!state?.configurationId && !disabled;
   const warning=query('.daily-profile-warning');
   warning.hidden=!state?.skippedItems;
   warning.textContent=state?.skippedItems?'已跳过 '+state.skippedItems+' 项无效或重复任务。修改执行计划后将保存当前列表。':'';
   renderConfigurations(disabled);
   query('.daily-skip').checked=!!state?.skipDone;query('.daily-skip').disabled=!canEdit;
   query('.daily-trust').checked=!!state?.trustAfter;query('.daily-trust').disabled=!canEdit;

   query('.queue-count').textContent=items.length+' 项';
   const add=query('.daily-add-toggle');add.disabled=!state?.configurationId;
   add.textContent=shelfOpen?'收起':'＋ 选择任务';add.setAttribute('aria-expanded',String(shelfOpen));shelf.hidden=!shelfOpen;
   const nextShelfKey=JSON.stringify([items.map(item=>item.type),canEdit]);
   if(shelfKey!==nextShelfKey){shelfKey=nextShelfKey;shelfCards.innerHTML=catalog.tasks.map(task=>`<button type="button" class="daily-available" data-add="${task.type}" ${canEdit?'':'disabled'}>${task.label}<span>${items.some(item=>item.type===task.type)?'已添加':'＋'}</span></button>`).join('');}
   const counts=state?.report;
   const report=query('.daily-report');
   report.hidden=!counts;
   if(counts){
    report.children[0].textContent=counts.unavailable?'今日完成记录暂不可用，请核对后运行':'今日日常已完成 '+counts.today+' / '+counts.tracked+(counts.tracked<counts.total?'（按奖励组队另计）':'');
    const metrics={本轮完成:counts.success,未完成:counts.incomplete,已做跳过:counts.already,条件跳过:counts.skipped,
     失败:counts.error,停止:counts.stopped,待执行:state.active||state.queued?counts.waiting:0,运行中:counts.running};
    report.children[1].textContent=Object.entries(metrics).filter(([,n])=>n>0).map(([label,n])=>label+' '+n).join(' · ');
    report.children[1].hidden=!report.children[1].textContent;
    const notice=query('.daily-incomplete');
    notice.hidden=!counts.notice;
    if(notice.textContent!==(counts.notice||''))notice.textContent=counts.notice||'';
    query('.daily-retry').hidden=!canEdit || !counts.retryable;
   }
   const timed=state?.timed;
   if(activitiesOnly)query('.daily-run-controls').hidden=!timed;
   const running=state?.active||state?.queued;
   const recovery=state?.recovery;
   const skip=query('.daily-skip-activity');
   skip.hidden=!recovery||!canEdit||!!timed||running||!state.hasTimed;
   if(recovery)skip.textContent='本轮跳过'+recovery.label;
   query('.daily-run').textContent=running?'正在运行':recovery?'重新核对并运行':'▷ 开始运行';
   query('.daily-stop').textContent='停止';
   query('.daily-run').disabled=!canEdit || !guestId || !!timed?.stopping || (!state?.hasTimed&&!state?.trustAfter&&!items.some(item=>item.enabled));
   query('.daily-stop').disabled=pending || !!state?.stopping || (!running&&(!timed||timed.stopping));
   query('.daily-clear').disabled=pending || !state?.activity.length;
   let summary=state?.configurationId?state.summary:state?'请先进入角色':guestId?'正在读取队列…':'请先选择游戏标签页';
   if(timed){
    if(timed.stopping)summary=timed.returning?'已停止'+timed.title+'自动操作，等待返回木叶后运行日常':'正在停止'+timed.title;
    else if(timed.waiting&&state.active&&!state.paused)summary+='\n当前任务完成后参加'+timed.title;
    else{
     summary='正在运行 · '+timed.title;
     if(state.queued)summary+='\n日常已排队，等待'+timed.title+'完成后开始';
     else if(state.paused)summary+='\n日常已暂停，等待'+timed.title+'完成后继续';
    }
   }
   query('.daily-run-status').textContent=summary;
   const nextKey=JSON.stringify([items,state?.results,state?.current,counts?.sealedWins,counts?.sealedByEnd,disabled,[...expanded]]);
   if(queueKey!==nextKey){queueKey=nextKey;renderQueue(items,disabled);}
   renderFeed();
  }
  function renderConfigurations(disabled){
   const configurations=state?.configurations || [],selected=state?.configurationId;
   const key=JSON.stringify([configurations,selected,disabled]);
   if(configurationKey===key)return;
   configurationKey=key;
   const tabs=query('.daily-config-tabs');
   tabs.innerHTML=configurations.map(({id,name})=>`<button type="button" data-configuration="${escape(id)}" aria-pressed="${id===selected}" title="${escape(name)}" ${disabled?'disabled':''}>${escape(name)}</button>`).join('');
   query('.daily-copy').disabled=disabled || !selected;
   query('.daily-config-create').disabled=disabled || !selected;
   query('.daily-config-rename').disabled=disabled || !selected;
   query('.daily-config-delete').disabled=disabled || configurations.length<2;
   const current=tabs.querySelector('[aria-pressed="true"]');
   if(current){
    const box=current.getBoundingClientRect(),strip=tabs.getBoundingClientRect();
    tabs.scrollLeft+=Math.min(0,box.left-strip.left)+Math.max(0,box.right-strip.right);
   }
  }
  function renderQueue(items,disabled){
   const focus=document.activeElement?.getAttribute('data-focus');
   if(!items.length){list.innerHTML='<div class="daily-empty-plan"><span>＋</span><h4>还没有日常任务</h4><p>在「选择任务」中添加日常，或在上方设置限时活动。</p></div>';return;}
   list.innerHTML=items.map(item=>{
    const task=catalog.get(item.type),status=state.results[item.type],opened=expanded.has(item.type);
    const fields=catalog.visibleFields(task,item.options).map(field=>{
     const selected=item.options[field.key];
     const key=`${item.type}-${field.key}`;
     const attributes=`data-type="${item.type}" data-field="${field.key}" ${disabled?'disabled':''}`;
     if(field.integer){
      return `<label class="daily-field"><span>${field.label}</span><input type="number" min="1" max="${Number.MAX_SAFE_INTEGER}" step="1" required ${attributes} data-focus="${key}" value="${escape(selected)}"></label>`;
     }
     if(field.multiple){
      const priority=selected??[];
      const selectedRows=priority.map((name,index)=>`<li><span>${escape(name)}</span>${[-1,1].map(step=>`
       <button type="button" data-priority-step="${step}" data-priority-index="${index}"
        data-priority-type="${item.type}" data-priority-field="${field.key}"
        ${disabled || index+step<0 || index+step>=priority.length?'disabled':''}
        aria-label="${step<0?'上移':'下移'} ${escape(name)}">${step<0?'↑':'↓'}</button>`).join('')}</li>`).join('');
      return `<fieldset class="daily-checkbox-field"><legend>${field.label}</legend>${field.choices.map((choice,index)=>`
       <label><input type="checkbox" ${attributes} data-focus="${key}-${index}" value="${escape(choice.value)}" ${priority.includes(choice.value)?'checked':''}> ${escape(choice.label)}</label>`).join('')}</fieldset>
       ${selectedRows?`<fieldset class="daily-priority-field"><legend>避让优先级（越靠前越优先避开）</legend><ol>${selectedRows}</ol></fieldset>`:''}`;
     }
     const title=escape(task.label+' '+field.label);
     const current=escape(field.choices.find(choice=>choice.value===selected).label);
     // Keep the choices inside the page. A native select popup can be invisible under Wine.
     const control=disabled ? `<button type="button" class="daily-choice-disabled" disabled aria-label="${title}：${current}">${current}</button>`
      : `<details class="daily-choice">
       <summary data-focus="${key}" aria-label="${title}：${current}">${current}</summary>
       <div class="daily-choice-options" role="group" aria-label="${title}">
        ${field.choices.map((choice,index)=>`<button type="button" ${attributes} data-choice="${index}" aria-pressed="${choice.value===selected}">${escape(choice.label)}</button>`).join('')}
       </div>
      </details>`;
     return `<div class="daily-field daily-single-choice"><span>${escape(field.label)}</span>${control}</div>`;
    }).join('');
    const roundsHint=item.type==='team-dungeon'?'<p class="daily-rounds-hint">'+(item.options.rounds?
     '本轮从零开始计数。中断后请改为剩余场次，活动结束后切回「按奖励次数」。':
     '奖励次数用完即结束。「寻找真卷轴」不会自动识别，活动期间请按需选择固定场次。')+'</p>':'';
    return `<article class="daily-row ${status==='running'?'is-running':''}" data-type="${item.type}">
     <div class="daily-row-heading">
      <button type="button" class="daily-drag" draggable="${!disabled}" data-drag="${item.type}" data-focus="drag-${item.type}" ${disabled?'disabled':''} aria-label="拖动排序：${task.label}" title="拖动排序；也可按 Alt + 上下方向键">⠿</button>
      <input type="checkbox" class="daily-enabled" data-enable="${item.type}" ${item.enabled?'checked':''} ${disabled?'disabled':''} aria-label="执行 ${task.label}">
      <button type="button" class="daily-row-main" data-expand="${item.type}" data-focus="expand-${item.type}" aria-expanded="${opened}"><strong>${task.label}</strong><span class="daily-item-summary">${escape(catalog.summary(item))}</span></button>
      ${status?`<span class="daily-result ${status}">${resultLabels[status]}</span>`:''}
      <button type="button" class="daily-info-button" data-info="${item.type}" aria-label="查看${task.label}任务说明" title="查看任务说明">ⓘ</button>
      <button type="button" class="daily-remove" data-remove="${item.type}" ${disabled?'disabled':''} aria-label="移除${task.label}" title="从队列移除">×</button>
     </div>
     ${opened?`<div class="daily-configuration">${fields || '<p>无需额外配置，使用当前编队。可点击右侧 ⓘ 查看巡查路线和任务说明。</p>'}${roundsHint}</div>`:''}
    </article>`;
   }).join('');
   const wins=state.report?.sealedWins,byEnd=state.report?.sealedByEnd||0;
   const sealed=list.querySelector('[data-expand="sealed-ninja"] .daily-item-summary');
   if(sealed && [0,1,2].includes(wins))sealed.append(' · '+catalog.sealedProgressText(wins+byEnd,byEnd));
   if(focus)list.querySelector(`[data-focus="${focus}"]`)?.focus({preventScroll:true});
  }
  function renderFeed(){
   const activity=state?.activity || [],key=activity.map(item=>item.id+':'+item.kind).join(',');
   if(feedKey===key && feed.childElementCount)return;feedKey=key;
   const bottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<40;
   if(!activity.length){feed.innerHTML='<div class="daily-feed-empty"><span>☷</span><h4>暂无运行动态</h4><p>任务开始后，将在此处显示状态更新。</p></div>';return;}
   feed.innerHTML=activity.map(item=>{
    const time=timeFormat.format(item.time);
    return `<div class="daily-event ${escape(item.kind)}"><time>${time}</time><p>${escape(item.message)}</p></div>`;
   }).join('');
   if(bottom)feed.scrollTop=feed.scrollHeight;
  }
  function apply(next){
   if(activitiesOnly){
    const {timed,epoch,active,queued,paused,stopping}=next;
    next={timed,epoch,active,queued,paused,stopping,activity:[],items:[],configurations:[]};
   }
   if(!initialized || state?.configurationId!==next.configurationId){
    initialized=true;shelfOpen=!!next.configurationId && !next.items.length;
    expanded.clear();query('.task-scroll').scrollTop=0;
   }
   state=next;render();
  }
  async function refresh(){
   if(closed || activitiesOnly)return;clearTimeout(timer);
   if(!pending && guestId){const version=++request;try{
    const next=await invoke('daily-queue','state',guestId);if(closed || version!==request)return;apply(next);
   }catch(e){if(!closed && version===request)showError('当前标签页不可用：'+(e.message || '请关闭页面后重新打开'));}}
   if(!closed)timer=setTimeout(refresh,1000);
  }
  async function command(action,payload){
   if(closed || pending || !guestId)return;
   const focusKey=document.activeElement?.getAttribute('data-focus');
   request++;pending=true;showError('');render();
   try{const next=await invoke('daily-queue',action,guestId,payload);if(!closed)apply(next);}
   catch(e){if(!closed)showError(e.message?.replace(/^.*?Error invoking remote method 'daily-queue': (?:Error: )?/,'') || '操作失败，请重试');}
   finally{
    if(!closed){
     pending=false;render();
     if(focusKey && !info)list.querySelector(`[data-focus="${focusKey}"]`)?.focus({preventScroll:true});
     if(['create','select','delete'].includes(action))query('.daily-config-tabs [aria-pressed="true"]')?.focus({preventScroll:true});
     refresh();
    }
   }
  }
  function save(items,trustAfter=!!state?.trustAfter,skipDone=!!state?.skipDone){return command('save',{items,trustAfter,skipDone,expectedId:state?.configurationId,expectedRevision:state?.planRevision});}
  function saveField(type,key,value){
   return save(state.items.map(item=>item.type===type?{...item,options:{...item.options,[key]:value}}:item));
  }
  function configure(action,id,name){return command(action,{id,name,expectedId:state?.configurationId,expectedRevision:state?.planRevision});}
  function move(type,target){
   if(locked() || !state)return;
   const items=state.items.slice(),from=items.findIndex(item=>item.type===type);
   if(from<0 || target<0 || target>=items.length || from===target)return;
   items.splice(target,0,items.splice(from,1)[0]);save(items);
  }
  function showInfo(type,button){
   if(info)info.remove();const task=catalog.get(type);info=document.createElement('div');info.className='daily-info-overlay';
   info.innerHTML=`<section class="daily-info-dialog" role="dialog" aria-modal="true" aria-labelledby="dailyInfoTitle"><header><h3 id="dailyInfoTitle">${task.label} · 任务说明</h3><button type="button" aria-label="关闭任务说明">×</button></header><p></p></section>`;
   info.querySelector('p').textContent=task.description;
   const closeInfo=()=>{info?.remove();info=null;button?.focus({preventScroll:true});};
   info.querySelector('button').onclick=closeInfo;info.onclick=event=>{if(event.target===info)closeInfo();};
   overlay.appendChild(info);info.querySelector('button').focus();
  }
  function editConfiguration(action,button){
   const selected=state?.configurations.find(config=>config.id===state.configurationId);
   if(!selected || locked())return;
   const expectedRevision=state.planRevision;
   const renaming=action==='rename';
   info=document.createElement('div');info.className='daily-info-overlay';
   info.innerHTML=`<form class="daily-info-dialog daily-config-dialog" role="dialog" aria-modal="true" aria-labelledby="dailyConfigTitle">
    <header><h3 id="dailyConfigTitle">${renaming?'重命名配置':'删除配置'}</h3><button type="button" aria-label="关闭">×</button></header>
    ${renaming?'<label>配置名称<input class="daily-config-name" maxlength="40" required></label>':'<p></p>'}
    <div class="daily-config-dialog-actions"><button type="button" class="daily-config-cancel">取消</button><button type="submit">${renaming?'保存':'删除'}</button></div>
   </form>`;
   const form=info.querySelector('form'),input=info.querySelector('input');
   if(input)input.value=selected.name;
   else info.querySelector('p').textContent='删除「'+selected.name+'」及其中保存的任务？';
   const closeDialog=()=>{info.remove();info=null;button.focus({preventScroll:true});};
   info.querySelector('header button').onclick=closeDialog;
   info.querySelector('.daily-config-cancel').onclick=closeDialog;
   info.onclick=event=>{if(event.target===info)closeDialog();};
   form.onsubmit=event=>{
    event.preventDefault();
    const name=input?.value.trim();
    if(input && !name){input.focus();return;}
    closeDialog();command(action,{id:selected.id,name,expectedId:selected.id,expectedRevision});
   };
   overlay.appendChild(info);
   if(input){input.focus();input.select();}
   else info.querySelector('.daily-config-cancel').focus();
  }
  function closeChoice(choice){
   choice.open=false;
   choice.querySelector('summary').focus({preventScroll:true});
  }
  overlay.addEventListener('click',event=>{
   const openChoice=list.querySelector('.daily-choice[open]');
   if(openChoice && !openChoice.contains(event.target))openChoice.open=false;
   const button=event.target.closest('button');if(!button)return;
   if(button.closest('.activity-view'))return;
   if(button.hasAttribute('data-choice')){
    if(locked() || !state)return;
    const {type,field,choice}=button.dataset;
    closeChoice(button.closest('.daily-choice'));
    if(button.getAttribute('aria-pressed')!=='true'){
     const definition=catalog.get(type).fields.find(entry=>entry.key===field);
     saveField(type,field,definition.choices[Number(choice)].value);
    }
    return;
   }
   if(button.hasAttribute('data-priority-step')){
    if(locked() || !state)return;
    const {priorityType,priorityField,priorityIndex,priorityStep}=button.dataset;
    const item=state.items.find(row=>row.type===priorityType);
    if(!item)return;
    const ordered=item.options[priorityField].slice();
    const index=Number(priorityIndex),target=index+Number(priorityStep);
    if(index<0 || index>=ordered.length || target<0 || target>=ordered.length)return;
    ordered.splice(target,0,ordered.splice(index,1)[0]);
    saveField(priorityType,priorityField,ordered);
    return;
   }
   if(button.hasAttribute('data-configuration') && !locked()){
    if(button.dataset.configuration!==state.configurationId)configure('select',button.dataset.configuration);
    return;
   }
   if(button.hasAttribute('data-add')){
    if(locked() || !state)return;const type=button.dataset.add,existing=state.items.find(item=>item.type===type);
    if(existing){expanded.add(type);queueKey='';render();list.querySelector(`[data-type="${type}"]`)?.scrollIntoView({block:'nearest'});}
    else {expanded.add(type);save([...state.items,{type,enabled:true,options:{...catalog.get(type).defaults}}]);}
   }
   if(button.hasAttribute('data-expand')){const type=button.dataset.expand;expanded.has(type)?expanded.delete(type):expanded.add(type);render();}
   if(button.hasAttribute('data-info'))showInfo(button.dataset.info,button);
   if(button.hasAttribute('data-remove') && !locked())save(state.items.filter(item=>item.type!==button.dataset.remove));
  });
  overlay.addEventListener('change',event=>{
   if(locked() || !state)return;const control=event.target;
   if(control.classList.contains('daily-skip')){save(state.items,state.trustAfter,control.checked);return;}
   if(control.classList.contains('daily-trust')){save(state.items,control.checked);return;}
   if(control.hasAttribute('data-enable'))save(state.items.map(item=>item.type===control.dataset.enable?{...item,enabled:control.checked}:item));
   if(control.hasAttribute('data-field')){
    const task=catalog.get(control.dataset.type),field=task.fields.find(field=>field.key===control.dataset.field);
    const selected=state.items.find(item=>item.type===task.type)?.options[field.key]??[];
    if(field.integer){
     if(!control.reportValidity() || !Number.isSafeInteger(control.valueAsNumber)){
      control.value=selected;
      return;
     }
     saveField(task.type,field.key,control.valueAsNumber);
     return;
    }
    if(field.multiple)saveField(task.type,field.key,control.checked?[...selected,control.value]:selected.filter(name=>name!==control.value));
   }
  });
  overlay.addEventListener('dragstart',event=>{
   const handle=event.target.closest('[data-drag]');if(!handle || locked()){event.preventDefault();return;}
   dragType=handle.dataset.drag;event.dataTransfer.setData('text/plain',dragType);event.dataTransfer.effectAllowed='move';
  });
  overlay.addEventListener('dragover',event=>{if(dragType && !locked() && event.target.closest('.daily-row')){event.preventDefault();event.dataTransfer.dropEffect='move';}});
  overlay.addEventListener('drop',event=>{
   const row=event.target.closest('.daily-row');if(!row || !dragType || locked())return;event.preventDefault();
   const type=dragType;dragType=null;move(type,state.items.findIndex(item=>item.type===row.dataset.type));
  });
  overlay.addEventListener('dragend',()=>{dragType=null;});
  query('.daily-add-toggle').onclick=()=>{shelfOpen=!shelfOpen;render();};
  const more=query('.config-more'),menu=query('.config-menu');
  function showMenu(open){
   menu.hidden=!open;
   more.setAttribute('aria-expanded',String(open));
  }
  more.onclick=()=>showMenu(menu.hidden);
  overlay.addEventListener('click',e=>{
   if(!more.contains(e.target))showMenu(false);
  },true);
  overlay.addEventListener('focusin',e=>{
   if(!menu.contains(e.target)&&e.target!==more)showMenu(false);
  });
  query('.daily-copy').onclick=async()=>{
   if(locked() || info)return;
   query('.daily-copy-result').hidden=true;
   const button=more,expected={expectedId:state.configurationId,expectedRevision:state.planRevision};
   const call=(action,args={})=>invoke('daily-queue',action,guestId,{...expected,...args});
   const dialog=document.createElement('div');dialog.className='daily-info-overlay';
   dialog.innerHTML='<section class="daily-info-dialog" role="dialog" aria-modal="true" aria-label="复制日常配置"><header><h3>复制日常配置</h3><button aria-label="关闭">×</button></header><p>只复制任务、参数和两个开关，不复制完成记录。新增配置后需在目标角色中选择。</p><div class="sources"></div><div class="daily-config-dialog-actions"><input maxlength="40" placeholder="模板名称"><button>保存当前为模板</button><button>删除模板</button></div><div class="destinations"></div><label><input type="checkbox" class="overwrite"> 覆盖目标当前配置</label><p role="status"></p><div class="daily-config-dialog-actions"><button type="submit">新增配置</button></div></section>';
   const get=s=>dialog.querySelector(s);
   info=dialog;overlay.appendChild(dialog);
   const closeButton=get('header button');
   const [saveTemplate,remove,applyButton]=dialog.querySelectorAll('.daily-config-dialog-actions button');
   let busy=false,ready=false,template='';
   function updateActions(){
    closeButton.disabled=busy;
    saveTemplate.disabled=applyButton.disabled=busy || !ready;
    remove.disabled=saveTemplate.disabled || !template;
   }
   updateActions();
   const quit=()=>{if(!busy){dialog.remove();info=null;button.focus();}};
   closeButton.onclick=quit;closeButton.focus();
   function choice(parent,text,radio=false){
    const label=document.createElement('label'),input=document.createElement('input');
    label.style.cssText='display:block;padding:5px;font-size:13px';
    input.type=radio?'radio':'checkbox';if(radio)input.name='daily-source';
    label.append(input,' '+text);parent.append(label);return input;
   }
   const status=get('[role=status]');
   async function load(){
    const {templates,targets}=await call('targets');
    if(!dialog.isConnected)return;
    const source=get('.sources'),dest=get('.destinations');
    source.textContent='';dest.textContent='';
    const rows=[],groups=new Map();
    function select(id){
     template=id;
     for(const [target,box] of rows){
      box.disabled=target.self && !id;
      if(box.disabled)box.checked=false;
     }
     updateActions();
    }
    for(const entry of [{id:'',name:'当前配置'},...templates]){
     const input=choice(source,entry.name,true);input.checked=!entry.id;
     input.onchange=()=>select(entry.id);
    }
    for(const target of targets){
     if(!groups.has(target.group)){
      const section=document.createElement('fieldset');
      section.style.cssText='margin:12px 0;padding:8px;border:1px solid var(--border)';
      dest.append(section);groups.set(target.group,section);
      const all=choice(section,'整组 · '+target.group);
      all.onchange=()=>{for(const [row,box] of rows)if(row.group===target.group && !box.disabled)box.checked=all.checked;};
     }
     rows.push([target,choice(groups.get(target.group),target.label+(target.self?'（当前）':''))]);
    }
    ready=true;select('');
    async function run(action,args){
     if(busy)return;
     busy=true;updateActions();
     try{
      const result=await call(action,args);
      status.textContent=result;
      if(action==='copy' && result!=='已取消'){
       busy=false;quit();const notice=query('.daily-copy-result');notice.textContent=result;notice.hidden=false;refresh();return;
      }
      try{await load();}catch{ready=false;status.textContent=result+'。请重开复制窗口刷新列表。';}
     }
     catch(e){status.textContent=e.message;}
     finally{busy=false;updateActions();}
    }
    saveTemplate.onclick=()=>run('template',{name:get('[maxlength]').value});
    remove.onclick=()=>{if(template)run('remove',{template});};
    const overwrite=get('.overwrite');
    overwrite.checked=false;applyButton.textContent='新增配置';
    overwrite.onchange=()=>{applyButton.textContent=overwrite.checked?'覆盖配置':'新增配置';};
    applyButton.onclick=()=>{
     const tokens=rows.filter(([,box])=>box.checked && !box.disabled).map(([row])=>row.token);
     if(!tokens.length){status.textContent='请选择目标角色';return;}
     run('copy',{template,tokens,overwrite:overwrite.checked});
    };
   }
   try{await load();}catch(e){status.textContent=e.message;}
  };
  query('.daily-config-create').onclick=()=>configure('create');
  query('.daily-config-rename').onclick=()=>editConfiguration('rename',more);
  query('.daily-config-delete').onclick=()=>editConfiguration('delete',more);
  query('.daily-skip-activity').onclick=()=>{
   if(!locked()&&state?.recovery)command('start',{skipActivity:state.recovery.id,expectedId:state.configurationId,expectedRevision:state.planRevision});
  };
  query('.daily-retry').onclick=()=>{
   if(!locked() && state?.report?.retryable)
    command('start',{retry:true,expectedId:state.configurationId,expectedRevision:state.planRevision});
  };
  query('.daily-run').onclick=()=>command('start',{expectedId:state?.configurationId,expectedRevision:state?.planRevision});query('.daily-stop').onclick=stopControl;query('.daily-clear').onclick=()=>command('clearActivity');
  function stopControl(){
   if(!state||pending||info)return;
   const {timed,epoch,active,queued}=state;
   const stop=scope=>command('stop',{scope,id:timed?.id??null,epoch,queued:!!queued});
   if(!timed||timed.stopping)return stop('daily');
   if(!active&&!queued)return stop('activity');
   // Capture this exact run. Polling may show a different owner before the user chooses.
   info=document.createElement('div');info.className='daily-info-overlay';
   info.innerHTML=`<section class="daily-info-dialog daily-stop-dialog" role="dialog" aria-modal="true" aria-labelledby="dailyStopTitle">
    <header><h3 id="dailyStopTitle">要停止哪些任务？</h3><button type="button" aria-label="取消">×</button></header>
    <p></p><p>停止助手不会放弃已接任务或退出战斗。若仍可能自动进场，日常也会停止，请先核对游戏状态。后续活动仍按设置监听。</p>
    <div class="daily-config-dialog-actions">
     <button type="button" data-stop="activity">仅停止限时活动</button>
     <button type="button" data-stop="daily">仅停止日常</button>
     <button type="button" data-stop="all">全部停止</button>
    </div></section>`;
   info.querySelector('p').textContent=timed.waiting?'当前日常结束后将参加'+timed.title+'。':
    '正在执行'+timed.title+'，日常'+(queued?'已排队。':'已暂停。');
   const dismissDialog=()=>{info.remove();info=null;query('.daily-stop').focus({preventScroll:true});};
   info.querySelector('header button').onclick=dismissDialog;
   info.onclick=event=>{if(event.target===info)dismissDialog();};
   for(const button of info.querySelectorAll('[data-stop]')){
    button.onclick=()=>{dismissDialog();stop(button.dataset.stop);};
   }
   overlay.appendChild(info);info.querySelector('header button').focus();
  }
  function close(){
   if(closed)return;closed=true;request++;clearTimeout(timer);activity.dispose();overlay.remove();
   if(currentPanel?.close===close)currentPanel=null;restoreFocus?.focus();
  }
  query('.daily-close').onclick=close;overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
  function dismiss(){
   if(!menu.hidden){showMenu(false);more.focus();return true;}
   if(activity.dismissChoices(true))return true;
   const openChoice=list.querySelector('.daily-choice[open]');
   if(info)info.querySelector('button').click();
   else if(openChoice)closeChoice(openChoice);
   else close();
   return true;
  }
  overlay.addEventListener('keydown',event=>{
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss();return;}
   const choice=event.target.closest('.daily-choice');
   if(choice && ['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
    event.preventDefault();
    const options=[...choice.querySelectorAll('[data-choice]')],index=options.indexOf(event.target);
    let next=options.find(option=>option.getAttribute('aria-pressed')==='true');
    if(event.key==='Home')next=options[0];
    else if(event.key==='End')next=options[options.length-1];
    else if(index>=0)next=options[Math.max(0,Math.min(options.length-1,index+(event.key==='ArrowDown'?1:-1)))];
    const previous=list.querySelector('.daily-choice[open]');
    if(previous && previous!==choice)previous.open=false;
    choice.open=true;next.focus();return;
   }
   const handle=event.target.closest('[data-drag]');
   if(handle && event.altKey && ['ArrowUp','ArrowDown'].includes(event.key)){
    event.preventDefault();const index=state.items.findIndex(item=>item.type===handle.dataset.drag);move(handle.dataset.drag,index+(event.key==='ArrowUp'?-1:1));
   }
   if(event.key==='Tab'){
    const controls=[...(info || overlay).querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary')].filter(control=>control.getClientRects().length);
    const first=controls[0],last=controls[controls.length-1];
    if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
   }
  });
  if(activitiesOnly){
   query('.daily-page').classList.add('timed-only');
   const controls=query('.daily-run-controls');
   query('.daily-run').hidden=true;
   query('.task-scroll').insertBefore(controls,query('.activity-view'));
   query('#dailyTitle').textContent='限时活动';

   query('.daily-footer').textContent='切换标签不会停止活动，请用「停止」结束。';
  }
  const activity=window.mountTimedActivities(query('.activity-view'),invoke,guestId,
   query('.timed-overview'),
   activitiesOnly?control=>{
    if(!closed&&!pending)apply(control);
   }:null);
  currentPanel={close,dismiss};document.body.appendChild(overlay);query('.daily-close').focus();render();
  if(!activitiesOnly)refresh();
 }
 return {open,close:()=>currentPanel?.close(),dismiss:()=>currentPanel?.dismiss()};
})();
