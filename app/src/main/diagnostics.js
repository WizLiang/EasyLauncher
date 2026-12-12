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
    message:'请选择支持硬链接的私人目录（如 NTFS），避免共享或同步文件夹。若导出时意外退出，请检查并清理目录中的 el-diag-*.tmp 诊断文件。',detail:content,
    buttons:['取消','选择保存位置'],defaultId:0,cancelId:0});
  if(confirm.response!==1 || win.isDestroyed())return false;
  const result=await dialog.showSaveDialog(win,{title:'保存诊断信息',
    defaultPath:'EasyLauncher-diagnostics-'+randomBytes(3).toString('hex')+'.json',
    filters:[{name:'JSON',extensions:['json']}]});
  if(result.canceled || !result.filePath || win.isDestroyed())return false;
  if(path.extname(result.filePath).toLowerCase()!=='.json')throw Error('请选择 .json 文件名');
  const tmp=path.join(path.dirname(result.filePath),'el-diag-'+randomBytes(8).toString('hex')+'.tmp');
  let handle,failure;
  try{
    handle=await fs.promises.open(tmp,'wx',0o600);
    try{await handle.writeFile(content+'\n');await handle.sync();}
    finally{await handle.close();}
    await fs.promises.link(tmp,result.filePath);
  }catch(error){
    if(error.code==='EEXIST')failure='文件已存在，请使用新的文件名';
    else if(error.code==='ENAMETOOLONG')failure='路径过长，请选择较短的本地目录';
    else failure='无法保存，请选择可写且支持硬链接的本地目录（如 NTFS）';
  }
    if(handle){
      try{await fs.promises.unlink(tmp);}
      catch(error){
        if(error.code!=='ENOENT')throw Error((failure?'本次未保存。'+failure:'诊断 JSON 已保存，无需再次导出')+'。请删除所选目录中残留的诊断临时文件 '+path.basename(tmp));
      }
    }
  if(failure)throw Error(failure);
  return true;
}
async function notifyExport(dialog,win,content){
  let saved=false,message;
  try{
    saved=await exportReport(dialog,win,content);
    if(!saved)return false;
    message='诊断信息已保存到所选位置';
  }catch(error){
    message=error.message;
  }
  // The initiating renderer may have exited or reloaded while writing.
  await dialog.showMessageBox({title:'EasyLauncher 诊断导出',type:saved?'info':'warning',message});
  return saved;
}
module.exports={diagnostics,exportReport,notifyExport};
