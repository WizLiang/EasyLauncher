'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Settings, defaults, normalize } = require('../app/src/main/settings');

test('normalize validates setting types and ranges', () => {
  assert.equal(normalize('audioVolume', 80), 80);
  assert.throws(() => normalize('audioVolume', 120), /音量/);
  assert.equal(normalize('gameRenderDensity', 'auto'), 'auto');
  assert.equal(normalize('gameRenderDensity', 0.75), 0.75);
  for (const rate of [0.5, 2, 3.5, 4, 6, 10, 20]) {
    assert.equal(normalize('speedToggleRate', rate), rate);
  }
  for (const rate of [0, 20.5, NaN]) {
    assert.throws(() => normalize('speedToggleRate', rate), /倍率/);
  }
  assert.throws(() => normalize('gameRenderDensity', 0.2), /渲染密度/);
  assert.throws(() => normalize('unknownKey', true), /未知设置/);
});

test('Settings persists and reloads normalized values atomically', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-settings-test-'));
  try {
    const file = path.join(tempDir, 'settings.json');
    const settings = new Settings(file);
    assert.equal(settings.get('gameEntry'), defaults.gameEntry);

    settings.set('gameEntry', 'official');
    settings.set('audioVolume', 65);
    settings.set('speedMode', 'tab');
    settings.set('speedToggleRate', 3.5);

    const reloaded = new Settings(file);
    assert.equal(reloaded.get('gameEntry'), 'official');
    assert.equal(reloaded.get('audioVolume'), 65);
    assert.equal(reloaded.get('speedMode'), 'tab');
    assert.equal(reloaded.get('speedToggleRate'), 3.5);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
