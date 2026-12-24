'use strict';

function invoke(action){
  const movies=[...document.querySelectorAll('object,embed')].filter(m=>typeof m.easyWarScreen==='function');
  return movies.length===1?movies[0].easyWarScreen(action):'unknown';
}

// Preparation starts at 19:30, 20:15 and 21:00 Beijing time. The clock
// only narrows eligibility. Require the same round and actual game controls.
function supportWindow(now){
  const midnight=Math.floor((now+28800000)/86400000)*86400000-28800000;
  const slot=Math.floor((now-midnight-1170*60000)/(45*60000));
  if(slot<0||slot>2)return null;
  const start=midnight+(1170+45*slot)*60000;
  return {opens:start+600000,end:start+45*60000};
}

async function cheer(g,entry,valid){
  const key='war:'+entry.round;
  const active=()=>valid()&&g.history.get(key)===entry&&entry.support&&g.fullAction==='inspire'&&
    g.clock.now()>=entry.support.opens&&g.clock.now()<entry.support.end;
  if(!active())return;
  if(!g.priority?.claim('忍战',active,'autoWar',key)){
    g.message='等待当前任务收尾，重新确认助威资格';
    return;
  }
  const owner=g.priority.owner;
  const live=()=>active()&&g.priority.live()&&g.priority.owner===owner&&owner?.ready&&owner.slot===key;
  const read=async action=>{
    const result=await g.controller.api.sendCommand('Runtime.evaluate',{contextId:entry.contextId,returnByValue:true,
      expression:'('+invoke.toString()+')('+JSON.stringify(action)+')'});
    return result?.result?.value;
  };
  // Never re-open the panel or replay a click after a lost reply.
  entry.supportStarted=true;
  let message='未确认助威控件或默认祝福，请手动检查';
  let opened=false;
  try{
    for(const [action,expected] of [['page','opening'],['open','clicked'],['drum','clicked'],['check','default'],['send','clicked']]){
      for(let i=0;i<12;i++){
        if(!live())return;
        if(action==='send'&&!g.reserveSupport(entry))return;
        if(action==='page')opened=true;
        const result=await read(action);
        if(!live())return;
        if(result===expected||(action==='page'&&result==='ready'))break;
        if(result!=='wait'||action==='send'||action==='page'||i===11)return;
        await g.priority.sleep();
      }
    }
    message='已点击默认祝福确认，本轮不再发送，请在游戏内核对';
  }catch{
    message='助威结果未确认，请手动检查';
  }finally{
    if(g.history.get(key)===entry){
      entry.message=message;
      if(valid()){
        g.message=message;
        g.controller.log?.(message);
        g.notify?.({message});
      }
    }
    if(g.priority.owner===owner&&owner?.slot===key)g.priority.finish('忍战',opened?'entered':'idle');
  }
}
module.exports={supportWindow,cheer};
