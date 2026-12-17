'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assets = require('../app/src/main/flash-assets');
const {manifest, requiredFiles} = require('../app/src/main/runtime-files');
const {writeIcons} = require('../scripts/community/icons');

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'community-assets-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  return root;
}

test('MPL notice identifies the covered files and both package manifests point to its scope', () => {
  const root = path.resolve(__dirname, '..');
  const scope = fs.readFileSync(path.join(root, 'app/LICENSE-SCOPE.md'), 'utf8');
  assert.match(scope, /This Source Code Form is subject to the terms of the Mozilla Public/);
  const list = /^```text\n([\s\S]+?)\n```$/m.exec(scope.replace(/\r\n/g, '\n'));
  assert.ok(list, 'Expected a text block with the paths covered by MPL 2.0');
  const files = list[1].split('\n');
  assert.deepEqual(files, [...new Set(files)].sort());
  assert.ok(files.includes('scripts/activity/EasyBoss.hx'));
  assert.ok(files.includes('app/src/main/boss-entry.js'));
  assert.ok(!files.includes('app/main.js'));
  for (const file of files) {
    assert.match(file, /^(?:app\/src|scripts|tests|\.github\/scripts)\/[\w./-]+$/);
    assert.ok(!file.split('/').includes('..') && fs.lstatSync(path.join(root, file)).isFile(), file);
  }
  for (const dir of [root, path.join(root, 'app')]) {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
    assert.equal(lock.packages[''].license, pkg.license);
    assert.equal(pkg.license, 'SEE LICENSE IN ' + (dir === root ? 'app/' : '') + 'LICENSE-SCOPE.md');
  }
});

test('inventory contains relative, sized, allowlisted files with separate core and optional groups', () => {
  const suffixes = {};
  for (const [key, record] of Object.entries(manifest)) {
    assert.match(key, /^(swf|flash|native|videos)\/[\w-][\w.-]+$/);
    assert.ok(record.size > 0 && record.size < 32*1024*1024);
    assert.match(record.sha256, /^[0-9a-f]{64}$/);
    if (key.startsWith('swf/')) {
      const ext = path.extname(key);
      suffixes[ext] = (suffixes[ext] || 0) + 1;
    }
  }
  assert.deepEqual(suffixes, {'.swf':24, '.abc':22, '.json':14});
  for (const [choice, version] of [['bundled','32_0_0_344'],['default','34_0_0_376']]) {
    assert.deepEqual(requiredFiles(choice).sort(), [
      'flash/pepflashplayer64_' + version + '.dll', 'native/easy-dpapi.exe', 'swf/visibility.abc'
    ]);
  }
});

test('verified assets use external first, legacy only when absent, lazy cache and one warning', t => {
  const root = temp(t), legacy = path.join(root,'legacy'), logs = [];
  const directory = path.join(root,'swf');
  fs.mkdirSync(directory);
  fs.mkdirSync(legacy);
  const record = s => ({size:s.length, sha256:crypto.createHash('sha256').update(s).digest('hex')});
  const records = {'swf/a.json':record('[1]'), 'swf/b.abc':record('abc')};
  const store = () => assets.createAssets(root, s => logs.push(s), legacy, records);
  const lazy = store();
  fs.writeFileSync(path.join(legacy,'a.json'),'[1]');
  fs.writeFileSync(path.join(legacy,'b.abc'),'abc');
  assert.deepEqual(lazy.read('a.json'), [1]);
  fs.writeFileSync(path.join(directory,'a.json'),'[2]');
  assert.equal(lazy.read('a.json'),lazy.read('a.json'));
  assert.throws(() => store().read('a.json'), assets.FlashAssetError);
  fs.writeFileSync(path.join(directory,'b.abc'),'bad');
  assert.equal(lazy.optional('b.abc'),null);
  assert.equal(lazy.optional('b.abc'),null);
  assert.equal(logs.length,2);
  fs.writeFileSync(path.join(directory,'b.abc'),'abc');
  fs.unlinkSync(path.join(legacy,'b.abc'));
  assert.equal(lazy.read('b.abc').toString(),'abc');
  assert.throws(() => lazy.read('../legacy/a.json'),assets.FlashAssetError);
});

test('clean app requires no external files at module load and passes unmodified resources through', async t => {
  const logs = [], commands = [];
  assets.configure(temp(t), msg => logs.push(msg), null);
  const {VisibilityResource} = require('../app/src/main/visibility-resource');
  const {openReplay} = require('../app/src/main/battle-replay-player');
  assert.equal(logs.length, 0);
  const contents = new EventEmitter();
  contents.isDestroyed = () => false;
  contents.debugger = new EventEmitter();
  contents.debugger.sendCommand = async command => {
    commands.push(command);
    return {body:'fixture',base64Encoded:false};
  };
  const resource = new VisibilityResource(contents, msg => logs.push(msg));
  t.after(() => resource.stop());
  for (let id=0;id<2;id++) {
    await resource.respond({requestId:id, responseStatusCode:200,
      request:{url:'https://res.huoying.qq.com/NarutoBeta1/flash/mail/MailPlugin.swf'}});
  }
  assert.equal(commands.filter(c => c === 'Fetch.continueRequest').length, 2);
  assert.ok(!commands.includes('Fetch.fulfillRequest'));
  assert.equal(logs.length, 1);
  assert.match(logs[0], /mailbox.json/);
  await assert.rejects(openReplay({}), assets.FlashAssetError);
});

test('player and quiz integration is decided when the game loads each component', async t => {
  const {VisibilityResource} = require('../app/src/main/visibility-resource');
  const {reloadSettings} = require('../app/src/main/game-page-settings');
  const commands = [], enabled = new Set();
  const contents = new EventEmitter();
  contents.isDestroyed = () => false;
  contents.debugger = new EventEmitter();
  contents.debugger.sendCommand = async name => {
    commands.push(name);
    return {body:'fixture',base64Encoded:false};
  };
  const resource = new VisibilityResource(contents, () => {}, {
    enabled: key => enabled.has(key), patch: () => Buffer.from('adapted')
  });
  t.after(() => resource.stop());
  await resource.ready;
  for (const [key,file] of [['isolateMapPlayers','player/PlayerPlugin'],['meowQuizAssist','knowledgeTest/KnowledgeTestPlugin']]) {
    assert.ok(reloadSettings.includes(key));
    const request = {url:'https://res.huoying.qq.com/NarutoBeta1/flash/'+file+'.swf'};
    commands.length = 0;
    await resource.respond({requestId:key,request,responseStatusCode:200});
    assert.deepEqual(commands,['Fetch.continueRequest']);
    enabled.add(key);
    commands.length = 0;
    await resource.respond({requestId:key+'-reopen',request,responseStatusCode:200});
    assert.deepEqual(commands,['Fetch.getResponseBody','Fetch.fulfillRequest']);
  }
});

test('a missing combined activity patch still allows an independent activity to load', t => {
  const {VisibilityResource} = require('../app/src/main/visibility-resource');
  const logs = [];
  assets.configure(temp(t), msg => logs.push(msg), null);
  const contents = new EventEmitter();
  contents.isDestroyed = () => false;
  contents.debugger = new EventEmitter();
  contents.debugger.sendCommand = async () => ({});
  const resource = new VisibilityResource(contents, msg => logs.push(msg));
  t.after(() => resource.stop());
  const url = 'https://res.huoying.qq.com/NarutoBeta1/flash/operatingActivity/OperatingActivityPlugin.swf';
  const bytes = Buffer.alloc(16);
  bytes.write('FWS');
  bytes.writeUInt32LE(bytes.length,4);
  const enabled = () => true;
  assert.equal(resource.patch(bytes,url,enabled),null);
  assert.ok(logs.some(message => message.includes('weapon-training-patch.json')));
  const hash = data => crypto.createHash('sha256').update(data).digest('hex');
  const body = hash(bytes.subarray(8));
  const original = assets.optional;
  t.mock.method(assets,'optional',name => name === 'weapon-training-patch.json'
    ? {response:hash(bytes),original:body,edits:[],patched:body} : original(name));
  assert.equal(resource.patch(bytes,url,enabled).toString('ascii',0,3),'CWS');
  assert.equal(logs.filter(message => message.includes('activity-code-patches.json')).length,1);
});

test('disabled optional speed helpers report unavailable without filesystem probes', t => {
  const {SpeedControl} = require('../app/src/main/speed');
  const speed = new SpeedControl({},() => null,temp(t),()=>{});
  const exists = t.mock.method(fs,'existsSync',()=>true);
  assert.equal(speed.available(),false);
  speed.executable = 'present';
  assert.equal(speed.available(),false);
  assert.equal(exists.mock.callCount(),0);
});

test('installer, declaration, tray and launcher icons are generated without a legacy install', t => {
  const root = temp(t);
  writeIcons(path.join(root,'icons'));
  const title=fs.readFileSync(require.resolve('../app/src/renderer/app-icon.png'));
  assert.deepEqual(fs.readFileSync(path.join(root,'icons/EasyLauncher.png')),title);
  const ico=fs.readFileSync(path.join(root,'icons/EasyLauncher-app.ico'));
  const sizes=[16,24,32,48,64,128,256];
  assert.equal(ico.readUInt16LE(4),sizes.length);
  sizes.forEach((size,i)=>{
    const index=6+i*16;
    const offset=ico.readUInt32LE(index+12);
    const bytes=ico.subarray(offset,offset+ico.readUInt32LE(index+8));
    assert.equal(ico[index]||256,size);
    assert.equal(bytes.readUInt32BE(16),size);
    assert.equal(bytes.readUInt32BE(20),size);
    if(size===256)assert.deepEqual(bytes,title);
    if(size===32)assert.deepEqual(bytes,fs.readFileSync(path.join(root,'icons/Tray.png')));
  });
  const {windowIconPath,trayIconPath} = require('../app/src/main/system-icons');
  const resource = (...args) => path.join(root,...args);
  for (const dark of [false,true]) {
    for (const f of [windowIconPath(resource,dark,'win32'),trayIconPath(resource,dark,true),
      windowIconPath(resource,dark,'linux'),trayIconPath(resource,dark,false)]) {
      const bytes = fs.readFileSync(f);
      assert.equal(bytes.toString('hex',0,4), f.endsWith('.ico') ? '00000100' : '89504e47');
    }
  }
});
