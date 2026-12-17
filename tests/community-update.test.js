'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {update, identify} = require('../scripts/community/update');

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function archive(version, communityLayout = 1) {
  const bytes = Buffer.from(JSON.stringify({name:'easylauncher',main:'main.js',communityLayout,version}));
  const index = Buffer.from(JSON.stringify({files:{'package.json':{offset:'0',size:bytes.length}}}));
  const header = Buffer.alloc(16);
  header.writeUInt32LE(4);
  header.writeUInt32LE(8 + index.length,4);
  header.writeUInt32LE(index.length,12);
  return Buffer.concat([header,index,bytes]);
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'community-update-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const bundle = path.join(root,'CommunityUpdate');
  const resources = path.join(root,'resources');
  const backup = path.join(resources,'community-backups');
  for (const dir of [bundle,resources,path.join(root,'data'),path.join(resources,'swf')]) fs.mkdirSync(dir);
  const target = path.join(resources,'app.asar');
  const prior = archive('1.5.0-alpha.1'), next = archive('1.5.0-alpha.2');
  fs.writeFileSync(target,prior);
  fs.writeFileSync(path.join(bundle,'application.bin'),next);
  fs.writeFileSync(path.join(bundle,'application.sha256'),hash(next));
  const keep = ['data/sentinel','resources/app.asar.before-pr6','resources/swf/example.abc'];
  for (const key of keep) fs.writeFileSync(path.join(root,key),'preserve');
  return {root,bundle,backup,target,prior,next,verify:()=>{
    for (const key of keep) assert.equal(fs.readFileSync(path.join(root,key),'utf8'),'preserve');
    assert.ok(!fs.readdirSync(resources).some(name=>name.includes('.new-')));
  }};
}

test('code update is idempotent, reversible and keeps the runtime, original backup and user data',t=>{
  const {root,bundle,target,prior,next,verify} = fixture(t);
  assert.match(update(root,bundle),/已更新/);
  assert.deepEqual(fs.readFileSync(target),next);
  const stamp = fs.statSync(target).mtimeMs;
  assert.match(update(root,bundle),/无需重复/);
  assert.equal(fs.statSync(target).mtimeMs,stamp);
  assert.match(update(root,bundle,true),/已回退/);
  assert.deepEqual(fs.readFileSync(target),prior);
  update(root,bundle);
  assert.deepEqual(fs.readFileSync(target),next);
  verify();
});

test('unknown layouts, corrupted bundles and corrupted backups cannot replace the current app',t=>{
  const {root,bundle,target,prior,next,backup,verify} = fixture(t);
  assert.throws(()=>identify(archive('9.9.9',0)),/仅支持/);
  assert.throws(()=>identify(archive('1.4.1',null)),/仅支持/);
  fs.writeFileSync(path.join(bundle,'application.bin'),'corrupt');
  assert.throws(()=>update(root,bundle),/校验失败/);
  assert.deepEqual(fs.readFileSync(target),prior);
  fs.writeFileSync(path.join(bundle,'application.bin'),next);
  update(root,bundle);
  fs.writeFileSync(path.join(backup,hash(prior)+'.bak'),'corrupt');
  assert.throws(()=>update(root,bundle,true),/备份损坏/);
  assert.deepEqual(fs.readFileSync(target),next);
  verify();
});
