'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {update, identify} = require('../scripts/community/update');
const {legacyVersion} = require('../app/src/main/runtime-versions');

// Independently measured from the x64 base ZIP and the two applied release
// patches. Do not derive these test vectors from the updater's own allowlist.
const releases = {
  '1.4.1':'8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a',
  '1.4.6':'5c54edfb7f2d7822ebfd5545f63c98f6a480b0c7a4c066b457a01802249d5852',
  '1.4.7':'a9d8739d8653cdef43da9a6de8cfcfdd16b160781ad69e5858450a133d0c62fb'
};

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function archive(version, communityLayout = 1, flash = Buffer.alloc(0)) {
  const bytes = Buffer.from(JSON.stringify({name:'easylauncher',main:'main.js',communityLayout,version}));
  const files = {'package.json':{offset:'0',size:bytes.length}};
  if (flash.length) {
    const entry = {offset:String(bytes.length),size:flash.length};
    files.src = {files:{flash:{files:{'visibility.abc':entry}}}};
  }
  const index = Buffer.from(JSON.stringify({files}));
  const header = Buffer.alloc(16);
  header.writeUInt32LE(4);
  header.writeUInt32LE(8 + index.length,4);
  header.writeUInt32LE(index.length,12);
  return Buffer.concat([header,index,bytes,flash]);
}
function fixture(t, originalBackup = true) {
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
  fs.writeFileSync(path.join(bundle,'CommunityStar.ico'),'new window tile');
  fs.writeFileSync(path.join(bundle,'CommunityStar-Tray.png'),'new tray');
  const keep = ['data/sentinel','resources/swf/example.abc'];
  if (originalBackup) keep.push('resources/app.asar.before-pr6');
  for (const key of keep) fs.writeFileSync(path.join(root,key),'preserve');
  return {root,bundle,backup,target,prior,next,verify:()=>{
    for (const key of keep) assert.equal(fs.readFileSync(path.join(root,key),'utf8'),'preserve');
    assert.equal(fs.existsSync(target + '.before-pr6'),originalBackup);
    assert.ok(!fs.existsSync(path.join(resources,'.community-updating')));
    assert.ok(!fs.readdirSync(resources).some(name=>name.includes('.new-')));
  }};
}

test('window and tray icons update together and leave the previous artwork intact',t=>{
  const {root,bundle,verify}=fixture(t);
  const icon=(...args)=>path.join(root,'resources',...args);
  const {windowIconPath,trayIconPath}=require('../app/src/main/system-icons');
  fs.mkdirSync(icon('icons'));
  const old=icon('icons','EasyLauncher-app.ico');
  fs.writeFileSync(old,'original');
  update(root,bundle);
  for(const dark of [false,true]){
    const tile=windowIconPath(icon,dark,'win32');
    assert.equal(fs.readFileSync(tile,'utf8'),'new window tile');
    assert.equal(trayIconPath(icon,dark,true),tile);
    assert.equal(fs.readFileSync(trayIconPath(icon,dark,false),'utf8'),'new tray');
  }
  const priorTime=fs.statSync(icon('app.asar')).mtimeMs;
  fs.unlinkSync(icon('icons','CommunityStar-Tray.png'));
  assert.match(update(root,bundle),/补齐社区图标/);
  assert.equal(fs.statSync(icon('app.asar')).mtimeMs,priorTime);
  assert.equal(fs.readFileSync(trayIconPath(icon,false,false),'utf8'),'new tray');
  update(root,bundle,true);
  assert.equal(fs.readFileSync(old,'utf8'),'original');
  verify();
});
test('icon name collision cannot overwrite custom art or replace the running version',t=>{
  const {root,bundle,prior,target,verify}=fixture(t);
  const dir=path.join(root,'resources','icons');
  fs.mkdirSync(dir);
  const tile=path.join(dir,'CommunityStar-Tray.png');
  fs.writeFileSync(tile,'private art');
  assert.throws(()=>update(root,bundle),/同名图标/);
  assert.equal(fs.existsSync(path.join(dir,'CommunityStar.ico')),false);
  assert.equal(fs.readFileSync(tile,'utf8'),'private art');
  assert.deepEqual(fs.readFileSync(target),prior);
  verify();
});

// Exercise the packaged CLI with tiny test-only pins and assets. No original
// distribution, game files or executable code from an old ASAR are needed.
function legacyFixture(t, version) {
  const state = fixture(t, version === '1.4.7');
  const {bundle,target} = state;
  const lib = path.join(bundle,'lib');
  const entry = path.join(bundle,'update.js');
  fs.mkdirSync(lib);
  fs.copyFileSync(require.resolve('../scripts/community/update'),entry);
  for (const name of ['runtime-source','runtime-install','runtime-files']) {
    fs.copyFileSync(require.resolve('../app/src/main/' + name),path.join(lib,name + '.js'));
  }
  const asset = Buffer.from('embedded test resource');
  const prior = archive(version,null,asset);
  fs.writeFileSync(target,prior);
  const pins = fs.readFileSync(require.resolve('../app/src/main/runtime-versions'),'utf8');
  fs.writeFileSync(path.join(lib,'runtime-versions.js'),pins.replace(releases[version],hash(prior)));
  const record = (bytes,role) => ({role,size:bytes.length,sha256:hash(bytes)});
  const plugin = Buffer.from('test plugin');
  const manifest = {
    'swf/visibility.abc':record(asset,'core'),
    'flash/test.dll':record(plugin,'flash34')
  };
  fs.writeFileSync(path.join(lib,'runtime-manifest.json'),JSON.stringify(manifest));
  const resources = path.dirname(target);
  const dll = path.join(resources,'flash/test.dll');
  fs.mkdirSync(path.dirname(dll));
  fs.writeFileSync(dll,plugin);
  function run(args = [], expected = 0) {
    const result = spawnSync(process.execPath,[entry,...args],{encoding:'utf8'});
    assert.equal(result.status,expected,result.stderr);
    state.verify();
    return result.stdout + result.stderr;
  }
  return {...state, prior, asset, dll, run, swf:path.join(resources,'swf/visibility.abc'),
    readSource:require(path.join(lib,'runtime-source')).readSource};
}

for (const [version,digest] of Object.entries(releases)) {
  test('direct migration from ' + version + ' shares import pins and restores that exact version',async t=>{
    assert.equal(legacyVersion(digest),version);
    assert.throws(()=>identify(archive(version)),/仅支持/);
    const {root,swf,asset,target,prior,next,run,readSource} = legacyFixture(t,version);
    for (const source of [root,target]) {
      assert.deepEqual((await readSource(source)).get('swf/visibility.abc'),asset);
    }
    assert.match(run(),/已更新/);
    assert.deepEqual(fs.readFileSync(target),next);
    assert.deepEqual(fs.readFileSync(swf),asset);
    const stamp = fs.statSync(swf).mtimeMs;
    assert.match(run(),/无需重复/);
    assert.ok(run(['--rollback']).includes('已回退到 v' + version));
    assert.deepEqual(fs.readFileSync(target),prior);
    assert.match(run(),/已更新/);
    assert.equal(fs.statSync(swf).mtimeMs,stamp);
  });
}

test('a pinned legacy archive can only be restored through rollback',t=>{
  const {bundle,target,prior,next,run} = legacyFixture(t,'1.4.1');
  fs.writeFileSync(target,next);
  fs.writeFileSync(path.join(bundle,'application.bin'),prior);
  fs.writeFileSync(path.join(bundle,'application.sha256'),hash(prior));
  assert.match(run([],1),/回退功能/);
  assert.deepEqual(fs.readFileSync(target),next);
});

test('a missing plugin rolls back extraction and a modified old application cannot supply assets',async t=>{
  const {root,run,dll,swf,target,prior,readSource} = legacyFixture(t,'1.4.6');
  fs.writeFileSync(swf,'prior');
  fs.unlinkSync(dll);
  assert.match(run([],1),/flash\/test\.dll/);
  assert.deepEqual(fs.readFileSync(target),prior);
  assert.equal(fs.readFileSync(swf,'utf8'),'prior');
  fs.appendFileSync(target,'changed');
  await assert.rejects(readSource(root),/仅支持原版/);
  assert.match(run([],1),/仅支持原版/);
  assert.equal(fs.readFileSync(swf,'utf8'),'prior');
});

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

test('update and rollback use one lock before reading or writing installed files',t => {
  const {root,bundle,backup,target,prior,verify} = fixture(t);
  const lock = path.join(root,'resources/.community-updating');
  fs.mkdirSync(lock);
  for (const rollback of [true,false]) {
    assert.throws(()=>update(root,bundle,rollback),/已有更新/);
    assert.deepEqual(fs.readFileSync(target),prior);
    assert.ok(!fs.existsSync(backup));
  }
  fs.rmdirSync(lock);
  update(root,bundle);
  update(root,bundle,true);
  verify();
});

test('older updates cannot silently downgrade an installation and failed swaps can be retried', t => {
  const {root,bundle,target,prior,next,verify} = fixture(t);
  const rename = fs.renameSync;
  const interruption = t.mock.method(fs,'renameSync',(from,to)=>{
    if (to === target) throw Error('interrupted');
    return rename(from,to);
  });
  assert.throws(()=>update(root,bundle),/interrupted/);
  assert.deepEqual(fs.readFileSync(target),prior);
  assert.ok(!fs.existsSync(path.join(root,'resources/icons/CommunityStar.ico')));
  assert.ok(!fs.existsSync(path.join(root,'resources/icons/CommunityStar-Tray.png')));
  verify();
  interruption.mock.restore();
  update(root,bundle);
  assert.deepEqual(fs.readFileSync(target),next);
  for (const [installed,older] of [['1.5.0-alpha.10','1.5.0-alpha.2'],['1.5.0','1.5.0-rc.3'],
    ['1.5.0-beta.1','1.5.0-alpha.5'],['1.10.0','1.9.9']]) {
    const active = archive(installed), stale = archive(older);
    fs.writeFileSync(target,active);
    fs.writeFileSync(path.join(bundle,'application.bin'),stale);
    fs.writeFileSync(path.join(bundle,'application.sha256'),hash(stale));
    assert.throws(()=>update(root,bundle),/早于已安装/);
    assert.deepEqual(fs.readFileSync(target),active);
  }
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
