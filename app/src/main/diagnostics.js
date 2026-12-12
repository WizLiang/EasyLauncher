'use strict';
const fs=require('fs');
const path=require('path');
const {randomBytes}=require('crypto');
const allowed={
  flashChoice:['system','bundled'], flashRenderMode:['direct','gpu','auto'],
  speedMode:['global','tab'], gameFrameRate:[0,60], forceGpu:[true,false],
  softwareRender:[true,false], minimalBattle:[true,false]
};
function diagnostics(){
  const events=[];
  function record(type,code){
    if(!['plugin','renderer','load'].includes(type))return;
    events.push({type,code:Number.isSafeInteger(code)?code:null});
    if(events.length>10)events.shift();
  }
  function report({version,wine,settings,tabs,metrics}){
    const options={};
    for(const [key,values] of Object.entries(allowed)){
      const value=settings.get(key);
      if(values.includes(value))options[key]=value;
    }
    const memory=metrics.map(m=>m.memory?.workingSetSize).filter(Number.isFinite);
    return JSON.stringify({
      version:/^\d+\.\d+\.\d+$/.test(version)?version:'dev',
      platform:wine?'Wine':process.platform,arch:process.arch,electron:process.versions.electron,
      options,tabs:Number.isSafeInteger(tabs)?tabs:0,
      processWorkingSetsMiB:memory.length?Math.round(memory.reduce((a,b)=>a+b,0)/1024):null,
      recentEvents:events
    },null,2);
  }
  return {record,report};
}
async function exportReport(dialog,win,content){
  const confirm=await dialog.showMessageBox(win,{title:'预览脱敏诊断信息',type:'info',
    message:'仅保存以下信息到本机，不会自动上传。',detail:content,
    buttons:['取消','选择保存位置'],defaultId:0,cancelId:0});
  if(confirm.response!==1 || win.isDestroyed())return false;
  const result=await dialog.showSaveDialog(win,{title:'保存诊断信息',
    defaultPath:'EasyLauncher-diagnostics-'+randomBytes(3).toString('hex')+'.json',
    filters:[{name:'JSON',extensions:['json']}]});
  if(result.canceled || !result.filePath || win.isDestroyed())return false;
  if(path.extname(result.filePath).toLowerCase()!=='.json')throw Error('请选择 .json 文件名');
  try{await fs.promises.writeFile(result.filePath,content+'\n',{flag:'wx',mode:0o600});}
  catch{throw Error('无法保存，请使用新的文件名并检查目录权限');}
  return true;
}
module.exports={diagnostics,exportReport};
