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
});
