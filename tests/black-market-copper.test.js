'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
const { CopperMarket, copperBridge } = require('../app/src/main/black-market-copper');
const { merchantPotionPreferences } = require('../app/src/main/merchant-potion-preferences');
const { copperPreferences } = require('../app/src/main/copper-market-preferences');

// Exercise the actual on-disk format without depending on a Windows desktop.
function localStore(file) {
  const keys = new Map();
  function protect(bytes, unwrap) {
    if (unwrap) return keys.get(bytes.toString('hex'));
    const label = crypto.randomBytes(16);
    keys.set(label.toString('hex'), bytes);
    return label;
  }
  return () => copperPreferences(file, protect);
}

const player = '12345', zone = '42';
const roleKey = (qq, server) => crypto.createHash('sha256').update('copper:' + qq + ':' + server).digest('hex');
const key = roleKey(player, zone);
const href = 'https://game.huoying.qq.com/main.html?sServerID=' + zone;
const ok = async () => ({ response: 0 });
function clock() {
  let time = 1700000000000;
  const timers = new Map();
  return {
    now: () => time,
    setTimeout(cb, delay) {
      const id = {};
      timers.set(id, {at: time + delay, cb});
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    async advance(ms) {
      const until = time + ms;
      for (let i = 0; i < 800; i++) {
        await new Promise(resolve => setImmediate(resolve));
        const first = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
        if (!first || first[1].at > until) { time = until; return; }
        timers.delete(first[0]); time = first[1].at; first[1].cb();
      }
      throw Error('unexpected timer loop');
    }
  };
}
function fixture(enabled = true, store) {
  const holds = new Map();
  const ticks = clock(), prefs = store || Object.assign(new Map([[key, enabled]]), {
    until: k => holds.get(k) || 0,
    hold: (k, until) => holds.set(k, until)
  }), logs = [], calls = [], answers = [];
  const service = new CopperMarket(prefs, msg => logs.push(msg), ticks);
  const scene = { ready: true, selected: true, href, movies: 1, paint: [] };
  function tab() {
    const contents = {}, bridge = copperBridge(contents);
    return {
      contents, readyContexts: new Set([9]), officialGameContexts: new Set([9]),
      api: {
        async sendCommand(method, params) {
          assert.equal(method,'Runtime.evaluate');
          assert.equal(params.contextId, 9);
          const movie = {
            easyCopperChoice(enabled) { scene.paint.push(enabled); },
            easyCopperMarket(gate, token, action, qq, expiry) {
              assert.equal(qq, player);
              assert.match(gate,/^[a-f0-9]{32}$/);
              assert.match(token,/^[a-f0-9]{32}$/);
              assert.ok(bridge.includes(gate));
              assert.ok(expiry > ticks.now() && expiry <= ticks.now() + 3000);
              calls.push(action);
              return answers.shift();
            }
          };
          const value = vm.runInNewContext(params.expression, {
            URL, location:{href:scene.href},
            document:{querySelectorAll:() => Array(scene.movies).fill(movie)}
          });
          return {result:{value:await value}};
        }
      }
    };
  }
  const controller = tab();
  const live = () => scene.ready;
  const bind = (c = controller) => service.bind(c,player,zone,live,'测试角色');
  const toggle = (response = ok) => service.configure(controller,()=>scene.selected,response);
  const stamp = ticks.now() + 60000;
  const reply = (state,bought = 0,spent = 0,refreshAt = stamp,shortfall = 0) =>
    JSON.stringify({state,bought,spent,refreshAt,shortfall});
  bind();
  return {ticks,service,controller,scene,answers,logs,calls,prefs,toggle,bind,reply,stamp,tab};
}

test('disabled by default, cancel-safe prompt, scope by role and separate from potion preferences', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(),'mock-copper-market-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const location = join(dir,'black-market-copper.json');
  const potion = merchantPotionPreferences(join(dir,'merchant-potions.json'));
  potion.set(key,true);
  const open = localStore(location);
  const f = fixture(false, open());
  await f.ticks.advance(32000);
  assert.deepEqual(f.calls,[]);
  await f.toggle(async d => {
    assert.equal(d.defaultId,d.cancelId);
    assert.equal(d.cancelId,1);
    assert.match(d.message,/42区 · 测试角色/);
    assert.match(d.detail,/可能用完铜币/);
    assert.doesNotMatch(d.message + d.detail,/12345/);
    return {response:1};
  });
  assert.equal(fs.existsSync(location),false);
  f.answers.push(f.reply('done'));
  await f.toggle(); await f.ticks.advance(1);
  assert.deepEqual(f.calls,['start']);
  const reopened = open();
  assert.equal(reopened.get(key),true);
  assert.equal(reopened.get(roleKey(player,'43')),false);
  assert.equal(reopened.get(roleKey('98765',zone)),false);
  assert.ok(!fs.readFileSync(location,'utf8').includes(key));
  await f.toggle(); await f.ticks.advance(100000);
  assert.equal(open().get(key),false);
  assert.equal(potion.get(key),true);
  assert.deepEqual(f.calls,['start']);
});

test('pending orders are recorded before dispatch and block a fresh process until stock change', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(),'mock-copper-market-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const location = join(dir,'black-market-copper.json');
  const open = localStore(location);
  open().set(key, true);
  const a = fixture(true, open());
  const dispatch = a.controller.api.sendCommand;
  const seen = [];
  a.controller.api.sendCommand = (...args) => {
    seen.push(open().until(key));
    return dispatch(...args);
  };
  a.answers.push(a.reply('ready'), new Promise(() => {}));
  await a.ticks.advance(8101);
  assert.deepEqual(seen, [0, a.stamp + 10000]);
  assert.deepEqual(a.calls, ['start','buy']);
  const b = fixture(true, open());
  b.answers.push(b.reply('ready',0,0,b.stamp+60000),b.reply('done',1,5,b.stamp+60000));
  await b.ticks.advance(69999);
  assert.deepEqual(b.calls, []);
  await b.ticks.advance(101);
  assert.deepEqual(b.calls, ['start','buy']);
  assert.equal(open().until(key), 0);
});

test('packaged startup uses the installed native helper for copper settings in both directions', t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'copper-runtime-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const resource = (...parts) => join(dir, 'resources', ...parts);
  const target = join(dir, 'black-market-copper.json');
  fs.writeFileSync(target, JSON.stringify({[key]:true}));
  const entry = require.resolve('../app/src/main/application');
  const load = require('node:module').createRequire(entry);
  const calls = [];
  const keys = new Map();
  function protectWindows(bytes, decrypt, executable) {
    assert.equal(executable, resource('native', 'easy-dpapi.exe'));
    calls.push(decrypt ? 'unwrap' : 'wrap');
    if (decrypt) return keys.get(bytes.toString('hex'));
    const label = crypto.randomBytes(16);
    keys.set(label.toString('hex'), bytes);
    return label;
  }

  // Capture the real preference store at startup, before any windows or game tasks.
  function open() {
    const stop = new Error('stop at copper setup');
    let store;
    const module = {exports:{}};
    const run = vm.compileFunction(fs.readFileSync(entry,'utf8'), ['require','module','__dirname']);
    run(name => {
      if (name === 'electron') return {};
      if (name === './vault') return {protectWindows};
      if (name === './black-market-copper') return {
        CopperMarket: class { constructor(prefs) { store = prefs; throw stop; } }
      };
      return load(name);
    }, module, resource('app.asar','src','main'));
    assert.throws(() => module.exports.start({app:{isPackaged:true}, paths:{root:dir,logs:dir},
      settings:{get:()=>false}, resource}), error => error === stop);
    return store;
  }
  const first = open();
  assert.equal(first.get(key), true);
  first.hold(key, 123456);
  const next = open();
  assert.equal(next.get(key), true);
  assert.equal(next.until(key), 123456);
  assert.equal(next.get(roleKey(player, '43')), false);
  assert.deepEqual(calls, ['wrap', 'unwrap']);
});

test('an unreadable setting cannot be mistaken for an opt-in prompt or overwrite the old choice', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'copper-unreadable-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = join(dir,'black-market-copper.json');
  const raw = JSON.stringify({[key]:true});
  fs.writeFileSync(file,raw);
  const protect = () => { throw Error('private component path'); };
  const f = fixture(false, copperPreferences(file, protect));
  const prompts = [];
  await f.service.syncChoice(f.controller, 9);
  assert.deepEqual(f.scene.paint,[null]);
  await f.toggle(async options => { prompts.push(options); return {response:0}; });
  await f.ticks.advance(32000);
  assert.deepEqual(f.scene.paint,[null,null]);
  assert.equal(prompts.length,1);
  assert.match(prompts[0].message,/已暂停/);
  assert.doesNotMatch(JSON.stringify(prompts),/未开启|开启并检查|private component path/);
  assert.deepEqual(prompts[0].buttons,['知道了']);
  assert.deepEqual(f.calls,[]);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
});

test('legacy flags migrate once with a private role index, invalid state never enables', t => {
  const dir = fs.mkdtempSync(join(tmpdir(),'mock-copper-market-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const location = join(dir,'black-market-copper.json');
  const open = localStore(location);
  const second = roleKey(player,'43');
  fs.writeFileSync(location, JSON.stringify({[key]:true,[second]:false}));
  assert.equal(open().get(key), true);
  assert.equal(open().get(second), false);
  assert.equal(open().until(key), 0);
  assert.equal(open().get(roleKey(player,'44')), false);
  const disk = fs.readFileSync(location,'utf8');
  assert.ok(!disk.includes(key) && !disk.includes(second));
  assert.throws(() => localStore(location)().get(key), /无法核对/);
  const data = JSON.parse(disk);
  Object.values(data.roles)[0].until = null;
  for (const bad of [data, { [key]:1 }, {version:2}, [], null]) {
    const raw = JSON.stringify(bad);
    fs.writeFileSync(location,raw);
    assert.throws(() => open().get(key), /无法核对/);
    assert.equal(fs.readFileSync(location,'utf8'),raw);
  }
});

test('a failed pending-order write aborts before dispatch or leaves the existing hold intact', async () => {
  for (const rejectClear of [false,true]) {
    const f=fixture(), hold=f.prefs.hold;
    f.prefs.hold=(k,until)=>{
      if ((until===0)===rejectClear) throw Error('disk');
      hold(k,until);
    };
    f.answers.push(f.reply('ready'),f.reply('ready',1,10));
    await f.ticks.advance(12000);
    assert.deepEqual(f.calls,rejectClear ? ['start','buy'] : ['start']);
    assert.equal(f.prefs.until(key), rejectClear ? f.stamp + 10000 : 0);
    assert.match(f.logs.at(-1),/本期已停止/);
  }
});

test('the surviving tab takes over a role, and disabling on a second tab stops all checks', async () => {
  for(const ownerCloses of [false,true]) {
    const f=fixture(), second=f.tab();
    f.bind(second);
    f.service.release(ownerCloses ? second : f.controller);
    f.answers.push(f.reply('done'));
    await f.ticks.advance(8000);
    assert.deepEqual(f.calls,['start']);
  }
  const f=fixture(), tab=f.tab();
  f.bind(tab);
  await f.toggle();
  f.service.release(f.controller);
  await f.ticks.advance(30000);
  assert.deepEqual(f.calls, []);
  assert.equal(f.prefs.get(key),false);
  assert.equal(f.service.roles.get(tab).enabled,false);
});

test('late bridge and an unresponsive initial query get bounded retries without replaying an order', async () => {
  const f=fixture(), late=f.tab(), contents=late.contents;
  late.contents={};
  f.bind(late);
  await f.ticks.advance(8000);
  assert.deepEqual(f.calls,[]);
  late.contents=contents;
  f.answers.push(f.reply('done'));
  await f.ticks.advance(15000);
  assert.deepEqual(f.calls,['start']);
  const g=fixture();
  let resolve;
  g.answers.push(new Promise(r=>{resolve=r;}),g.reply('done'));
  await g.ticks.advance(28999);
  assert.deepEqual(g.calls,['start']);
  await g.ticks.advance(1);
  resolve(g.reply('ready'));
  await g.ticks.advance(1000);
  assert.deepEqual(g.calls,['start','start']);
  const h=fixture();
  h.answers.push(...Array(3).fill(new Promise(()=>{})));
  await h.ticks.advance(600000);
  assert.deepEqual(h.calls,['start','start','start']);
});

test('serial purchases, recheck after each, no polling between stock periods', async () => {
  const f = fixture();
  f.answers.push(f.reply('loading',0,0,0), f.reply('reading',0,0,0), f.reply('ready'),
    f.reply('ordering'), f.reply('verify'), f.reply('reading'), f.reply('ready',1,12),
    f.reply('verify',1,12), f.reply('done',2,27,f.stamp,1), f.reply('done',0,0,f.stamp+60000));
  await f.ticks.advance(7999); assert.deepEqual(f.calls,[]);
  await f.ticks.advance(62000);
  assert.deepEqual(f.calls,['start','poll','poll','buy','poll','poll','poll','buy','poll']);
  assert.match(f.logs[0],/余额不足跳过 1 件。已确认 2 件，花费 27 铜币/);
  assert.doesNotMatch(f.logs.join(''),/12345|[0-9a-f]{32}/);
  await f.ticks.advance(1); assert.equal(f.calls.at(-1),'start');
  assert.equal(f.calls.length,10);
});

test('never purchase on an untrusted, duplicate or replaced game frame', async () => {
  for (const change of [
    f=>{f.scene.href='https://invalid.example/main.html?sServerID=42';},
    f=>{f.scene.href=href+'0';}, f=>{f.scene.movies=2;},
    f=>{f.controller.readyContexts.add(10);}, f=>{f.controller.officialGameContexts.clear();},
    f=>{f.controller.readyContexts=new Set([11]);}, f=>{f.scene.ready=false;},
    f=>f.service.release(f.controller), f=>f.toggle(), f=>copperBridge(f.controller.contents)
  ]) {
    const f=fixture(); f.answers.push(f.reply('ready'));
    await f.ticks.advance(8000);
    await change(f); await f.ticks.advance(6000);
    assert.deepEqual(f.calls,['start']);
  }
});

test('dialog racing a role reset, tab change, another prompt or failed save cannot enable purchases', async () => {
  for (const change of [f=>f.bind(),f=>{f.scene.selected=false;},f=>f.service.release(f.controller)]) {
    const f=fixture(false);
    await assert.rejects(f.toggle(async()=>{change(f);return {response:0};}),/变化/);
    assert.equal(f.prefs.get(key),false);
  }
  const f=fixture(false);
  const pair=await Promise.allSettled([f.toggle(),f.toggle()]);
  assert.deepEqual(pair.map(p=>p.status),['fulfilled','rejected']);
  assert.equal(f.prefs.get(key),true);
  const g=fixture(false);
  g.prefs.set=()=>{throw Error('disk');};
  await assert.rejects(g.toggle(),/disk/);
  await g.ticks.advance(30000);
  assert.deepEqual(g.calls,[]);
});

test('a late uncertain purchase freezes this role until natural stock change, including across tabs',async()=>{
  for (const step of ['timeout','release','toggle']) {
    const f=fixture();
    let resolve;
    f.answers.push(f.reply('ready'),new Promise(r=>{resolve=r;}),f.reply('done',0,0,f.stamp+60000));
    await f.ticks.advance(8400);
    if(step==='release') {
      f.service.release(f.controller);
      const next = f.tab();
      assert.notEqual(next.contents, f.controller.contents);
      f.bind(next);
    }
    if(step==='toggle') {await f.toggle();await f.toggle();}
    await f.ticks.advance(9000);
    resolve(f.reply('ready',1,2));
    await f.ticks.advance(52599);
    assert.deepEqual(f.calls,['start','buy']);
    await f.ticks.advance(1);
    assert.deepEqual(f.calls,['start','buy','start']);
  }
});

test('fail closed on invalid state, unclear confirmation, near refresh or unchanged receipt',async()=>{
  for (const scenario of ['bad','huge','unsupported','soon','stale','repeat','amount','moved','noReceipt']) {
    const f=fixture();
    const first = {bad:'{}',huge:'x'.repeat(1000),unsupported:f.reply('buy'),
      soon:f.reply('ready',0,0,f.stamp-40000),stale:f.reply('ready',0,0,0)}[scenario];
    const after = {repeat:f.reply('ready'),amount:f.reply('ready',2,300),
      moved:f.reply('ready',1,2,f.stamp+12000),noReceipt:f.reply('unconfirmed')}[scenario];
    f.answers.push(first||f.reply('ready'),after);
    await f.ticks.advance(19000);
    assert.deepEqual(f.calls,first ? ['start'] : ['start','buy'],scenario);
    if (['bad','huge','unsupported'].includes(scenario)) {
      await f.ticks.advance(65000);
      assert.deepEqual(f.calls,['start','start','start']);
    }
    assert.ok(f.logs.length);
  }
});

test('one owner per role and fresh status after re-entry; disabled or broken preferences never spend',async()=>{
  const f=fixture(); f.bind(f.tab());
  f.answers.push(f.reply('done'));
  await f.ticks.advance(10000);
  assert.deepEqual(f.calls,['start']);
  const g=fixture();
  g.prefs.get=()=>{throw Error('corrupt');};
  g.bind(); await g.ticks.advance(10000);
  assert.deepEqual(g.calls,[]);
});

test('a busy scene or a manually opened store waits, then requests a fresh quote',async()=>{
  for (const stage of ['start','buy']) {
    const f=fixture();
    if (stage==='buy') f.answers.push(f.reply('ready'));
    f.answers.push(f.reply('busy',0,0,stage==='buy'?f.stamp:0),f.reply('done'));
    await f.ticks.advance(37999);
    assert.deepEqual(f.calls,stage==='buy'?['start','buy']:['start']);
    await f.ticks.advance(101);
    assert.equal(f.calls.at(-1),'start');
    assert.equal(f.logs.length,1);
    assert.doesNotMatch(f.logs[0],/待核对/);
  }
});

test('missing bridge never dispatches, including a different guest of the same role',async()=>{
  const f=fixture();
  f.bind({...f.controller,contents:{}});
  await f.ticks.advance(8000);
  assert.deepEqual(f.calls,[]);
  assert.match(f.logs[0],/未加载/);
});

test('a transient initial query failure retries reads, never an uncertain order',async()=>{
  const f=fixture();
  f.answers.push(f.reply('failed',0,0,0), f.reply('ready'), null);
  await f.ticks.advance(69000);
  assert.deepEqual(f.calls,['start','start','buy']);
  assert.match(f.logs.at(-1),/待核对/);
});

test('copper purchase settings have only the in-store route and no More menu IPC', () => {
  const read = file => fs.readFileSync('app/src/' + file,'utf8');
  for (const file of ['renderer/game.html','renderer/game.js','preload/bridge.js']) {
    assert.doesNotMatch(read(file), /black-market-copper|黑市铜币自动购买/);
  }
  const main = read('main/application.js');
  assert.doesNotMatch(main, /handle\(['"]black-market-copper['"]/);
  assert.match(main, /action === 'configure'[\s\S]{1,200}showCopperSettings\(win, guest.id, contextId\)/);
});

test('the in-store confirmation must still belong to the same official context on approval', async () => {
  // Exercise the actual selected() closure and CopperMarket.prompt together.
  const source = fs.readFileSync(require.resolve('../app/src/main/application'), 'utf8');
  const start = source.indexOf('function showCopperSettings(');
  const end = source.indexOf('function createGame(', start);
  assert.ok(start >= 0 && end > start);
  for (const change of ['unchanged', 'replaced', 'ambiguous', 'untrusted', 'hidden']) {
    const f = fixture(false);
    const win = {isDestroyed: () => false, isFocused: () => true};
    const guest = {id: 42, isDestroyed: () => false};
    const visibleGuests = new Map([[win, guest.id]]);
    let reply;
    const show = vm.runInNewContext('(' + source.slice(start, end) + ')', {
      games: new Set([win]), guests: new Map([[win, [guest]]]),
      visibilityControllers: new Map([[guest, f.controller]]),
      selectedGuests: new Map([[win, guest.id]]), visibleGuests, copperMarket: f.service,
      dialog: {showMessageBox: () => new Promise(resolve => { reply = resolve; })}
    });
    const pending = show(win, guest.id, 9);
    assert.equal(typeof reply, 'function');
    if (change === 'replaced') f.controller.readyContexts = new Set([10]);
    if (change === 'ambiguous') f.controller.readyContexts.add(10);
    if (change === 'untrusted') f.controller.officialGameContexts.delete(9);
    if (change === 'hidden') visibleGuests.delete(win);
    reply({response: 0});
    if (change === 'unchanged') {
      await pending;
      assert.equal(f.prefs.get(key), true);
    } else {
      await assert.rejects(pending, /角色或设置已变化/, change);
      assert.equal(f.prefs.get(key), false, change);
      await f.ticks.advance(30000);
      assert.deepEqual(f.calls, [], change);
    }
  }
});

test('in-store checkbox mirrors the role preference and only a confirmed change can schedule purchases', async () => {
  const f = fixture(false);
  const c = f.controller;
  await f.service.syncChoice(c, 9);
  assert.deepEqual(f.scene.paint, [false]);
  await f.service.configure(c, () => true, async options => {
    assert.equal(options.defaultId, 1);
    assert.match(options.detail, /请关闭黑市面板/);
    return {response: 1};
  }, 9);
  await f.ticks.advance(3000);
  assert.equal(f.prefs.get(key), false);
  assert.deepEqual(f.calls, []);
  f.answers.push(f.reply('busy',0,0,0), f.reply('ready'), f.reply('done',1,21));
  await f.service.configure(c, () => true, ok, 9);
  assert.equal(f.scene.paint.at(-1), true);
  assert.equal(f.prefs.get(key), true);
  await f.ticks.advance(1999);
  assert.deepEqual(f.calls, ['start']);
  await f.ticks.advance(200);
  assert.deepEqual(f.calls, ['start','start','buy']);
  await f.toggle();
  assert.equal(f.scene.paint.at(-1), false);
  assert.equal(f.prefs.get(key), false);
});

test('a different context cannot repaint the checkbox or change a stored selection', async () => {
  const f = fixture(false);
  await f.service.syncChoice(f.controller, 10);
  assert.deepEqual(f.scene.paint, []);
  f.scene.href = href + '1';
  await f.service.syncChoice(f.controller, 9);
  assert.deepEqual(f.scene.paint, []);
  assert.equal(f.prefs.get(key), false);
  assert.deepEqual(f.calls, []);
});

test('copper adapter matches source, listens for actual user clicks and has no refresh, payment fallback or synthetic input',()=>{
  const generated=require('../app/src/main/coppermarket-adapter.json');
  const source=fs.readFileSync('scripts/activity/EasyCopperMarket.hx','utf8').replace(/\r\n/g,'\n');
  assert.equal(crypto.createHash('sha256').update(source).digest('hex'),generated.source);
  const payload=copperBridge();
  assert.ok(payload.includes('easyCopperMarket'));
  assert.ok(payload.includes('BuyStoreItemCommand'));
  assert.equal(payload.length,Buffer.from(generated.abc,'base64').length);
  assert.ok(payload.includes('easyCopperChoice'));
  assert.ok(payload.includes('铜币购买已暂停'));
  assert.match(source, /choice\.addEventListener\("click",request\)/);
  const request = source.slice(source.indexOf('static function request('), source.indexOf('static function paint('));
  assert.match(request, /ExternalInterface\.call\("easyLauncherGameFeature",'\["copperMarket","configure"\]'\)/);
  assert.doesNotMatch(source, /new (?:flash\.events\.)?MouseEvent|dispatchEvent\(|sendInputEvent/);
  for (const forbidden of ['EASY_COPPER_', 'RefreshStoreItemsCommand','XING_JIAO','dispatchEvent','sendInputEvent','sendMessage'])
    assert.ok(!payload.includes(forbidden));
  assert.notDeepEqual(copperBridge(),payload);
});

test('actual Haxe purchase decision, slot identity, price and receipt guards', t=>{
  if (spawnSync('haxe',['--version']).error?.code==='ENOENT') return t.skip('requires Haxe');
  execFileSync('haxe',['-cp','scripts/activity','-main','CopperMarketTest','--interp']);
});
