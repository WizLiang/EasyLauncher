/* eslint-env browser */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const browser = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge']
  .find(file => fs.existsSync(file));

function launcherFixture() {
  const wine = location.hash === '#wine';
  const settings = { followSystem: true, speedMode: 'global', speedToggleRate: 3.5, dailyTasks: !wine,
    renderWidth: 'auto', gameRenderDensity: 'auto', recordPotionGains: false, shortcuts: {} };
  let finishReport, finishSetting, finishStatusImport;
  const listeners = {};
  let rejectModeChange = true;
  let rejectDailyChange = false;
  window.easyIPC = {
    on(key, fn) { listeners[key] = fn; },
    async invoke(channel, key, value) {
      if (channel === 'import-battle-status' && arguments.length === 1) {
        return new Promise(resolve => { finishStatusImport = resolve; });
      }
      if (channel === 'share-diagnostics' && arguments.length === 1) {
        return new Promise(resolve => { finishReport = resolve; });
      }
      if (channel === 'launcher-state') return {
        version: '1.4.2', runningInWine: wine, themes: {light: '浅色', dark: '暗色'},
        appearance: {mode: 'light', followSystem: true}, usageNotice: [], gamePagesOpen: false,
        reloadSettings: window.testReloadSettings, settings: {...settings, autoEightGates:false, flashRenderMode:'auto'}
      };
      if (channel === 'set-setting') {
        if (key === 'dailyTasks' && rejectDailyChange) {
          if (rejectDailyChange === 'after-save') settings[key] = value;
          throw new Error('Simulated daily setting failure');
        }
        if (key === 'autoEightGates') await new Promise(resolve => { finishSetting = resolve; });
        if (key === 'speedMode' && rejectModeChange) {
          rejectModeChange = false;
          const prefix = wine ? 'Uncaught Error: ' : '';
          throw new Error(prefix + "Error invoking remote method 'set-setting': Error: Simulated mode switch failure");
        }
        settings[key] = value;
        return {...settings};
      }
    }
  };
  addEventListener('load', async () => {
    const output = document.createElement('output');
    output.id = 'observed';
    document.body.append(output);
    try {
      const byId = id => document.getElementById(id);
      byId('localPanel').open = byId('assistantPanel').open = byId('preferencesPanel').open = true;
      const selects = [...document.querySelectorAll('main select')];
      const mode = byId('speedMode');
      const rate = byId('speedToggleRate');
      const feedback = byId(mode.getAttribute('aria-describedby'));
      const picker = () => byId('settingChoices');
      const sendKey = (element, key) => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      async function choose(select, value) {
        if (wine) {
          select.click();
          const name = [...select.options].find(option => option.value === value).label;
          [...picker().children].find(button => button.textContent === name).click();
        } else {
          select.value = value;
          select.dispatchEvent(new Event('change'));
        }
        await Promise.resolve();
      }
      const result = {
        version: byId('appVersion').textContent,
        collapsed: selects.every(select => !select.size) && !picker(),
        enhanced: selects.filter(select => select.getAttribute('aria-expanded') === 'false').length,
        total: selects.length,
        rate: rate.value,
        keyLabel: document.querySelector('.speed-shortcut-key').textContent,
        binding: byId('speedToggleControl').querySelector('input').value
      };
      if (wine) {
        result.choices = selects.filter(select => !select.disabled).every(select => {
          select.click();
          const menu = picker();
          const options = [...menu.querySelectorAll('[role=option]')];
          const matches = select.getAttribute('aria-expanded') === 'true'
            && menu.getAttribute('aria-label') === (select.getAttribute('aria-label') || select.labels[0].firstChild.textContent.trim())
            && options.length === select.options.length
            && options.every((button, index) => button.textContent === select.options[index].label)
            && document.activeElement === options[select.selectedIndex];
          sendKey(menu, 'Escape');
          return matches && !picker() && document.activeElement === select;
        });
        byId('theme').click();
        result.disabled = !picker();
        byId('renderWidth').closest('label').click();
        result.labelOpens = picker()?.getAttribute('aria-label') === '渲染分辨率';
        sendKey(picker(), 'Escape');
        sendKey(rate, 'ArrowDown');
        sendKey(picker(), 'Home');
        result.firstOption = document.activeElement.textContent;
        sendKey(picker(), 'End');
        result.lastOption = document.activeElement.textContent;
        result.choiceFocus = getComputedStyle(document.activeElement).outlineStyle;
        sendKey(picker(), 'Escape');
        result.cancelled = rate.value === '3.5' && !picker();
      }
      const daily = byId('dailyTasks');
      const guide = byId(daily.getAttribute('aria-describedby'));
      const correctPath = () => daily.checked === settings.dailyTasks &&
        guide.innerText.includes(daily.checked ? '游戏工具栏 → 自动日常 → 限时活动' : '游戏工具栏 → 限时活动');
      result.dailyInitial = correctPath();
      daily.click();
      await Promise.resolve();
      result.dailyChanged = settings.dailyTasks === wine && correctPath();
      rejectDailyChange = true;
      daily.click();
      await Promise.resolve();
      await Promise.resolve();
      result.dailyRejected = settings.dailyTasks === wine && correctPath();
      rejectDailyChange = 'after-save';
      daily.click();
      await Promise.resolve();
      await Promise.resolve();
      result.dailySavedBeforeFailure = settings.dailyTasks === !wine && correctPath();
      const potion = byId('recordPotionGains'), caption = potion.closest('label');
      const gates = byId('autoEightGates');
      if (wine) byId('flashRenderMode').click();
      listeners['game-pages-open'](null, true);
      result.locked = window.testReloadSettings.every(id => byId(id).disabled &&
        byId(byId(id).getAttribute('aria-describedby'))?.hidden === false) &&
        !picker() && !potion.disabled && !byId('shopAutoPurchase').disabled &&
        !byId('flashQuality').disabled && !byId('assistantPanelNote').hidden;
      caption.click();
      await Promise.resolve();
      result.potionOn = caption.control === potion && potion.checked && settings.recordPotionGains && !byId('settingsDialog').open;
      caption.querySelector('button').click();
      await Promise.resolve();
      await Promise.resolve();
      result.potionHelp = byId('settingsDialog').open && potion.checked;
      byId('settingsDialog').close();
      potion.click();
      await Promise.resolve();
      result.potionOff = !potion.checked && !settings.recordPotionGains;
      listeners['game-pages-open'](null, false);
      result.unlocked = window.testReloadSettings.every(id => !byId(id).disabled && !byId(id).hasAttribute('aria-describedby')) &&
        byId('assistantPanelNote').hidden && byId('theme').disabled;
      gates.click();
      listeners['game-pages-open'](null, true);
      listeners['game-pages-open'](null, false);
      result.saving = gates.disabled;
      listeners['game-pages-open'](null, true);
      finishSetting();
      await Promise.resolve();
      await Promise.resolve();
      result.lockedAfterSave = gates.disabled && settings.autoEightGates === true;
      listeners['game-pages-open'](null, false);
      result.readyAfterSave = !gates.disabled;
      await choose(mode, 'tab');
      result.failure = [mode.value, feedback.textContent];
      await choose(mode, 'tab');
      result.retry = [mode.value, feedback.textContent];
      await choose(rate, '2');
      await choose(byId('renderWidth'), '1600');
      await choose(byId('gameRenderDensity'), 'custom');
      result.saved = [settings.speedToggleRate, settings.renderWidth];
      result.custom = !byId('customRenderDensityForm').hidden && document.activeElement === byId('customRenderDensity');
      const share = byId('shareDiagnostics');
      const save = byId('diagnostics');
      const pendingReport = share.onclick();
      result.busy = share.disabled && save.disabled;
      finishReport({message:'已复制'});
      await pendingReport;
      result.report = !share.disabled && !save.disabled && byId('diagnosticStatus').textContent === '已复制';
      const importer = byId('importBattleStatus');
      const status = byId('battleStatusResult');
      const firstImport = importer.onclick({currentTarget: importer});
      finishStatusImport('已导入');
      await firstImport;
      result.imported = !importer.disabled && status.textContent === '已导入';
      const cancelledImport = importer.onclick({currentTarget: importer});
      result.importBusy = importer.disabled && status.textContent === '';
      finishStatusImport(null);
      await cancelledImport;
      result.importCancelled = !importer.disabled && status.textContent === '';
      output.textContent = JSON.stringify(result);
    } catch (error) { output.textContent = JSON.stringify({error: String(error.stack)}); }
  });
}

test('launcher setting choices use in-page menus on Wine and save through the original controls', {
  skip: !browser && 'Set CHROME_BIN to a Chromium-based browser to run the renderer test'
}, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-launcher-speed-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const renderer = path.join(tmp, 'renderer');
  fs.cpSync(path.join(__dirname, '../app/src/renderer'), renderer, { recursive: true });
  const home = path.join(renderer, 'launcher.html');
  fs.writeFileSync(home, fs.readFileSync(home, 'utf8').replace('<body>', '<body><script src="fixture.js"></script>'));
  const {reloadSettings} = require('../app/src/main/game-page-settings');
  fs.writeFileSync(path.join(renderer, 'fixture.js'), 'window.testReloadSettings=' + JSON.stringify(reloadSettings) +
    ';(' + launcherFixture.toString() + ')();');
  for (const wine of [false, true]) {
    const url = pathToFileURL(home);
    url.hash = wine ? 'wine' : 'windows';
    const run = spawnSync(browser, ['--headless', '--disable-gpu', '--disable-background-networking',
      '--no-first-run', '--user-data-dir=' + path.join(tmp, 'profile'), '--dump-dom', url.href],
    { encoding: 'utf8', timeout: 30000 });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr);
    const match = run.stdout.match(/<output id="observed">([^<]+)<\/output>/);
    assert.ok(match, 'Launcher fixture did not finish');
    const result = JSON.parse(match[1]);
    assert.ok(!result.error, result.error);
    assert.equal(result.busy, true);
    assert.equal(result.report, true);
    assert.equal(result.imported, true);
    assert.equal(result.importBusy, true);
    assert.equal(result.importCancelled, true);
    assert.equal(result.version, 'v1.4.2');
    assert.equal(result.collapsed, true);
    assert.equal(result.enhanced, wine ? result.total : 0);
    assert.ok(result.total >= 11);
    assert.equal(result.rate, '3.5');
    assert.equal(result.keyLabel, '快捷键');
    assert.equal(result.binding, '空格');
    if (wine) {
      assert.equal(result.choices, true);
      assert.equal(result.disabled, true);
      assert.equal(result.labelOpens, true);
      assert.equal(result.firstOption, '0.5');
      assert.equal(result.lastOption, '3.5');
      assert.equal(result.choiceFocus, 'solid');
      assert.equal(result.cancelled, true);
    }
    assert.deepEqual(result.failure, ['global', 'Simulated mode switch failure']);
    assert.deepEqual(result.retry, ['tab', '']);
    assert.deepEqual(result.saved, [2, 1600]);
    assert.equal(result.custom, true);
    assert.equal(result.dailyInitial, true);
    assert.equal(result.dailyChanged, true);
    assert.equal(result.dailyRejected, true);
    assert.equal(result.dailySavedBeforeFailure, true);
    assert.equal(result.potionOn, true);
    assert.equal(result.potionHelp, true);
    assert.equal(result.potionOff, true);
    for (const key of ['locked', 'unlocked', 'saving', 'lockedAfterSave', 'readyAfterSave']) {
      assert.equal(result[key], true, key);
    }
  }
});
