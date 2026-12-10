'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {setFlashLocale, toggleGameMaximize} = require('../app/src/main/wine-compat');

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
  const win = {getBounds: () => ({...bounds}), setBounds: next => { bounds = {...next}; }, isMaximized: () => false};
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, workArea);
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, normal);
  toggleGameMaximize(win, screen, true);
  bounds = moved;
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, workArea);
  toggleGameMaximize(win, screen, true);
  assert.deepEqual(bounds, moved);
});
