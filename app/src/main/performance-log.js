'use strict';
const fs=require('fs'),path=require('path');
const os=require('os');
module.exports=function performanceLog(app,directory,counts) {
  const file=path.join(directory,'performance.jsonl');let pending=false,stopped=false;
  async function sample(){
    if(pending||stopped)return;pending=true;
    try{
      const processes=app.getAppMetrics().map(item=>{let priority=null;try{priority=os.getPriority(item.pid);}catch(_){}return {pid:item.pid,type:item.type,priority,cpu:item.cpu.percentCPUUsage,
        workingSetMiB:item.memory.workingSetSize/1024,privateMiB:typeof item.memory.privateBytes==='number'?item.memory.privateBytes/1024:null};});
      const record={time:new Date().toISOString(),...counts(),processes};
      const stat=await fs.promises.stat(file).catch(()=>null);
      if(stat&&stat.size>2*1024*1024){await fs.promises.copyFile(file,file+'.previous');await fs.promises.truncate(file);}
      await fs.promises.appendFile(file,JSON.stringify(record)+'\n');
    }catch(_){/* Diagnostics must never interrupt gameplay. */}finally{pending=false;}
  }
  const timer=setInterval(sample,15000);timer.unref();sample();
  if(app.getGPUInfo)app.getGPUInfo('complete').then(info=>{
    if(!stopped)return fs.promises.writeFile(path.join(directory,'graphics.json'),JSON.stringify({features:app.getGPUFeatureStatus(),devices:info.gpuDevice,aux:info.auxAttributes},null,2));
  }).catch(()=>{});
  return ()=>{stopped=true;clearInterval(timer);};
};
