'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const {EventEmitter} = require('node:events');
const crypto = require('node:crypto');
const {manifest} = require('../app/src/main/runtime-files');
const {readSource,readAsar} = require('../app/src/main/runtime-source');
const {commitFiles,importPlan,inspectRuntime,importRuntime} = require('../app/src/main/runtime-install');
const {startImport} = require('../app/src/main/import-window');

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'community-import-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const entry = (bytes,role) => ({size:bytes.length, role,
  sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
const first = Buffer.from('hello'), second = Buffer.from('world');
const records = {'swf/a.abc':entry(first,'core'), 'swf/b.swf':entry(second,'optional')};
const inputs = () => new Map([['swf/a.abc',first],['swf/b.swf',second]]);

test('source ASAR accepts only bounded fixed entries without resolving links or loading JS', () => {
  const size = manifest['swf/visibility.abc'].size;
  const bytes = Buffer.alloc(size, 17);
  function fixture(info) {
    const directory = {'visibility.abc':info,'../../data/foo':info,'main.js':info};
    const index = Buffer.from(JSON.stringify({files:{src:{files:{flash:{files:directory}}}}}));
    const header = Buffer.alloc(16);
    header.writeUInt32LE(4);
    header.writeUInt32LE(index.length+8,4);
    header.writeUInt32LE(index.length,12);
    return Buffer.concat([header,index,bytes]);
  }
  const files = new Map();
  const good = {size,offset:'0'};
  for (const bad of [{link:'main.js'},{unpacked:true},{offset:'1'},{offset:'-2'},{size:0}]) {
    readAsar(fixture({...good,...bad}),files);
    assert.equal(files.size,0);
  }
  assert.throws(() => readAsar(Buffer.alloc(15),files));
  const oversized = fixture(good);
  oversized.writeUInt32LE(0xffffffff,12);
  assert.throws(() => readAsar(oversized, files));
  files.set('swf/visibility.abc',Buffer.alloc(size,19));
  readAsar(fixture(good),files);
  assert.deepEqual([...files.keys()],['swf/visibility.abc']);
  assert.deepEqual(files.get('swf/visibility.abc'),bytes);
  assert.throws(() => importPlan(files,['swf/visibility.abc'],() => false),/无法校验/);
});

test('import planning ignores optional corruption and unknown names but never skips a missing requirement', () => {
  const files = inputs();
  files.set('../data/profile',first);
  files.set('swf/b.swf',first);
  assert.deepEqual([...importPlan(files,['swf/a.abc'],()=>false,records).keys()],['swf/a.abc']);
  assert.equal(importPlan(files,['swf/a.abc'],()=>true,records).size,0);
  files.set('swf/a.abc',second);
  assert.throws(() => importPlan(files,['swf/a.abc'],()=>false,records),/无法校验/);
});

test('staging, post-write verification, rollback and successful import leave unrelated files intact', t => {
  const root = temp(t);
  const swf = path.join(root,'swf');
  fs.mkdirSync(swf);
  fs.writeFileSync(path.join(swf,'a.abc'),'prior');
  fs.writeFileSync(path.join(root,'app.asar'),'untouched');
  const data = path.join(root,'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data,'sentinel'),'untouched');
  const wrong = inputs();
  wrong.set('swf/b.swf',first);
  assert.throws(() => commitFiles(root,wrong,()=>{},records),/校验失败/);
  assert.throws(() => commitFiles(root,inputs(),()=>{throw Error('post-check');},records),/post-check/);
  assert.equal(fs.readFileSync(path.join(swf,'a.abc'),'utf8'),'prior');
  assert.deepEqual(fs.readdirSync(swf),['a.abc']);
  assert.equal(commitFiles(root,inputs(),()=>{},records),2);
  for (const [name,bytes] of inputs()) assert.deepEqual(fs.readFileSync(path.join(root,name)),bytes);
  assert.deepEqual(fs.readdirSync(root).sort(),['app.asar','data','swf']);
  for (const name of ['app.asar','data/sentinel']) assert.equal(fs.readFileSync(path.join(root,name),'utf8'),'untouched');
});

test('a failed last rename leaves the original component in place throughout import', t => {
  const root = temp(t);
  const target = path.join(root,'swf/a.abc');
  fs.mkdirSync(path.dirname(target));
  fs.writeFileSync(target,'prior');
  const rename = fs.renameSync;
  t.mock.method(fs,'renameSync',(from,to) => {
    assert.notEqual(from,target);
    if (to === target) {
      assert.equal(fs.readFileSync(target,'utf8'),'prior');
      throw Error('interrupted');
    }
    return rename(from,to);
  });
  assert.throws(() => commitFiles(root,inputs(),()=>{},records),/interrupted/);
  assert.equal(fs.readFileSync(target,'utf8'),'prior');
  assert.deepEqual(fs.readdirSync(root),['swf']);
});

test('a same-sized damaged external component cannot mask an archive source', async t => {
  const root = temp(t);
  fs.mkdirSync(path.join(root,'swf'));
  const key = 'swf/visibility.abc';
  fs.writeFileSync(path.join(root,key),Buffer.alloc(manifest[key].size));
  assert.equal((await readSource(root)).has(key),false);
  fs.writeFileSync(path.join(root,'app.asar'),'unknown');
  await assert.rejects(readSource(root),/仅支持原版/);
});

test('import cannot write through a linked component directory or outside the manifest', t => {
  const root = temp(t), elsewhere = temp(t);
  fs.symlinkSync(elsewhere, path.join(root,'swf'),process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => commitFiles(root,inputs(),()=>{},records),/链接/);
  assert.throws(() => commitFiles(root,new Map([['../escape',first]]),()=>{},records),/未知/);
  assert.deepEqual(fs.readdirSync(elsewhere),[]);
});

test('empty install requests only core files and executables are rejected', async t => {
  const root = temp(t);
  const source = path.join(root,'unknown.exe');
  fs.writeFileSync(source,'not an installer');
  assert.equal(inspectRuntime(root,'bundled').missing.length,3);
  await assert.rejects(readSource(source),/请选择/);
  const dir = path.join(root,'source');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,'settings.json'),'not a valid source');
  await assert.rejects(importRuntime(dir,root,'bundled'),/无法校验/);
  fs.writeFileSync(path.join(dir,'app.asar'),'unrecognized archive');
  await assert.rejects(readSource(dir),/仅支持原版/);
  await assert.rejects(readSource(path.join(dir,'app.asar')),/仅支持原版/);
  assert.deepEqual(fs.readdirSync(root).sort(),['source','unknown.exe']);
});

function ui() {
  const app = new EventEmitter();
  let handler, window;
  const calls = [];
  Object.assign(app,{whenReady:async()=>{}, quit:()=>calls.push('quit'),
    relaunch:()=>calls.push('relaunch'), exit:code=>calls.push(code)});
  class BrowserWindow extends EventEmitter {
    constructor(opts) { super(); window = this; this.opts = opts; this.webContents = new EventEmitter(); }
    setMenu() {}
    isMinimized() { return false; }
    destroy() { this.emit('closed'); }
    show() {}
    focus() {}
    async loadFile(file,opts) { this.query = opts.query; }
  }
  const ipcMain = {handle:(_,fn)=>{handler=fn;},removeHandler:()=>{handler=null;}};
  const dialog = {showOpenDialog:async()=>({filePaths:['chosen']})};
  return {
    args:{app,BrowserWindow,dialog,ipcMain,nativeTheme:{},resources:'root',resource:path.join,
      choice:'bundled',missing:['swf/visibility.abc']},
    get window(){return window;}, get handler(){return handler;},calls
  };
}

test('wizard sets initial keyboard focus after paint without stealing a selection or starting import', () => {
  const script = fs.readFileSync(require.resolve('../app/src/renderer/import-runtime'),'utf8');
  for (const state of ['idle','selected','busy']) {
    const frames = [];
    const folder = {disabled:state === 'busy',addEventListener(){},focus(){document.activeElement = folder;}};
    const file = {addEventListener(){}};
    const body = {};
    const document = {
      body, activeElement:state === 'selected' ? file : body, documentElement:{dataset:{}},
      getElementById:id=>({folder,file,status:{}})[id], querySelectorAll:()=>[folder,file]
    };
    require('node:vm').runInNewContext(script,{
      document, URLSearchParams, location:{search:''}, requestAnimationFrame:fn=>frames.push(fn)
    });
    frames.shift()();
    assert.notEqual(document.activeElement,folder);
    frames.shift()();
    assert.equal(document.activeElement,state === 'idle' ? folder : state === 'selected' ? file : body);
    assert.equal(frames.length,0);
  }
});

test('import wizard follows the system or an explicit launcher palette', async () => {
  const palettes = require('../app/src/main/themes');
  for (const [dark,theme,expected] of [[false,undefined,'light'],[true,undefined,'dark'],[false,'black-gold','black-gold']]) {
    const state = ui();
    state.args.nativeTheme.shouldUseDarkColors = dark;
    await startImport({...state.args,theme});
    assert.equal(state.window.opts.backgroundColor,palettes[expected].bg);
    assert.equal(JSON.parse(state.window.query.colors).accent,palettes[expected].accent);
    state.window.destroy();
  }
});

test('wizard rejects foreign IPC, handles cancellation/failure and restarts exactly once after success',async () => {
  const state = ui();
  let finish,imports=0;
  await startImport(state.args,async (source,root,choice) => {
    assert.deepEqual([source,root,choice],['chosen','root','bundled']);
    if (++imports===1) throw Error('private path hidden');
    await new Promise(resolve => {finish=resolve;});
  });
  assert.equal(state.window.opts.webPreferences.sandbox,true);
  const event = {sender:state.window.webContents};
  await state.handler({sender:{}},'folder');
  await state.handler(event,'../x');
  const open = state.args.dialog.showOpenDialog;
  state.args.dialog.showOpenDialog=async()=>({canceled:true});
  await state.handler(event,'file');
  state.args.dialog.showOpenDialog=open;
  assert.equal(imports,0);
  const failure = await state.handler(event,'file');
  assert.doesNotMatch(failure,/private/);
  const pending = state.handler(event,'folder');
  await state.handler(event,'folder');
  assert.equal(imports,2);
  assert.deepEqual(state.calls,[]);
  finish();
  await pending;
  assert.deepEqual(state.calls,['relaunch',0]);
  state.window.emit('closed');
  assert.equal(state.handler,null);
  assert.equal(state.args.app.listenerCount('second-instance'),0);
});

test('renderer loss closes the wizard after a pending selection or import settles',async () => {
  for (const phase of ['selection','install']) {
    const state = ui();
    let finish;
    const pending = new Promise(resolve => {finish = resolve;});
    if (phase === 'selection') state.args.dialog.showOpenDialog = () => pending;
    let started = false;
    await startImport(state.args,() => {started = true; return pending;});
    const request = state.handler({sender:state.window.webContents},'file');
    await Promise.resolve();
    state.window.webContents.emit('render-process-gone');
    assert.deepEqual(state.calls,[]);
    finish({filePaths:['chosen']});
    await request;
    assert.equal(started,phase === 'install');
    assert.deepEqual(state.calls,['quit']);
    assert.equal(state.handler,null);
    assert.equal(state.args.app.listenerCount('second-instance'),0);
  }
});

test('first launch with missing core files never loads application or configures Flash', () => {
  const loaded = [];
  const app = {isPackaged:true,requestSingleInstanceLock:()=>true,setAppUserModelId:()=>{},
    disableHardwareAcceleration:()=>loaded.push('software-rendering')};
  const mocks = {
    path, electron:{app}, './src/main/paths':{initializePaths:()=>({})},
    './src/main/settings':{Settings:class {get(){return 'bundled';}}},
    './src/main/runtime-install':{inspectRuntime:()=>({missing:['core'],disabled:new Set()})},
    './src/main/import-window':{startImport:()=>loaded.push('shown')}
  };
  const main = fs.readFileSync(require.resolve('../app/main.js'),'utf8');
  require('node:vm').runInNewContext(main,{
    process:{argv:[],execPath:'app.exe',resourcesPath:'resources'},
    require:key=>{loaded.push(key);return mocks[key];}
  });
  assert.deepEqual(loaded.slice(-3),['software-rendering','./src/main/import-window','shown']);
  assert.ok(!loaded.includes('./src/main/application'));
  assert.ok(!loaded.includes('./src/main/game-runtime'));
});

test('ordinary launch configures Flash before ready, checks the notice, then starts the application', async () => {
  const main = fs.readFileSync(require.resolve('../app/main.js'),'utf8');
  for (const accept of [true,false]) {
    const calls = [];
    const app = Object.assign(new EventEmitter(), {
      isPackaged:true,requestSingleInstanceLock:()=>true,setAppUserModelId:()=>{},
      whenReady(){ calls.push('ready'); return Promise.resolve(); },
      quit(){ calls.push('quit'); }
    });
    const mocks = {
      path, electron:{app,nativeTheme:{}}, './src/main/paths':{initializePaths:()=>({})},
      './src/main/settings':{Settings:class {get(){return 'bundled';}}},
      './src/main/runtime-install':{inspectRuntime:()=>({missing:[],disabled:new Set()})},
      './src/main/easyplusplus-launch':{request:()=>false},
      './src/main/game-runtime':{configureRuntime:()=>calls.push('configure')},
      './src/main/system-icons':{readSystemDark:()=>false},
      './src/main/usage-notice':{confirmUsage:()=>{calls.push('notice');return accept;}},
      './src/main/application':{start:()=>calls.push('start')}
    };
    require('node:vm').runInNewContext(main,{
      process:{argv:[],execPath:'app.exe',resourcesPath:'resources'}, require:key=>mocks[key]
    });
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls,['configure','ready','notice',accept?'start':'quit']);
  }
});

test('side-by-side card import keeps original vault intact and uses a separate metadata-only key', t => {
  const {Vault} = require('../app/src/main/vault');
  const {importCards} = require('../app/src/main/import-cards');
  const dir = temp(t), source = path.join(dir,'source'), target = path.join(dir,'target');
  const protect = bytes => Buffer.from(bytes);
  const old = new Vault(source,protect);
  const accounts = Array.from({length:30},(_,i)=>({
    id:'demo'+i,qq:String(100000000+Math.floor(i/2)),zoneId:String(i%2+1),groupId:'g',
    windowName:'demo'+i,qqPwd:'TEST_SECRET',sessionTicket:{marker:'TEST_SECRET'}
  }));
  old.write({format:4,accounts,groups:[{id:'g',name:'demo'}],passwords:{demo:'TEST_SECRET'},
    qqLogins:{demo:'TEST_SECRET'}});
  const before = [source,source+'.key'].map(f=>fs.readFileSync(f));
  assert.equal(importCards(source,target,protect),30);
  const result = new Vault(target,protect).read();
  assert.equal(result.nativeSessions,2);
  assert.deepEqual(result.groups,[{id:'g',name:'demo'}]);
  assert.deepEqual(result.accounts.map(a=>a.windowName),accounts.map(a=>a.windowName));
  assert.doesNotMatch(JSON.stringify(result),/TEST_SECRET|qqLogins|sessionTicket|browserPartition/);
  assert.notDeepEqual(fs.readFileSync(target+'.key'),before[1]);
  assert.throws(()=>importCards(source,target,protect));
  assert.deepEqual(new Vault(target,protect).read(),result);
  assert.deepEqual([source,source+'.key'].map(f=>fs.readFileSync(f)),before);
});

test('missing key, unreadable vault and existing destination key prevent side-by-side writes', t => {
  const {importCards} = require('../app/src/main/import-cards');
  const dir = temp(t), source = path.join(dir,'source'), target = path.join(dir,'target');
  fs.writeFileSync(source,'bad');
  const attempt = ()=>importCards(source,target,bytes=>bytes);
  assert.throws(attempt);
  assert.equal(fs.existsSync(source+'.key'),false);
  fs.writeFileSync(source+'.key','bad');
  assert.throws(attempt);
  assert.equal(fs.existsSync(target+'.key'),false);
  fs.writeFileSync(target+'.key','keep');
  assert.throws(attempt,/目录不可用/);
  assert.equal(fs.readFileSync(target+'.key','utf8'),'keep');
  assert.equal(fs.existsSync(target),false);
});
