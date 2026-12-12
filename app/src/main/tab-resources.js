'use strict';

module.exports = function resourceRows(guests,metrics) {
  const processes=new Map(metrics.filter(m=>m.pid>0).map(m=>[m.pid,m]));
  const rows=new Map();
  function usage(metric){
    const cpu=metric?.cpu?.percentCPUUsage, kb=metric?.memory?.workingSetSize;
    return {cpu:Number.isFinite(cpu)?cpu:null,kb:Number.isFinite(kb)?kb:null};
  }
  for(const guest of guests){
    try {
      if(guest.isDestroyed())continue;
      const pid=guest.getOSProcessId();
      const key=pid>0?pid:'guest'+guest.id;
      if(!rows.has(key))rows.set(key,{ids:[],...usage(processes.get(pid))});
      rows.get(key).ids.push(guest.id);
    } catch { continue; }
  }
  const plugins=[...processes.values()].filter(m=>/^(ppapi plugin|pepper plugin)$/i.test(m.type)).map(usage);
  const sum=key=>plugins.every(p=>p[key]!==null)?plugins.reduce((n,p)=>n+p[key],0):null;
  if(plugins.length)rows.set('plugins',{ids:[],cpu:sum('cpu'),kb:sum('kb')});
  return [...rows.values()];
};

module.exports.sampler = function(read,now=()=>require('perf_hooks').performance.now()){
  let last=-Infinity,metrics=[];
  return guests=>{
    const time=now();
    if(time-last>=2000){
      last=time;
      metrics=[];
      metrics=read();
    }
    return module.exports(guests,metrics);
  };
};
