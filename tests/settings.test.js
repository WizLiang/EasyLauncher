'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Settings, defaults, normalize } = require('../app/src/main/settings');
const { reloadSettings, hasGameTabs, checkSettingChange } = require('../app/src/main/game-page-settings');

test('resource options remain locked until the last game tab in every window closes', () => {
  const guests = new Map([[1, new Set()], [2, new Set()]]);
  assert.equal(hasGameTabs(guests), false);
  const runtime = ['recordPotionGains', 'shopAutoPurchase', 'dailyTasks', 'flashQuality',
    'gameRenderDensity', 'minimalBattle', 'autoOnlineGifts', 'operationRecording', 'battleReplayCapture', 'mapPlayersHidden'];
  const resources = ['flashRenderMode','gameFrameRate','reduceStreetEffects', 'isolateMapPlayers','battleStatusDisplay',
    'skipMoonMail', 'mailAssist','meowQuizAssist','assistLevels','fashionFilters','autoEightGates','autoDamo',
    'weaponTrainingAssist','autoNinjaJigsaw','missionCardsAssist','autoMerchantPotions'];
  assert.deepEqual([...reloadSettings].sort(),resources.sort());
  for (const key of resources) {
    assert.ok(Object.hasOwn(defaults,key));
    checkSettingChange(guests,key);
  }
  guests.get(1).add(11);
  guests.get(2).add(21).add(22);
  guests.delete(1);
  guests.get(2).delete(21);
  for (const key of resources) assert.throws(()=>checkSettingChange(guests,key),/关闭所有游戏标签/);
  for (const key of runtime) checkSettingChange(guests,key);
  assert.throws(()=>checkSettingChange(guests,['autoEightGates']),/未知设置/);
  guests.get(2).delete(22);
  for (const key of resources) checkSettingChange(guests,key);
});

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
    settings.set('recordPotionGains', true);
    const saved = new Settings(file);
    assert.equal(saved.get('recordPotionGains'), true);
    assert.equal(saved.get('autoMerchantPotions'), false);
    settings.set('recordPotionGains', false);
    assert.equal(new Settings(file).get('recordPotionGains'), false);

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
