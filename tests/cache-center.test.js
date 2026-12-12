'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),os=require('os');
const {normalize}=require('../app/src/main/settings');
const {clearPartitionCaches}=require('../app/src/main/game-partitions');
test('cache inspection and scoped cleanup keep persistent and unrelated files',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cache-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const temp='game-1-2-tab-1700000000000-1',account='official-'+'a'.repeat(32);
 const dir=name=>path.join(root,'Partitions',name);
 for(const name of [temp,account,'other']){
  fs.mkdirSync(dir(name),{recursive:true});fs.writeFileSync(path.join(dir(name),'Cookies'),'abc');
 }
 const calls=[];
 const measure=name=>{calls.push(name);return 12;};
 const stats=await clearPartitionCaches(root,measure,'inspect');
 assert.equal(stats.removedBytes,3);assert.equal(stats.cacheBytes,12);
 await clearPartitionCaches(root,measure,'web');
 assert.ok(fs.existsSync(dir(temp)));
 await clearPartitionCaches(root,measure,'legacy');
 assert.deepEqual(calls,[account,account]);
 assert.ok(!fs.existsSync(dir(temp)));
 for(const name of [account,'other'])assert.equal(fs.readFileSync(path.join(dir(name),'Cookies'),'utf8'),'abc');
 assert.equal(normalize('diskCacheMiB','768'),'768');
 assert.throws(()=>normalize('diskCacheMiB','0'));
});
