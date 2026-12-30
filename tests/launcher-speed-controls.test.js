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
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  let startupAccounts = [{value:a, label:'12区 · 主号 · 尾号5678'}, {value:b, label:'15区 · 别名 · 尾号5678'}];
  const launches = [];
  let rejectDefault = false;
  const settings = { startupAccount:a, followSystem: true, speedMode: 'global', speedToggleRate: 3.5, dailyTasks: !wine,
    renderWidth: 'auto', gameRenderDensity: 'auto', recordPotionGains: false, carnivalOdds: false, carnivalThreshold: 3.2, shortcuts: {} };
  let finishReport, finishSetting, finishStatusImport;
  const listeners = {};
  let rejectModeChange = true;
  let rejectDailyChange = false;
  window.easyIPC = {
    on(key, fn) { listeners[key] = fn; },
    send(channel, key) { if (channel === 'launch-game') launches.push(key); },
    async invoke(channel, key, value) {
      if (channel === 'import-battle-status' && arguments.length === 1) {
        return new Promise(resolve => { finishStatusImport = resolve; });
      }
      if (channel === 'share-diagnostics' && arguments.length === 1) {
        return new Promise(resolve => { finishReport = resolve; });
      }
      if (channel === 'launcher-state') return {
        startupAccounts, version: '1.4.2', runningInWine: wine, themes: {light: '浅色', dark: '暗色'},
        appearance: {mode: 'light', followSystem: true}, usageNotice: [], gamePagesOpen: false,
        reloadSettings: window.testReloadSettings, settings: {...settings, autoEightGates:false, flashRenderMode:'auto'}
      };
      if (channel === 'set-setting') {
        if (key === 'startupAccount' && rejectDefault) throw Error('账号卡已变更');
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
      const startup = byId('startupAccount'), launch = byId('launchGame');
      const hint = () => byId('launchHint').textContent;
      result.restoredAccount = startup.value === a && hint().includes('12区') &&
        !startup.hasAttribute('aria-describedby') && byId('startupAccountNote').hidden;
      result.hintColor = getComputedStyle(byId('launchHint')).color;
      launch.click();
      await choose(startup, b);
      result.switchedAccount = startup.value === b && settings.startupAccount === b && hint().includes('15区');
      launch.click();
      rejectDefault = true;
      await choose(startup, a);
      result.failedAccount = startup.value === b && hint().includes('15区') && !launch.disabled;
      rejectDefault = false;
      await choose(startup, '');
      launch.click();
      result.manualLaunch = hint().includes('支持多账号') && settings.startupAccount === '';
      await choose(startup, a);
      if (wine) startup.click();
      startupAccounts = [{value:a, label:'12区 · 新备注'}];
      await listeners['accounts-changed']();
      result.renamedAccount = hint().includes('新备注') &&
        (!wine || (!picker() && document.activeElement === startup));
      if (wine) startup.click();
      startupAccounts = [];
      settings.startupAccount = '';
      await listeners['accounts-changed']();
      result.removedAccount = startup.disabled && startup.value === '' && hint().includes('支持多账号') &&
        startup.getAttribute('aria-describedby') === 'startupAccountNote' && !byId('startupAccountNote').hidden &&
        (!wine || (!picker() && document.activeElement === launch));
      launch.click();
      result.launches = launches;
      const panel = byId('assistantPanel');
      const search = byId('assistantSearch');
      const visible = id => byId(id).getClientRects().length > 0;
      const switches = () => [...panel.querySelectorAll('input[type=checkbox]')].map(input => input.id).filter(visible);
      const category = name => panel.querySelector('.assistant-categories [value="' + name + '"]').click();
      const find = value => {
        search.value = value;
        search.dispatchEvent(new Event('input'));
        return switches();
      };
      const count = id => byId(id).closest('section').querySelector('h2 small').textContent;
      result.groups = [...panel.querySelectorAll('.assistant-group')].map(group => group.querySelectorAll('input[type=checkbox]').length);
      result.categories = ['daily', 'shop', 'battle', 'tools', 'all'].map(name => {
        category(name);
        return switches().length;
      });
      result.mail = find(' 月印 ');
      result.points = find('点券');
      category('tools');
      result.filtered = switches();
      find('月印');
      result.otherCategory = visible('assistantEmpty') && byId('assistantReset').textContent === '查看全部匹配项';
      byId('assistantReset').click();
      result.expanded = search.value === '月印' && visible('mailAssist') && switches().length === 1;
      find('不存在的功能');
      result.noMatches = visible('assistantEmpty') && !visible('assistantGuide') && switches().length === 0;
      byId('assistantReset').click();
      result.reset = !search.value && document.activeElement === search && switches().length === result.categories[4];
      result.guide = ['劫掠', '战斗回放', '铜币', '觉醒'].every(query => {
        find(query);
        return visible('assistantGuide') && !visible('assistantEmpty');
      });
      find('倍速切换键');
      result.speedGroup = visible('speedMode') && visible('speedToggleRate') && !visible('timedActivityGuide');
      find('五折券');
      result.thresholdOff = visible('carnivalOdds') && !visible('carnivalThreshold');
      byId('carnivalOdds').click();
      await Promise.resolve();
      result.thresholdOn = visible('carnivalThreshold') && count('carnivalOdds').endsWith('1/7');
      listeners['game-pages-open'](null, true);
      byId('assistantEditable').click();
      result.editThreshold = !visible('carnivalOdds') && visible('carnivalThreshold') && !byId('carnivalThreshold').disabled;
      find('');
      result.editable = switches();
      find('月印');
      result.hiddenByLock = visible('assistantEmpty') && !visible('mailAssist');
      listeners['game-pages-open'](null, false);
      result.unfiltered = !visible('assistantEditable') && visible('mailAssist') && !visible('assistantEmpty');
      find('');
      byId('carnivalOdds').click();
      await Promise.resolve();
      find('提醒阈值');
      find('');
      result.thresholdRestored = !visible('carnivalThreshold') && settings.carnivalThreshold === 3.2;
      listeners['cdn-preview-state'](null, {enabled:true});
      result.externalCount = count('wednesdayCdnPreview');
      listeners['cdn-preview-state'](null, {enabled:false});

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
      result.countAfterRejection = count('dailyTasks');
      rejectDailyChange = 'after-save';
      daily.click();
      await Promise.resolve();
      await Promise.resolve();
      result.dailySavedBeforeFailure = settings.dailyTasks === !wine && correctPath();
      const potion = byId('recordPotionGains'), caption = potion.closest('label');
      const gates = byId('autoEightGates');
      if (wine) byId('flashRenderMode').click();
      listeners['game-pages-open'](null, true);
      result.badge = getComputedStyle(gates.closest('label'), '::after').content.includes('需先关标签');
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
      result.badgeCleared = !getComputedStyle(gates.closest('label'), '::after').content.includes('需先关标签');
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

test('launcher filters, locks and Wine menus preserve the original setting controls', {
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
      '--no-first-run', '--window-size=480,740', '--user-data-dir=' + path.join(tmp, 'profile'), '--dump-dom', url.href],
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
    assert.equal(result.restoredAccount, true);
    assert.equal(result.hintColor, 'rgb(102, 107, 115)');
    assert.equal(result.switchedAccount, true);
    assert.equal(result.failedAccount, true);
    assert.equal(result.manualLaunch, true);
    assert.equal(result.renamedAccount, true);
    assert.equal(result.removedAccount, true);
    assert.deepEqual(result.launches, ['a'.repeat(64), 'b'.repeat(64), '', '']);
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
    assert.deepEqual(result.groups, [4, 7, 7, 8]);
    assert.deepEqual(result.categories, [11, 7, 3, 5, 26]);
    assert.deepEqual(result.mail, ['mailAssist']);
    assert.deepEqual(result.points, ['autoMerchantPotions', 'recordCurrencyChanges']);
    assert.deepEqual(result.filtered, ['recordCurrencyChanges']);
    assert.equal(result.editable.length, 12);
    assert.ok(result.editable.every(id => !reloadSettings.includes(id)));
    assert.equal(result.externalCount, '已开启 1/8');
    assert.equal(result.countAfterRejection, wine ? '已开启 1/4' : '已开启 0/4');
    for (const key of ['otherCategory', 'expanded', 'noMatches', 'reset', 'guide', 'speedGroup', 'thresholdOff', 'thresholdOn',
      'editThreshold', 'hiddenByLock', 'thresholdRestored', 'unfiltered', 'badge', 'badgeCleared']) {
      assert.equal(result[key], true, key);
    }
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
