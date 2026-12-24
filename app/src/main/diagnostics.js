'use strict';
const fs=require('fs');
const path=require('path');
const {randomBytes}=require('crypto');
const catalog=require('../shared/daily-tasks');
const allowed={
  flashChoice:['system','bundled'], flashRenderMode:['direct','gpu','auto'],
  speedMode:['global','tab'], gameFrameRate:[0,60], forceGpu:[true,false],
  softwareRender:[true,false], minimalBattle:[true,false]
};
function diagnostics(){
  const events=[];
  const flash=require('./flash-diagnostics').flashDiagnostics();
  const history=require('./login-diagnostics').loginHistory();
  function record(type,code,task){
    if(!['plugin','renderer','load','daily','trust','ui','loginPrepare','loginRejected','loadTimeout','loginTimeout','loginCheck','loginCleanup'].includes(type))return;
    const event={type,code:['renderer','load'].includes(type)&&Number.isSafeInteger(code)?code:null};
    if(type==='daily'&&catalog.get(task))event.task=task;
    if(type==='plugin'&&['beast','escort','trust','daily','idle','timed'].includes(task))event.phase=task;
    if(type==='trust'&&['start','wait'].includes(task))event.phase=task;
    events.push(event);
    if(events.length>10)events.shift();
  }
  function report({version,wine,settings,tabs,metrics,login}){
    const options={};
    for(const [key,values] of Object.entries(allowed)){
      const value=settings.get(key);
      if(values.includes(value))options[key]=value;
    }
    const memory=metrics.map(m=>m.memory?.workingSetSize).filter(Number.isFinite);
    return JSON.stringify({
      version:typeof version==='string'&&/^\d{1,8}\.\d{1,8}\.\d{1,8}(?:-(?:alpha|beta|rc)\.\d{1,8})?$/.test(version)?version:'dev',
      platform:wine?'Wine':process.platform,arch:process.arch,electron:process.versions.electron,
      options,tabs:Number.isSafeInteger(tabs)?tabs:0,
      processWorkingSetsMiB:memory.length?Math.round(memory.reduce((a,b)=>a+b,0)/1024):null,
      login:history.summary(login),
      ...flash.report(settings), recentEvents:events
    },null,2);
  }
  return {record,report,flashStatus:flash.report,attachFlash:flash.attach,loginStep:history.step};
}
// Keep the native dialog readable. Per-tab details stay in the local file.
function preview(content) {
  if (content.split('\n').length < 25) return content;
  const {flashTabs,adapterSettings,...base}=JSON.parse(content);
  const fields=Object.entries(base);
  if (flashTabs) {
    const failures=flashTabs.reduce((count,tab)=>count+Object.values(tab.resourceAdapters)
      .filter(item=>['failed','unsupported'].includes(item.status)).length,0);
    fields.push(['Flash 明细摘要（文件含完整状态及相对耗时）',{
      功能数:Object.keys(adapterSettings).length,近期标签:flashTabs.length,未适配或失败:failures
    }]);
  }
  // The native Windows dialog wraps at spaces. A minified nested object
  // otherwise loses its right half on Wine. Only fold JSON indentation.
  const compact = value => JSON.stringify(value,null,1).replace(/\n */g,' ');
  return '{\n' + fields.map(([key,value]) => '  ' + JSON.stringify(key) + ': ' + compact(value)).join(',\n') + '\n}';
}
async function exportReport(dialog,win,content){
  const confirm=await dialog.showMessageBox(win,{title:'预览脱敏诊断摘要',type:'info',
    message:'请选择本机私人目录（如 NTFS），避免共享或同步。若意外退出，先检查所选 JSON 是否已保存，再清理本次残留的 el-diag-*.tmp 文件。',detail:preview(content),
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
        if(error.code!=='ENOENT'){
          const detail='。请删除所选目录中残留的诊断临时文件 '+path.basename(tmp);
          if(failure)throw Error('本次未保存。'+failure+detail);
          return {saved:true,cleanupPending:true,message:'诊断 JSON 已保存，无需再次导出'+detail};
        }
      }
    }
  if(failure)throw Error(failure);
  return true;
}
async function notifyExport(dialog,win,content){
  let result;
  try{
    const outcome=await exportReport(dialog,win,content);
    if(!outcome)return {saved:false,cleanupPending:false,message:''};
    result=outcome===true?{saved:true,cleanupPending:false,message:'诊断信息已保存到所选位置'}:outcome;
  }catch(error){
    result={saved:false,cleanupPending:false,message:error.message};
  }
  // The initiating renderer may have exited or reloaded while writing.
  try{
    await dialog.showMessageBox({title:'EasyLauncher 诊断导出',
      type:result.saved&&!result.cleanupPending?'info':'warning',message:result.message});
  }catch{ /* The renderer can still display the publication result. */ }
  return result;
}
module.exports={diagnostics,exportReport,notifyExport};
