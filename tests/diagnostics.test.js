'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {diagnostics,exportReport}=require('../app/src/main/diagnostics');
test('diagnostics whitelist fields and cap numeric incidents',()=>{
 const d=diagnostics();
 for(let i=0;i<15;i++)d.record('load',i);
 d.record('secret',1);d.record('renderer','secret');
 const data=d.report({version:'1.4.4',wine:true,tabs:3,metrics:[{name:'secret',memory:{workingSetSize:2048}}],
   settings:{get:k=>k==='speedMode'?'tab':'secret'},password:'secret'});
 assert.doesNotMatch(data,/secret/);
 const result=JSON.parse(data);
 assert.equal(result.recentEvents.length,10);
 assert.equal(result.options.speedMode,'tab');
 assert.equal(result.processWorkingSetsMiB,2);
});
test('preview before local save, cancellation and no overwrite',async t=>{
 const fs=require('node:fs'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'el-report-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const filePath=path.join(dir,'report.json'),win={isDestroyed:()=>false};
 let response=0;
 const dialog={showMessageBox:(_,args)=>{assert.equal(args.detail,'{}');assert.match(args.message,/先检查所选 JSON.*再清理/);return {response};},showSaveDialog:()=>({filePath})};
 assert.equal(await exportReport(dialog,win,'{}'),false);
 assert.equal(fs.existsSync(filePath),false);
 response=1;
 assert.equal(await exportReport(dialog,win,'{}'),true);
 await assert.rejects(exportReport(dialog,win,'{}'),/新的文件名/);
 assert.deepEqual(fs.readdirSync(dir),['report.json']);
 const unlink=fs.promises.unlink;
 try{
   fs.promises.unlink=async()=>{throw Error('busy');};
   await assert.rejects(exportReport(dialog,win,'{}'),/未保存.*文件已存在.*el-diag-[a-f0-9]+\.tmp/);
   const other=path.join(dir,'second.json');
   let notice;
   const pending=await require('../app/src/main/diagnostics').notifyExport({
     showMessageBox:(parent,options)=>{if(options)return {response:1};notice=parent;},
     showSaveDialog:()=>({filePath:other})
   },win,'{}');
   assert.equal(pending.saved,true);
   assert.equal(pending.cleanupPending,true);
   assert.match(pending.message,/JSON 已保存.*el-diag-/);
   assert.equal(notice.type,'warning');
   assert.equal(notice.message,pending.message);
   assert.equal(fs.readFileSync(other,'utf8'),'{}\n');
 }finally{fs.promises.unlink=unlink;}
 assert.equal(fs.readFileSync(filePath,'utf8'),'{}\n');
});

test('closing the original window during export still reports publication',async t=>{
 const {notifyExport}=require('../app/src/main/diagnostics');
 const fs=require('node:fs'),path=require('node:path');
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'el-report-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const filePath=path.join(dir,'report.json');
 const win={isDestroyed:()=>fs.existsSync(filePath)};
 let notice;
 const dialog={showMessageBox:(parent,options)=>{if(options)return {response:1};notice=parent;},showSaveDialog:()=>({filePath})};
 assert.equal((await notifyExport(dialog,win,'{}')).saved,true);
 assert.match(notice.message,/已保存/);
 const alive={isDestroyed:()=>false};
 assert.equal((await notifyExport(dialog,alive,'{}')).saved,false);
 assert.match(notice.message,/文件已存在/);
 const another=path.join(dir,'next.json');
 assert.equal((await notifyExport({...dialog,showSaveDialog:()=>({filePath:another})},alive,'{}')).saved,true);
 assert.match(notice.message,/已保存/);
});

test('login diagnostics export only flags and fixed event names',()=>{
 const d=diagnostics();
 for(const type of ['loginPrepare','loginRejected','loginCheck','loginTimeout','loginCleanup'])
   d.record(type,123456789,'PRIVATE');
 const data=d.report({version:'1.5.3-alpha.1',tabs:1,metrics:[],settings:{get:()=>null},
   login:{legacyMigration:true,awaitingConfirmation:true,heldLogin:'PRIVATE',qq:123456789}});
 assert.doesNotMatch(data,/PRIVATE|123456789/);
 const result=JSON.parse(data);
 assert.equal(result.version,'1.5.3-alpha.1');
 assert.deepEqual(result.login,{legacyMigration:true,awaitingConfirmation:true,heldLogin:false});
 assert.equal(result.recentEvents.length,5);
 const {text}=require('../app/src/main/error-report').prepareReport(data);
 assert.match(text,/角色确认超时/);
 assert.match(text,/本次迁移旧登录 是/);
 assert.doesNotMatch(text,/未知事件/);
});

test('login presence and directory absence are independent booleans and categories, never credential data',()=>{
  const d=diagnostics();
  const input={version:'1.5.3-alpha.7',settings:{get:()=>undefined},tabs:0,metrics:[],
    login:{upgrade:'noBrowser',originalLoginStored:true,qqLogins:{test:'PRIVATE'},legacyPending:false}};
  const data=d.report(input);
  const result=JSON.parse(data).login;
  assert.equal(result.upgrade,'noBrowser');
  assert.equal(result.originalLoginStored,true);
  assert.equal(result.legacyPending,false);
  const {text}=require('../app/src/main/error-report').prepareReport(data);
  assert.match(text,/原加密库保留旧登录记录/);
  assert.doesNotMatch(text+data,/PRIVATE|qqLogins/);
  input.login.originalLoginStored='PRIVATE';
  assert.equal(JSON.parse(d.report(input)).login.originalLoginStored,false);
});

test('login history retains only eight recent fixed steps, independent of failure events',async()=>{
  const d=diagnostics();
  const input={version:'1.5.3-alpha.5',settings:{get:()=>undefined},tabs:1,metrics:[],
    login:{upgrade:'retained',legacyPending:true,legacyConfirmed:false,legacyMigration:true,steps:['PRIVATE']}};
  const trace=['offered','legacy','waiting','game','player','zoneMismatch','retry','sourceBusy','shared','confirmed'];
  for(const key of trace) {
    d.loginStep(key);
    d.loginStep(key);
    d.loginStep('PRIVATE');
    d.loginStep('__proto__');
    d.loginStep(123456789);
  }
  const data=d.report(input);
  const snapshot=JSON.parse(data);
  assert.deepEqual(snapshot.login.steps,trace.slice(-8));
  assert.equal(snapshot.login.legacyPending,true);
  assert.equal(snapshot.login.legacyConfirmed,false);
  assert.equal(snapshot.login.upgrade,'retained');
  assert.deepEqual(snapshot.recentEvents,[]);
  const report=require('../app/src/main/error-report').prepareReport(data);
  assert.match(report.text,/同 QQ 换区/);
  assert.match(report.text,/角色确认成功/);
  assert.match(report.text,/区服不符/);
  assert.doesNotMatch(report.text+report.url+data,/PRIVATE|123456789|__proto__/);
  const bad=d.report({...input,login:{upgrade:'PRIVATE',legacyPending:'PRIVATE'}});
  assert.equal(JSON.parse(bad).login.upgrade,undefined);
  assert.doesNotMatch(bad,/PRIVATE/);
  for (let i=0;i<10;i++)d.record('load',-7);
  const long=d.report(input);
  const dialog={showMessageBox:async(_win,args)=>{
    assert.deepEqual(JSON.parse(args.detail),JSON.parse(long));
    assert.ok(args.detail.split('\n').length<20);
    assert.ok(args.detail.split(/\s+/).every(word => word.length<=32));
    assert.equal(args.defaultId,0);
    return {response:0};
  }};
  assert.equal(await exportReport(dialog,{},long),false);
});

test('Windows missing profile reports survive native restarts without paths or identifiers',()=>{
 const d=diagnostics();
 const input={settings:{get:()=>undefined},tabs:0,metrics:[],
   login:{upgrade:'native',partitionLayout:'absent',originalLoginStored:true,localChecks:['localNoBrowser','PRIVATE']}};
 const data=d.report(input);
 const report=require('../app/src/main/error-report').prepareReport(data);
 assert.match(report.text,/启动时没有 Partitions 目录/);
 assert.match(report.text,/未找到旧版区服目录/);
 input.login.partitionLayout='PRIVATE';
 assert.doesNotMatch(data+d.report(input),/PRIVATE/);
});

test('upgrade reasons in exported reports are deduplicated allowlisted categories only',()=>{
 const d=diagnostics();
 const input={version:'1.5.3-alpha.9',settings:{get:()=>undefined},tabs:0,metrics:[],
   login:{upgrade:'native',localChecks:['localSession','PRIVATE','localAmbiguous','localSession',{},'__proto__','123456789']}};
 d.loginStep('localReady');d.loginStep('localReturned');d.loginStep('loginHeld');
 d.loginStep('PRIVATE');d.loginStep('loginForgotten');d.loginStep('cardRemoved');
 const data=d.report(input), snapshot=JSON.parse(data);
 assert.deepEqual(snapshot.login.localChecks,['localSession','localAmbiguous']);
 assert.deepEqual(snapshot.login.steps,['localReady','localReturned','loginHeld','loginForgotten','cardRemoved']);
 const report=require('../app/src/main/error-report').prepareReport(data);
 assert.match(report.text,/本机续登检查/);
 assert.match(report.text,/已识别原版会话格式/);
 assert.match(report.text,/旧版直达返回官方入口，等待验证/);
 assert.match(report.text,/已保留本机登录，暂停直达/);
 assert.match(report.text,/已主动忘记登录/);
 assert.match(report.text,/已主动删除角色卡/);
 assert.doesNotMatch(report.text+data,/PRIVATE|__proto__|123456789/);
});
test('crash report retains only enumerated task phases',()=>{
 const d=diagnostics();
 d.record('plugin',null,'beast');
 d.record('trust',null,'wait');
 d.record('plugin',null,'not-a-task');
 const data=d.report({version:'1.5.5',wine:true,tabs:1,metrics:[],settings:{get:()=>false}});
 assert.deepEqual(JSON.parse(data).recentEvents.map(e=>e.phase),['beast','wait',undefined]);
 assert.doesNotMatch(data,/not-a-task/);
});

test('a missing player gives the support report a loading timeout title',()=>{
 const d=diagnostics();
 d.record('loadTimeout');
 const data=d.report({version:'1.6.0',tabs:1,metrics:[],settings:{get:()=>null}});
 const {text}=require('../app/src/main/error-report').prepareReport(data);
 assert.match(text.split('\n')[0],/角色加载超时/);
 assert.doesNotMatch(text,/角色确认超时/);
});
