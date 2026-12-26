'use strict';

// Only stable, local names enter the export. Never retain URLs or errors.
const catalog = new Map([
  ['玩家显示',null],['转职后原页刷新',null],['战斗特效清理',null],['不良状态显示','battleStatusDisplay'],
  ['神罚六天舞特效',null],['终焉斑特效',null],['游戏帧率','gameFrameRate'],['邮箱辅助','mailAssist'],
  ['减弱站街特效','reduceStreetEffects'],['屏蔽其他玩家','isolateMapPlayers'],['密卷辅助','assistLevels'],['喵问答辅助','meowQuizAssist'],
  ['按收集属性修行','assistLevels'],['忍者协助','assistLevels'],['时装筛选','fashionFilters'],
  ['八门修炼','autoEightGates'],['一键达摩','autoDamo'],['嘉年华概率','carnivalOdds'],['忍者拼图','autoNinjaJigsaw'],
  ['任务总动员辅助','missionCardsAssist'],['忍具特训辅助','weaponTrainingAssist'],['商人体力药水','autoMerchantPotions']
]);
const loading = new Set(['loadSlow','loadTimeout','networkError',
  'assetDns','assetOffline','assetConnection','assetIncomplete','assetTimeout','assetHttp','ambiguous','missingIdentity','checkFailed','game','player','confirmed','timeout','failed','pluginCrash','rendererExit',
  'loginPage','loginFrame','selectionPage','hallPage','homePage','cleanupError']);
const recovery = new Set(['refreshRequested','returnedHome','reentryStarted','reentryConfirmed']);
const failures = new Set(['response','oversize','timeout','missingAsset','exception','resumeFailed']);
const limit = 10;
function flashDiagnostics(now=Date.now) {
  const tabs=new Map();
  let sequence=0;
  function attach(guest) {
    const start=now(), resources=new Map(), gameLoading=[], transferRecovery=[];
    const id=++sequence;
    const elapsed=()=>Math.max(0,now()-start);
    let monitor='unknown', closed=false;
    function touch(force=false){
      if(!force&&!tabs.has(id))return;
      tabs.delete(id);
      tabs.set(id,snapshot);
      if(tabs.size>limit)tabs.delete(tabs.keys().next().value);
    }
    function step(event){
      const events=loading.has(event)?gameLoading:recovery.has(event)?transferRecovery:null;
      if(!events||closed)return;
      events.push({event,atMs:elapsed()});
      if(events.length>16)events.shift();
      touch();
    }
    function begin(url,labels){
      const version=/^https:\/\/res\.huoying\.qq\.com\/NarutoBeta(\d{1,3}\.\d{1,3}Build\d{1,5})\//.exec(url)?.[1]||null;
      const atMs=elapsed();
      const names=labels.filter(name=>catalog.has(name));
      for(const name of names){
        const prior=resources.get(name);
        resources.set(name,{status:'pending',version,attempts:(prior?.attempts||0)+1,atMs});
      }
      touch();
      const attempts=names.map(name=>resources.get(name));
      return (result,missing=[],fallback=false,errors=new Map())=>{
        if(closed)return;
        for(const [i,name] of names.entries()){
          // An older request may finish after a retry in the same tab.
          if(resources.get(name)!==attempts[i])continue;
          const issue=errors.get(name);
          const reason=result!=='loaded'?result:failures.has(issue)?issue:missing.includes(name)?'unsupported':result;
          const status=failures.has(reason)?'failed':reason;
          if(!['failed','unsupported','loaded'].includes(status))continue;
          resources.set(name,{status,reason:status==='failed'?reason:null,version,
            attempts:attempts[i].attempts,atMs,durationMs:Math.max(0,elapsed()-atMs),
            originalContinued:fallback===true});
        }
      };
    }
    let previousCrew=null;
    function navigate(){
      touch(true);
      previousCrew=resources.get('转职后原页刷新')||previousCrew;
      if(previousCrew?.status==='pending')previousCrew={...previousCrew,status:'interrupted'};
      resources.clear();
    }
    function snapshot(settings){
      const resourceAdapters={};
      for(const name of catalog.keys()){
        const status=!settings[name]?'disabled':monitor==='ready'?'notTriggered':'unknown';
        const item=resources.get(name);
        resourceAdapters[name]=item?.status==='pending'
          ? {...item,status:closed?'interrupted':'pending'} : item||{status};
      }
      return {tab:id,closed,monitor,previousCrew,resourceAdapters,gameLoading,transferRecovery};
    }
    guest.on('did-start-navigation',(_event,_url,inPage,mainFrame)=>{
      if(mainFrame&&!inPage&&!closed)navigate();
    });
    guest.once('destroyed',()=>{closed=true;touch(true);});
    touch(true);
    return {step,begin,monitor(ok){if(!closed)monitor=ok?'ready':'failed';}};
  }
  function report(settings){
    if (!tabs.size) return {schemaVersion:2};
    const adapterSettings=Object.fromEntries([...catalog].map(([name,key])=>
      [name,key===null||Boolean(settings.get(key))]));
    return {schemaVersion:2,adapterSettings,
      flashTabs:[...tabs.values()].map(snapshot=>snapshot(adapterSettings))};
  }
  return {attach,report};
}
module.exports={flashDiagnostics};
