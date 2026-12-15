'use strict';
const fs=require('fs'),path=require('path');
const os=require('os');
function memorySample(metrics) {
  const {effects,movies}=require('./resource-budget');
  const {heapUsed,external}=process.memoryUsage();
  // Electron 11 GetAppMetrics shifts private_bytes right by 10 on Windows.
  const processes=metrics.map(({type,memory})=>({
    type, workingSetMiB:memory.workingSetSize/1024,
    privateMiB:typeof memory.privateBytes==='number'?memory.privateBytes/1024:null
  }));
  return {processes,heapMiB:heapUsed/1048576,externalMiB:external/1048576,
    effects:effects.stats(),movies:movies.stats()};
}
module.exports=function performanceLog(app,directory,counts,memoryOnly=false,onFailure=()=>{}) {
  const file=path.join(directory,memoryOnly?'memory.jsonl':'performance.jsonl');let pending=false,stopped=false;
  const deadline=Date.now()+3600000;
  function stop(){stopped=true;clearInterval(timer);}
  async function sample(){
    if(memoryOnly&&Date.now()>=deadline)return stop();
    if(pending||stopped)return;pending=true;
    try{
      const metrics=app.getAppMetrics();
      const details=memoryOnly?memorySample(metrics):{processes:metrics.map(item=>{let priority=null;try{priority=os.getPriority(item.pid);}catch(_){}return {pid:item.pid,type:item.type,priority,cpu:item.cpu.percentCPUUsage,
        workingSetMiB:item.memory.workingSetSize/1024,privateMiB:typeof item.memory.privateBytes==='number'?item.memory.privateBytes/1024:null};})};
      const record={time:new Date().toISOString(),...counts(),...details};
      const stat=await fs.promises.stat(file).catch(()=>null);
      if(stat&&stat.size>2*1024*1024){await fs.promises.copyFile(file,file+'.previous');await fs.promises.truncate(file);}
      await fs.promises.appendFile(file,JSON.stringify(record)+'\n');
    }catch(_){
      if(memoryOnly&&!stopped){
        stop();
        try{await onFailure();}catch(_){/* Diagnostics must never interrupt gameplay. */}
      }
    }finally{pending=false;}
  }
  const timer=setInterval(sample,15000);timer.unref();sample();
  if(!memoryOnly&&app.getGPUInfo)app.getGPUInfo('complete').then(info=>{
    if(!stopped)return fs.promises.writeFile(path.join(directory,'graphics.json'),JSON.stringify({features:app.getGPUFeatureStatus(),devices:info.gpuDevice,aux:info.auxAttributes},null,2));
  }).catch(()=>{});
  return stop;
};
