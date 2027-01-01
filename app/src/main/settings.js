'use strict';
const fs = require('fs');
const THEMES = require('./themes');
const shortcutKeys = require('../renderer/shortcut-keys');
const { widths: renderWidths } = require('../renderer/viewport-layout');
const { validRate } = require('./speed');
const defaults = Object.freeze({ theme: 'light', followSystem: true, flashChoice: 'bundled', flashRenderMode: 'auto', flashQuality: 'low', renderWidth:'auto',
  batchInterval:'3', batchLimit:'2', startupAccount: '',
  confirmGameClose: false,
  foregroundAudioOnly: true, diskCacheMiB:'1024',
  recordWeeklyPower: false, recordCurrencyChanges: false, rememberOfficialLogin: false,
  gameRenderDensity: 'auto', gameFrameRate: 0, reduceStreetEffects: false, isolateMapPlayers: true, mapPlayersHidden: false, speedMode: 'tab', speedToggleRate: 10, shortcuts: shortcutKeys.defaults, autoEightGates: true, autoDamo: false, carnivalOdds: false, carnivalThreshold: '',
  autoNinjaJigsaw: false, weaponTrainingAssist: true, autoMerchantPotions: false, autoOnlineGifts: false, dailyTasks: true, meowQuizAssist: true, mailAssist: true, battleReplayCapture: true, fragmentDetails: true, fashionFilters: true, assistLevels: true, autoFairyActivity: false, recordPotionGains: false, operationRecording: true, skipUsageNotice: false,
  wednesdayCdnPreview: true,
  skillTooltipScroll: true, combatChangeDetails: true, battleStatusDisplay: true, shopAutoPurchase: true, missionCardsAssist: true, autoFestivalGifts: true, tabDisplayMode: 'taskbar', minimalBattle: false, h264Cache: true, forceGpu: true, softwareRender: false, gameEntry: 'qqgame', muted: false, audioVolume: 100 });
const renderDensityDefaultsVersion = 3;
const speedModeDefaultsVersion = 1;
function normalize(key, value) {
  if (!Object.prototype.hasOwnProperty.call(defaults, key)) throw new Error('未知设置');
  if (key === 'startupAccount') {
    if (typeof value !== 'string' || (value !== '' && !/^[a-f0-9]{64}$/.test(value))) throw new Error('请重新选择默认启动账号');
    return value;
  }
  if (key === 'carnivalThreshold') {
    if (value === '') return value;
    if (!Number.isFinite(value) || value < 2 || value > 4 || Math.round(value * 100) / 100 !== value) {
      throw new Error('提醒概率请填 2 至 4，最多两位小数。留空关闭提醒');
    }
    return value;
  }
  if (key === 'audioVolume') {
    if (!Number.isInteger(value) || value < 0 || value > 100) throw new Error('音量须为 0 至 100');
    return value;
  }
  if (key === 'shortcuts') return shortcutKeys.validate(value);
  if (key === 'renderWidth') { if(!renderWidths.includes(value))throw new Error('请选择支持的渲染分辨率');return value; }
  if (key === 'gameRenderDensity') {
    if (value !== 'auto' && !(Number.isFinite(value) && value >= 0.4 && value <= 1)) {
      throw new Error('自定义渲染密度必须大于等于 0.4 且小于 1');
    }
    return value;
  }
  if (key === 'speedToggleRate') { if (!validRate(value)) throw new Error('切换倍率必须在 0.5～20 之间'); return value; }
  if (typeof defaults[key] === 'boolean') {
    if (typeof value !== 'boolean') throw new Error('设置值必须是布尔值');
    return value;
  }
  const choices = { diskCacheMiB:['512','768','1024','2048'], batchInterval:['1','2','3','5','10'],batchLimit:['1','2','3','4'],speedMode: ['global', 'tab'], theme: Object.keys(THEMES), flashChoice: ['system', 'bundled'],
    flashRenderMode: ['direct', 'gpu', 'auto'], flashQuality: ['low', 'medium', 'high'], gameFrameRate: [0, 60],
    gameEntry: ['official', 'qqgame'], tabDisplayMode: ['taskbar', 'sidebar'] };
  if (!choices[key].includes(value)) throw new Error('无效设置值');
  return value;
}
function atomicWrite(file, text) {
  const temporary = file + '.tmp';
  const fd = fs.openSync(temporary, 'w');
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(temporary, file);
}
class Settings {
  constructor(file) {
    this.file = file;
    this.values = { ...defaults };
    if (fs.existsSync(file)) {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const key of Object.keys(defaults)) {
        if (key in saved) { try { this.values[key] = normalize(key, saved[key]); } catch (_) {} }
      }
      if (['night', 'graphite'].includes(saved.theme)) this.values.theme = 'dark';
      if(saved.renderDefaultsVersion!==1)this.values.renderWidth='auto';
      const migrateDensity = saved.renderDensityDefaultsVersion !== renderDensityDefaultsVersion;
      const migrateSpeedMode = saved.speedModeDefaultsVersion !== speedModeDefaultsVersion;
      if (migrateDensity) {
        saved.gameRenderDensity = this.values.gameRenderDensity = defaults.gameRenderDensity;
        delete saved.lockGameRenderDensity;
        saved.renderDensityDefaultsVersion = renderDensityDefaultsVersion;
      }
      if (migrateSpeedMode) {
        saved.speedMode = this.values.speedMode = defaults.speedMode;
        saved.speedModeDefaultsVersion = speedModeDefaultsVersion;
      }
      const retiredFrameRate = saved.gameFrameRate === 90 || saved.gameFrameRate === 120;
      const migrateFrameRate = retiredFrameRate || typeof saved.game60Fps === 'boolean';
      if (migrateFrameRate) {
        if (retiredFrameRate || (!('gameFrameRate' in saved) && saved.game60Fps)) this.values.gameFrameRate = 60;
        saved.gameFrameRate = this.values.gameFrameRate;
        delete saved.game60Fps;
      }
      if (migrateDensity || migrateSpeedMode || migrateFrameRate) {
        atomicWrite(file, JSON.stringify(saved, null, 2) + '\n');
      }
      // Upgrade only the previous defaults; keep other user-selected speeds and chords.
      if (saved.speedDefaultsVersion !== 2) {
        if (saved.speedToggleRate === 2) this.values.speedToggleRate = 10;
        const bindings = this.values.shortcuts;
        if (bindings['toggle-speed'] === 'Alt+V' && !Object.entries(bindings).some(([id, key]) => id !== 'toggle-speed' && key === 'Space')) {
          this.values.shortcuts = { ...bindings, 'toggle-speed': 'Space' };
        }
      }
    }
  }
  get(key) { return this.values[key]; }
  display(key) {
    if (this.values.minimalBattle) {
      if (key === 'gameFrameRate') return 0;
      if (key === 'flashQuality') return 'low';
    }
    return this.get(key);
  }
  all() { return { ...this.values, shortcuts: { ...this.values.shortcuts } }; }
  set(key, value) {
    const next = { ...this.values, [key]: normalize(key, value) };
    atomicWrite(this.file, JSON.stringify({
      ...next, speedDefaultsVersion: 2, renderDefaultsVersion: 1, renderDensityDefaultsVersion, speedModeDefaultsVersion,
    }, null, 2) + '\n');
    this.values = next;
    return next[key];
  }
}
module.exports = { Settings, defaults, normalize, atomicWrite };
