'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {setFlashLocale, toggleGameMaximize} = require('../app/src/main/wine-compat');
const easyplusplus = require('../app/src/main/easyplusplus-launch');

test('a Windows process enables Wine compatibility only with the Wine configuration marker', () => {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(WINECONFIGDIR|WINEPREFIX)$/i.test(key)) delete env[key];
  }
  const detect = extra => execFileSync(process.execPath, ['-p', "require('./app/src/main/wine-compat').runningInWine"], {
    cwd: path.join(__dirname, '..'), env: { ...env, ...extra }, encoding: 'utf8'
  }).trim();
  assert.equal(detect({}), 'false');
  assert.equal(detect({ WINEPREFIX: 'test-prefix' }), 'false');
  assert.equal(detect({ WINECONFIGDIR: 'test-config' }), String(process.platform === 'win32'));
});

test('only Wine supplies a default Flash language, preserving an explicit choice', () => {
  const switches = new Map();
  const commandLine = {hasSwitch: key => switches.has(key), appendSwitch: (key, value) => switches.set(key, value)};
  setFlashLocale(commandLine, false);
  assert.equal(switches.size, 0);
  setFlashLocale(commandLine, true);
  assert.equal(switches.get('lang'), 'zh-CN');
  switches.set('lang', 'en-GB');
  setFlashLocale(commandLine, true);
  assert.equal(switches.get('lang'), 'en-GB');
});

test('native Windows still toggles native maximize', () => {
  let maximized = false;
  const win = {isMaximized: () => maximized, maximize: () => { maximized = true; }, unmaximize: () => { maximized = false; }};
  toggleGameMaximize(win, null, false);
  assert.equal(maximized, true);
  toggleGameMaximize(win, null, false);
  assert.equal(maximized, false);
});

test('Wine fits the current work area and restores the most recent user bounds', () => {
  const workArea = {x:-1920, y:32, width:1920, height:984};
  const normal = {x:-1800, y:80, width:1100, height:700};
  const moved = {x:-1600, y:110, width:900, height:620};
  let bounds = normal;
  const screen = {getDisplayMatching: current => {
    assert.deepEqual(current, bounds);
    return {workArea};
  }};
  const win = Object.assign(new EventEmitter(), {getBounds: () => ({...bounds}), setBounds: next => { bounds = {...next}; }, isMaximized: () => false});
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, workArea);
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, normal);
  toggleGameMaximize(win, screen, true);
  win.emit('will-move');
  bounds = moved;
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, workArea);
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, moved);
});

test('Wine restores the original window even if the manager clamps the fitted size asynchronously', () => {
  const normal = {x:32, y:48, width:860, height:610};
  const workArea = {x:0, y:0, width:600, height:360};
  let bounds = normal;
  const win = Object.assign(new EventEmitter(), {
    getBounds: () => ({...bounds}), setBounds: next => { bounds = {...next}; }, isMaximized: () => false
  });
  const screen = {getDisplayMatching: () => ({workArea})};
  toggleGameMaximize(win, screen, true);
  bounds = {...workArea, width:640, height:404};
  win.emit('resize');
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, normal);
});

test('an explicit Easy++ layout replaces saved Wine maximize bounds on a reused game window', async () => {
  const workArea = {x:0, y:24, width:1280, height:976};
  let bounds = {x:80, y:50, width:900, height:650};
  const win = Object.assign(new EventEmitter(), {
    webContents:{isLoading:() => false}, isDestroyed:() => false, isMinimized:() => false,
    isMaximized:() => false, getBounds:() => ({...bounds}), setBounds:next => { bounds = {...next}; },
    setFullScreen() {}, setContentSize(width, height) { Object.assign(bounds, {width, height}); },
    setPosition(x, y) { Object.assign(bounds, {x, y}); }, show() {}, focus() {}
  });
  const screen = {getDisplayMatching:() => ({workArea})};
  toggleGameMaximize(win, screen, true);
  await easyplusplus.openGame({games:new Set([win]), speed:{setMode:async () => {}}, settings:{set() {}, get() { return false; }, display() { return 'high'; }},
    qualityControllers:new Map(), renderScales:new Map(), updateRenderConfig() {}, broadcast() {}, sendSpeeds() {}});
  const layout = {x:0, y:0, width:1920, height:1032};
  assert.deepEqual(bounds, layout);
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, workArea);
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, layout);
});
