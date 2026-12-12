'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Settings } = require('../app/src/main/settings');
const easyplusplus = require('../app/src/main/easyplusplus-launch');

function gameWindow() {
  const win = Object.assign(new EventEmitter(), {
    webContents: Object.assign(new EventEmitter(), { isLoading: () => false, send() {} }),
    isDestroyed: () => false, isMinimized: () => false, isMaximized: () => false,
    setFullScreen() {}, setContentSize() {}, setPosition() {}, show() {}, focus() {}
  });
  return win;
}

test('ordinary startup ignores a saved Easy++ toggle and keeps the selected render width', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-layout-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = path.join(dir, 'settings.json');
  const previous = new Settings(file);
  previous.set('renderWidth', 1600);
  fs.writeFileSync(file, JSON.stringify({...JSON.parse(fs.readFileSync(file)), easyPlusPlusMode:true}));
  const settings = new Settings(file);
  assert.equal(settings.get('renderWidth'), 1600);
  assert.equal('easyPlusPlusMode' in settings.all(), false);
  assert.throws(() => settings.set('easyPlusPlusMode', true), /未知设置/);
  settings.set('renderWidth', 'auto');
  assert.equal('easyPlusPlusMode' in JSON.parse(fs.readFileSync(file)), false);
});

for (const reuse of [false, true]) {
  test('explicit Easy++ launch uses the dedicated layout on ' + (reuse ? 'the existing window' : 'a new window'), async () => {
    const target = gameWindow(), ordinary = gameWindow();
    const preferences = new Map(), games = new Set(reuse ? [target] : []);
    preferences.display = key => preferences.get(key);
    assert.equal(easyplusplus.usesLayout(target), false);
    const opened = await easyplusplus.openGame({
      games, speed:{setMode:async () => {}}, settings:preferences,
      qualityControllers:new Map(), broadcast() {}, sendSpeeds() {},
      updateRenderConfig() { assert.equal(easyplusplus.usesLayout(target), true); },
      createGame(account, dedicatedLayout) {
        assert.equal(reuse, false);
        assert.equal(dedicatedLayout, true);
        setImmediate(() => target.webContents.emit('did-finish-load'));
        return target;
      }
    });
    assert.equal(opened, target);
    assert.equal(easyplusplus.usesLayout(target), true);
    assert.equal(easyplusplus.usesLayout(ordinary), false);
    assert.deepEqual(Object.fromEntries(preferences), {flashQuality:'high', renderWidth:'auto', speedMode:'tab'});
  });
}

test('Easy++ respects minimal quality on reuse and keeps the original preference', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-minimal-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const settings = new Settings(path.join(dir, 'settings.json'));
  settings.set('flashQuality', 'medium');
  settings.set('minimalBattle', true);
  const changes = [];
  await easyplusplus.openGame({
    games:new Set([gameWindow()]), speed:{setMode:async () => {}}, settings,
    qualityControllers:new Map([[1, {set(value) { changes.push(value); }}]]),
    broadcast(channel, value) { changes.push([channel,value]); },
    updateRenderConfig() {}, sendSpeeds() {}
  });
  assert.deepEqual(changes, ['low',['flash-quality-update','low']]);
  settings.set('minimalBattle', false);
  assert.equal(settings.display('flashQuality'),'medium');
});

test('Easy++ rejects a failed main frame and releases all startup listeners',async()=>{
  const win=gameWindow();
  win.webContents.isLoading=()=>true;
  const opening=easyplusplus.openGame({games:new Set([win]),speed:{async setMode(){}},
    settings:{get(){},set(){},display(){}},qualityControllers:new Map(),broadcast(){},sendSpeeds(){},updateRenderConfig(){}});
  await Promise.resolve();
  win.webContents.emit('did-fail-load',{},-2,'','',false);
  assert.equal(win.listenerCount('closed'),1);
  win.webContents.emit('did-fail-load',{},-2,'','',true);
  await assert.rejects(opening,/加载失败/);
  assert.equal(win.listenerCount('closed'),0);
  assert.equal(win.webContents.listenerCount('did-finish-load'),0);
  assert.equal(win.webContents.listenerCount('did-fail-load'),0);
});
