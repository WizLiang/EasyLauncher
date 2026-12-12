'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {VideoCache}=require('../app/src/main/video-cache');
test('reading usage leaves absent video directories untouched',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'video-usage-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const cache=Object.create(VideoCache.prototype);
  cache.directory=path.join(root,'media','videos');
  cache.manifest=[];
  assert.equal(await cache.cacheBytes(),0);
  assert.deepEqual(fs.readdirSync(root),[]);
});
