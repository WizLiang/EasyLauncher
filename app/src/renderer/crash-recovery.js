'use strict';
window.createCrashRecovery=function({clock=window,reload,render,valid,canAuto=()=>true,online=()=>true,warnOffline=()=>{}}){
  let timer=null,attempts=[],until=0,state=null,disposed=false;
  function show(next){
    state=next;
    render();
  }
  function cancel(){
    clock.clearTimeout(timer);timer=null;
    show(null);
  }
  function refresh(manual=true){
    if(disposed || !valid())return;
    if(!online()){
      const text='当前网络已断开，未刷新。请在联网后重试。';
      if(state){
        clock.clearTimeout(timer);timer=null;
        show({text});
      }else warnOffline(text);
      return;
    }
    if(manual)until=clock.Date.now()+4000;
    else attempts.push(clock.Date.now());
    cancel();
    try{reload(manual);}
    catch{show({text:'页面无法重载，请关闭此标签后重新打开。'});}
  }
  function crash(kind){
    if(disposed || !valid())return;
    if(kind==='trust-plugin'){
      cancel();
      show({text:'托管期间 Flash 已退出，未自动刷新。请手动重新加载。'});
      return;
    }
    if(kind==='renderer'){
      cancel();
      show({text:'游戏页面进程已退出，请尝试重新加载。'});
      return;
    }
    if(timer!==null || state)return;
    const now=clock.Date.now();
    attempts=attempts.filter(t=>now-t<60000);
    if(now<until || attempts.length>=2){
      show({text:'Flash 已退出，自动恢复已暂停。'});
      return;
    }
    timer=clock.setTimeout(()=>{
      timer=null;
      if(disposed || !valid())return;
      let alive=false;
      try{alive=canAuto();}catch{ /* detached renderer */ }
      if(!alive){show({text:'页面状态异常，请手动重新加载。'});return;}
      refresh(false);
    },3000);
    show({text:'Flash 已退出，3 秒后尝试重载。',scheduled:true});
  }
  return {crash,cancel,refresh,notice(text){if(!disposed&&valid())show({text});},get state(){return state;},dispose(){disposed=true;cancel();}};
};
