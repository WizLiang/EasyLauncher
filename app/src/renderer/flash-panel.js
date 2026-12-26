'use strict';
(()=>{
 const get=id=>document.getElementById('flash'+id);
 const panel=get('Panel'),toggle=get('Toggle'),summary=get('Summary'),rows=get('Rows');
 const tabs=get('Tabs'),filter=get('Problems');
 const states={loaded:'已加载',unsupported:'未适配',failed:'加载失败',pending:'处理中',
  interrupted:'已中断',disabled:'已关闭',notTriggered:'尚未触发',unknown:'未采集'};
 const reasons={response:'资源响应异常',oversize:'资源过大',timeout:'处理超时',missingAsset:'缺少组件',
  exception:'处理异常',resumeFailed:'放行原版失败'};
 const stages={game:'游戏入口已加载',player:'已检测到角色',confirmed:'角色已确认',
  assetDns:'游戏资源域名解析失败',assetOffline:'游戏资源加载时网络中断或切换',
  assetIncomplete:'游戏资源返回为空或不完整',
  assetConnection:'游戏资源连接中断',assetTimeout:'游戏资源加载超时',assetHttp:'游戏入口资源返回异常',
  loadSlow:'等待角色加载',loadTimeout:'角色加载超时',timeout:'身份确认超时',
  loginPage:'官方登录页',loginFrame:'内嵌登录页',homePage:'返回官网',selectionPage:'选区页',hallPage:'游戏大厅',
  failed:'网页加载失败',networkError:'网络异常',pluginCrash:'插件异常退出',rendererExit:'页面进程退出',
  missingIdentity:'身份待确认',ambiguous:'身份信息不一致',checkFailed:'检查失败'};
 const steps={refreshRequested:'请求原页刷新',returnedHome:'返回官网',reentryStarted:'手动重进',reentryConfirmed:'重进已确认'};
 let list=[],selected=null,revision=0;
 function add(parent,tag,text){
  const node=document.createElement(tag);
  node.textContent=text;
  parent.appendChild(node);
  return node;
 }
 function render(focus=false){
  rows.textContent=tabs.textContent='';
  const current=list.find(t=>t.tab===selected)||list.find(t=>!t.closed)||list[0];
  if(!current){summary.textContent='暂无记录，请打开游戏后刷新状态。';return;}
  selected=current.tab;
  for(const tab of list){
   const button=add(tabs,'button','标签 '+tab.tab+(tab.closed?' · 已关闭':''));
   button.type='button';
   button.setAttribute('aria-pressed',String(tab===current));
   button.onclick=()=>{selected=tab.tab;render(true);};
   if(focus&&tab===current)button.focus();
  }
  const counts={},versions=new Set();
  for(const [name,item] of Object.entries(current.resourceAdapters)){
   const status=states[item.status];
   counts[status]=(counts[status]||0)+1;
   if(item.version)versions.add(item.version);
   const problem=['failed','unsupported','interrupted'].includes(item.status);
   if(filter.checked&&!problem)continue;
   const line=add(rows,'div','');
   const badge=add(line,'strong',status);
   if(problem)badge.className='problem';
   add(line,'span',name);
   const detail=[item.version,item.attempts&&item.attempts+' 次',
    item.durationMs!=null&&item.durationMs+' ms',reasons[item.reason],
    item.originalContinued?'已放行原版':item.status==='unsupported'?'共用资源保留原功能':''];
   if(detail.some(Boolean))add(line,'small',detail.filter(Boolean).join(' · '));
  }
  rows.scrollTop=0;
  if(!rows.childElementCount)add(rows,'div','本页没有已记录的异常。');
  const monitor={ready:'监测就绪',failed:'监测初始化失败',unknown:'监测未就绪'};
  summary.textContent=[monitor[current.monitor],...versions,...Object.entries(counts).map(([k,v])=>k+' '+v)].join(' · ');
  const progress=(current.gameLoading||[]).map(s=>stages[s.event]).filter(Boolean);
  if(progress.length)add(summary,'div','最近加载 · '+progress.slice(-4).join(' → '));
  if(current.previousCrew){
   const item=current.previousCrew;
   add(summary,'div',['此前转职适配',states[item.status],item.version,reasons[item.reason],
    item.originalContinued&&'已放行原版'].filter(Boolean).join(' · '));
  }
  if(current.transferRecovery.length)add(summary,'div','本标签转职记录 · '+current.transferRecovery.map(s=>steps[s.event]).join(' → '));
 }
 async function refresh(){
  const id=++revision;
  list=[];
  rows.textContent=tabs.textContent='';
  summary.textContent='读取中…';
  try{
   const data=await window.easyIPC.invoke('flash-status');
   if(id!==revision)return;
   if(!data)throw Error();
   list=(data.flashTabs||[]).slice().reverse();
   render();
  }catch{if(id===revision)summary.textContent='状态读取失败，请重试。';}
 }
 toggle.onclick=()=>{
  panel.hidden=!panel.hidden;
  toggle.setAttribute('aria-expanded',String(!panel.hidden));
  if(!panel.hidden)return refresh();
  revision++;
  list=[];
  rows.textContent=tabs.textContent=summary.textContent='';
 };
 get('Refresh').onclick=refresh;
 filter.onchange=()=>{if(list.length)render();};
})();
