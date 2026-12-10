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
    assert.equal(easyplusplus.usesLayout(target), false);
    const opened = await easyplusplus.openGame({
      games, speed:{setMode:async () => {}}, settings:{set:(key,value) => preferences.set(key,value)},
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
