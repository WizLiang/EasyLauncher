'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Accounts} = require('../app/src/main/accounts');
const {Vault} = require('../app/src/main/vault');
const center = require('../app/src/main/backup-center');

test('backups restore only missing roles without credentials or overwriting current data',async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'el-backup-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const vault=new Vault(path.join(dir,'accounts.enc'),bytes=>bytes);
  const accounts=new Accounts(vault,[{id:'one',qq:'10001',zoneId:'2',qqPwd:'secret',windowName:'first'},
    {id:'two',qq:'10002',zoneId:'3',qqPwd:'other'}]);
  center.create(accounts);
  const [{name}]=center.list(vault);
  const data=vault.readEncrypted(vault.file+'.before-'+name).data;
  assert.deepEqual(data.passwords,{});
  assert.doesNotMatch(JSON.stringify(data),/secret|other|browserPartition/);
  accounts.commit([{...accounts.items[0],windowName:'edited'}]);
  assert.throws(()=>center.restore(accounts,'../'+name));
  assert.equal(center.restore(accounts,name),1);
  assert.equal(center.restore(accounts,name),0);
  assert.equal(accounts.all()[0].windowName,'edited');
  assert.equal(accounts.all()[0].qqPwd,'secret');
  assert.equal(accounts.all()[1].qqPwd,'');
  assert.equal(accounts.all()[1].deviceRemembered,false);
  for(let i=0;i<8;i++){
    center.daily(accounts);
    center.daily(accounts);
    for(const entry of center.list(vault).filter(row=>row.name.startsWith('daily-')))
      fs.utimesSync(vault.file+'.before-'+entry.name,1,1);
  }
  assert.equal(center.list(vault).length,8);
  assert.equal(center.restore(accounts,name),0);
  assert.match(await center.checkOriginal(dir),/未找到/);
  fs.writeFileSync(path.join(dir,'app.asar.before-pr6'),'invalid');
  assert.match(await center.checkOriginal(dir),/不符/);
  const old=center.list(vault).filter(row=>row.name.startsWith('daily-'));
  old.forEach((row,i)=>fs.utimesSync(vault.file+'.before-'+row.name,1,100-i));
  const corrupt=vault.file+'.before-'+old[6].name;
  fs.writeFileSync(corrupt,'invalid');
  fs.utimesSync(corrupt,1,90);
  vault.backup('daily');
  const extra=center.list(vault)[0];
  fs.utimesSync(vault.file+'.before-'+extra.name,1,80);
  fs.utimesSync(corrupt,new Date(),new Date());
  center.daily(accounts);
  assert.equal(center.list(vault,true).length,7);
  assert.ok(center.list(vault,true).every(entry=>!corrupt.endsWith(entry.name)));
  assert.equal(fs.existsSync(corrupt),true);
  assert.equal(fs.existsSync(vault.file+'.before-'+extra.name),false);
  fs.renameSync(vault.file,vault.file+'.moved');
  assert.throws(()=>center.create(accounts),/不存在/);
});

test('panel size limits do not block legacy migration or sanitization',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'el-legacy-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const vault=new Vault(path.join(dir,'accounts.enc'),bytes=>bytes);
  vault.write([{id:'one',qq:'10001',windowName:'a'.repeat(13*1024*1024),qqPwd:'secret'}]);
  assert.throws(()=>vault.backup('manual'),/16 MiB/);
  const legacy=vault.file+'.before-account-split-12345678.bak';
  fs.copyFileSync(vault.file,legacy);
  assert.equal(vault.sanitizeMigrationBackups().sanitized,1);
  assert.equal(vault.readEncrypted(legacy).data[0].qqPwd,undefined);
  assert.equal(new Accounts(vault).items.length,1);
  const warnings=new Set();
  assert.equal(center.list(vault,false,warnings).length,0);
  assert.match([...warnings].join(''),/16 MiB/);
});
