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
