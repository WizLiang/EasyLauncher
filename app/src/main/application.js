'use strict';
const { appendFileSync } = require('fs');
const path = require('path');
const { version } = require('../../package.json');
const { BrowserWindow, Menu, ipcMain, screen, Tray, shell, dialog, session, webContents, nativeTheme, globalShortcut } = require('electron');
const viewport = require('../renderer/viewport-layout');
const { runningInWine, toggleGameMaximize } = require('./wine-compat');
const BossKey = require('./boss-key');
const { GameRenderScale } = require('./game-render-scale');
const { AudioVolume } = require('./audio-volume');
const { Vault, protectWindows } = require('./vault');
const { gameLocation, normalizeUin } = require('./credentials');
const { isReturnPage } = require('./session-refresh');
const { OfficialSessions } = require('./official-sessions');
const { Accounts, confirmLegacyUpgrade } = require('./accounts');
const startupAccount = require('./startup-account');
const { resolveAccountZone } = require('./account-zones');
const { inspectAccountPartitions, clearRestoredGameSessions, clearPartitionCaches, clearSessionCache } = require('./game-partitions');
const { SpeedControl } = require('./speed');
const ForegroundScheduler = require('./foreground-scheduler');
const { FlashQuality } = require('./flash-quality');
const { PlayerVisibility } = require('./player-visibility');
const { applyMapPlayerPreference } = require('./map-player-preferences');
const { VideoCache } = require('./video-cache');
const { RequestRouter } = require('./request-router');
const shortcutKeys = require('../renderer/shortcut-keys');
const THEMES = require('./themes');
const { title: usageNoticeTitle, paragraphs: usageNotice } = require('./usage-notice');
const { checkForUpdate } = require('./update-check');
const { CdnPreviewService } = require('./cdn-preview');
const { OFFICIAL, QQGAME, attachLoginMemory } = require('./game-runtime');
const easyplusplus = require('./easyplusplus-launch');
const easyplusplusControl = require('./easyplusplus-control');

function start({ app, paths, settings, resource }) {
  const development = !app.isPackaged && process.env.EASYLAUNCHER_DEV_SESSION === '1';
  const log = require('./logger')(paths.logs);
  require('./flash-assets').configure(resource(), log);
  const battleCatalog = require('./battle-status-catalog').createCatalog(paths.root,log);
  require('./battle-unit-details-swf').setStatusCatalog(battleCatalog);
  const audioVolume = new AudioVolume(resource('native', 'easy-audio-volume.exe'), settings.get('audioVolume'), log);
  const meowQuizBank = require('./meow-quiz-bank').createMeowQuizBank(path.join(paths.root, 'meow-quiz-learned.json'), log);
  const onPotionGain = require('./potion-gain-log').createPotionGainLog(paths.root, log);
  const onMerchantPurchase = require('./merchant-purchase-log').createMerchantPurchaseLog(paths.root, log);
  const { createCombatPowerLog, characterKey } = require('./combat-power-log');
  const combatPower = createCombatPowerLog(paths.root, log);
  const currencyLog = require('./currency-gain-log');
  const currencyChanges = currencyLog.createCurrencyGainLog(paths.root, log);
  const currencyReader = currencyLog.createCurrencyLogReader(paths.root);
  const { merchantPotionPreferences } = require('./merchant-potion-preferences');
  const merchantPotions = merchantPotionPreferences(path.join(paths.root, 'merchant-potions.json'));
  // The verified native helper lives outside app.asar. The two stores keep independent keys.
  const dpapi = resource('native', 'easy-dpapi.exe');
  const protectLocal = (input, decrypt) => protectWindows(input, decrypt, dpapi);
  const copperMarket = new (require('./black-market-copper').CopperMarket)(
    require('./copper-market-preferences').copperPreferences(path.join(paths.root, 'black-market-copper.json'), protectLocal), log);
  const renderer = name => path.join(__dirname, '../renderer', name);
  const preload = path.join(__dirname, '../preload/bridge.js');
  const {diagnostics,notifyExport}=require('./diagnostics');
  const diagnostic=diagnostics();
  const exporting=new WeakSet();
  let backupWarning = '';
  let launcher = null, tray = null, trayMenu = null, accounts, speed, scheduler, videoCache, requestRouter;
  function publishAudioSetting(key, value) {
    if (key === 'audioVolume') {
      audioVolume.setVolume(value);
      broadcast('audio-volume-update', value);
    } else if (key === 'muted') {
      broadcast('mute-update', value);
    }
  }
  const games = new Set();
  const guests = new Map();
  const { reloadSettings, hasGameTabs, checkSettingChange } = require('./game-page-settings');
  function syncPageSettings() {
    if (launcher && !launcher.isDestroyed() && !launcher.webContents.isDestroyed()) {
      launcher.webContents.send('game-pages-open', hasGameTabs(guests));
    }
  }
  const selectedGuests = new Map();
  const visibleGuests = new WeakMap();
  const tabThrottle = require('./tab-throttle').createTabThrottle();
  const loginContexts = new WeakMap();
  const confirmedEntries = new WeakMap();
  const hostGeneration = new WeakMap();
  let recorder;
  const {activityLog}=require('./activity-log');
  const rounds=new (require('./activity-round').ActivityRounds)(path.join(paths.root,'activity-taps.json'));
  function getRecorder(){
    return recorder || (recorder=require('./operation-recorder')(paths.root,
      item=>activeGuest()===item.id,()=>broadcast('operation-recording-changed')));
  }
  let updateCheck, updateShown = false;
  const activeGuest = () => {
    for(const win of games)if(!win.isDestroyed() && win.isFocused() && win.isVisible() && !win.isMinimized())return selectedGuests.get(win);
    return null;
  };
  const power = require('./power-monitor').foregroundPower(() => settings.get('recordWeeklyPower') ? activeGuest() : null);
  const currency = require('./currency-monitor').foregroundCurrency(() => settings.get('recordCurrencyChanges') ? activeGuest() : null);
  const awakening = require('./ninja-awakening').createAwakeningService(
    (win, guest) => !win.isDestroyed() && activeGuest() === guest.id && visibleGuests.get(win) === guest.id,
    win => {
      const [width, height] = win.getContentSize();
      const chrome = viewport.chrome(easyplusplus.usesLayout(win), win.isFullScreen());
      return { width: width - chrome.left - chrome.right, height: height - chrome.top - chrome.bottom };
    });
  const qualityControllers = new Map();
  const renderScales = new Map();
  const visibilityControllers = new Map();
  const fpsWindows = new WeakSet();
  const fpsGuests = new WeakMap();
  function syncFpsMonitor(win) {
    if (win.isDestroyed()) return;
    const previous = fpsGuests.get(win);
    const id = fpsWindows.has(win) && win.isVisible() && !win.isMinimized() ? visibleGuests.get(win) : null;
    const next = id && [...(guests.get(win) || [])].find(guest => guest.id === id);
    if (previous === (next || undefined)) return;
    if (previous) visibilityControllers.get(previous)?.setFpsVisible(false);
    fpsGuests.delete(win);
    if (next) {
      fpsGuests.set(win, next);
      visibilityControllers.get(next)?.setFpsVisible(true);
    }
    win.webContents.send('game-fps', next?.id, null);
  }
  const replayStore=new (require('./battle-replays').BattleReplays)(path.join(paths.root,'replays'),()=>broadcast('battle-replays-changed'));
  const activities=new (require('./timed-activities').Activities)(path.join(paths.root,'timed-activities.json'),()=>settings.get('autoFairyActivity'));
  const cdnPreview = new CdnPreviewService({
    stateFile: path.join(paths.root, 'cdn-preview.json'),
    enabled: settings.get('wednesdayCdnPreview'),
    log
  });
  let previewWindow = null;
  const loadRecovery = require('./role-load-recovery').roleLoadRecovery(version => cdnPreview.observeLiveVersion(version));
  cdnPreview.on('state-changed', snap => { if (!quitting) broadcast('cdn-preview-state', snap); });
  cdnPreview.on('notify', payload => {
    if (quitting) return;
    if (previewWindow && !previewWindow.isDestroyed() && previewWindow.isVisible() && previewWindow.isFocused()) {
      cdnPreview.markRead();
      return;
    }
    broadcast('cdn-preview-notify', payload);
  });
  function openPreviewWindow() {
    if (quitting) return null;
    if (previewWindow && !previewWindow.isDestroyed()) {
      if (previewWindow.isMinimized()) previewWindow.restore();
      previewWindow.show();
      previewWindow.focus();
      cdnPreview.markRead();
      return previewWindow;
    }
    const win = makeWindow({ width: 780, height: 640, minWidth: 580, minHeight: 460, show: false });
    previewWindow = win;
    win.once('closed', () => { if (previewWindow === win) previewWindow = null; });
    win.loadFile(renderer('preview-dialog.html')).then(() => {
      if (!quitting && !win.isDestroyed()) {
        win.show();
        win.focus();
        cdnPreview.markRead();
      }
    }).catch(error => {
      log('周三更新前瞻窗口加载失败：' + error.message);
      if (previewWindow === win) previewWindow = null;
      if (!win.isDestroyed()) win.destroy();
    });
    return win;
  }
  let dailyPlans;
  let shopPlans;
  let mapPlayersToggle = Promise.resolve();
  function syncMapPlayers(controller) {
    const previous = controller.mapPlayersWork || Promise.resolve();
    const work = previous.catch(() => {}).then(async () => {
      if (!controller.hasAuthenticatedPlayer()) return;
      const enabled = settings.get('isolateMapPlayers');
      const hidden = enabled && settings.get('mapPlayersHidden');
      await applyMapPlayerPreference(controller, hidden, true);
    });
    controller.mapPlayersWork = work;
    work.catch(error => log('屏蔽其他玩家：' + error.message));
  }
  let officialSessions, homeLaunch;
  const closeGuard = require('./game-close-guard').createGameCloseGuard({
    enabled:() => settings.get('confirmGameClose'),
    app, dialog, guests, plans:win => officialSessions?.plans.get(win), quitting:() => quitting
  });
  let upgradeState, partitionLayout;
  const forwardedEscape = new Set();
  const escortWatchFocus = new WeakSet();
  const escortSearch = new (require('./escort-search').EscortSearch)();
  const hosts = new Set();
  const systemIcons=new (require('./system-icons').SystemIcons)(nativeTheme,resource);
  app.once('will-quit',()=>systemIcons.dispose());
  const boss = new BossKey(globalShortcut,()=>hosts,()=>BrowserWindow.getFocusedWindow(),()=>{if(trayMenu)trayMenu.hide();});
  let bossError = '';
  const themeId = () => settings.get('followSystem') ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : settings.get('theme');
  const colors = () => {
    const mode = themeId(), t = THEMES[mode];
    return { bg1: t.toolbarBg1, bg2: t.toolbarBg2, border: t.toolbarBorder, text: t.text, sub: t.sub,
      btnBg: t.toolbarBtn, btnHover: t.hover, btnBorder: t.toolbarBtnBorder, separator: t.toolbarSep, accent: t.accent,
      accentHover:t.accentHover, selection:t.selection, selectionHover:t.selectionHover, online:t.online, switchOff:t.switchOff, panel:t.panel, surface:t.bg,
      gradient: t.bg, mode, scheme: t.scheme, onAccent: t.onAccent, followSystem: settings.get('followSystem') };
  };
  const broadcast = (channel, ...args) => hosts.forEach(w => { if (!w.isDestroyed()) w.webContents.send(channel, ...args); });
  function sendSpeeds() {
    if(!speed)return;
    for(const win of games)if(!win.isDestroyed())win.webContents.send('speed-update',{
      mode:speed.mode,rate:speed.rate,tabs:Object.fromEntries([...(guests.get(win)||[])].map(guest=>[guest.id,speed.getRate(guest.id)]))
    });
  }
  function speedGuest(event,id) {
    if(speed.mode==='global')return undefined;
    const win=BrowserWindow.fromWebContents(event.sender);
    const guest=[...(guests.get(win)||[])].find(guest=>guest.id===id && !guest.isDestroyed());
    if(!guest)throw new Error('请先选择一个已打开的游戏标签');
    return guest.id;
  }
  const updateTheme = () => { for (const win of hosts) if (!win.isDestroyed()) win.setBackgroundColor(THEMES[themeId()].winBg); broadcast('theme-update', colors()); if (trayMenu) trayMenu.refresh(); };
  nativeTheme.on('updated', updateTheme);
  app.once('will-quit', () => nativeTheme.removeListener('updated', updateTheme));
  app.once('will-quit', () => clearTimeout(officialSessions?.retry));
  const publishCards = () => easyplusplusControl.publish(paths.root, easyplusplusControl.catalog(accounts));
  const changed = () => {
    const key = settings.get('startupAccount');
    if (key && !startupAccount.selected(accounts.items, key)) {
      try { settings.set('startupAccount', ''); } catch { log('清除已失效的默认启动账号失败'); }
    }
    try { publishCards(); } catch (_) { log('刷新账号目录失败'); }
    broadcast('accounts-changed');
  };
  function trusted(event) { return hosts.has(BrowserWindow.fromWebContents(event.sender)); }
  function failure(event, error) {
    diagnostic.record('ui');
    log('界面操作失败');
    if (!event.sender.isDestroyed()) event.sender.send('operation-error', error.message || '操作失败');
  }
  function on(channel, handler) {
    ipcMain.on(channel, (event, ...args) => {
      if (!trusted(event)) return;
      Promise.resolve().then(() => handler(event, ...args)).catch(error => failure(event, error));
    });
  }
  function handle(channel, handler) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event)) throw new Error('不允许此窗口执行操作');
      return handler(event, ...args);
    });
  }
  function makeWindow(options) {
    const { game, ...windowOptions } = options;
    const win = new BrowserWindow({ title: 'EasyLauncher', frame: false, show: false,
      icon: systemIcons.path(), backgroundColor: THEMES[themeId()].winBg,
      ...windowOptions, webPreferences: { preload, nodeIntegration: false, contextIsolation: true,
        enableRemoteModule: false, webviewTag: !!game, backgroundThrottling: false } });
    hosts.add(win);
    systemIcons.addWindow(win);
    win.setMenu(null);
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.on('new-window', e => e.preventDefault());
    if (game) win.once('ready-to-show', () => win.show());
    win.once('closed', () => hosts.delete(win));
    win.webContents.on('render-process-gone', () => {
      hostGeneration.set(win, (hostGeneration.get(win) || 0) + 1);
      officialSessions?.cancel(win);
      log('界面渲染进程已退出');
    });
    return win;
  }
  function showLauncher() {
    if (quitting) return null;
    if (launcher && !launcher.isDestroyed()) { if (launcher.isMinimized()) launcher.restore(); launcher.show(); launcher.focus(); return launcher; }
    launcher = makeWindow({ width: 480, height: 740, minWidth: 480, minHeight: 600, show: true });
    const window = launcher;
    window.loadFile(renderer('launcher.html')).then(() => {
      if (!quitting && !window.isDestroyed()) {
        window.show();
        window.focus();
      }
    }).catch(error => log('启动器窗口加载失败：' + error.message));
    launcher.once('closed', () => { launcher = null; });
    return launcher;
  }
  function shortcuts(wc, win) {
    if (wc === win.webContents) wc.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace) escortWatchFocus.delete(wc);
    });
    wc.on('before-input-event', (event, input) => {
      // The launcher needs Space and other configured keys for text, checkboxes and buttons.
      if (escortWatchFocus.has(wc)) return;
      if (forwardedEscape.has(wc.id) && input.key.toLowerCase() === 'escape') return;
      const action = shortcutKeys.match(input, settings.get('shortcuts'));
      if(action==='boss-key')return; // The registered global handler also runs while every window is hidden.
      if (action && !win.isDestroyed()) { event.preventDefault(); win.webContents.send('shortcut', action); }
    });
  }
  function updateRenderConfig() {
    const renderWidth = settings.get('renderWidth');
    for (const [win, contents] of guests) {
      if (win.isDestroyed()) continue;
      const easyPlusPlusMode = easyplusplus.usesLayout(win);
      for (const guest of contents) renderScales.get(guest)?.setAdaptive(easyPlusPlusMode || renderWidth === 'auto');
      win.webContents.send('render-config-update', { renderWidth, easyPlusPlusMode });
    }
    if (launcher && !launcher.isDestroyed()) launcher.webContents.send('render-config-update', { renderWidth });
  }
  let clearing=false, launching=false;
  function showCopperSettings(win, id, contextId) {
    const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
    const controller = visibilityControllers.get(guest);
    const selected = () => games.has(win) && !win.isDestroyed() && win.isFocused() &&
      selectedGuests.get(win) === id && visibleGuests.get(win) === id &&
      Number.isInteger(contextId) && controller?.readyContexts.size === 1 &&
      controller.readyContexts.has(contextId) && controller.officialGameContexts.has(contextId);
    return copperMarket.configure(controller, selected, options => dialog.showMessageBox(win, options), contextId);
  }

  function createGame(startupKey = '', dedicatedLayout = false) {
    if(clearing)throw Error('正在清理缓存，请稍后启动游戏');
    audioVolume.start();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
    const url = settings.get('gameEntry') === 'qqgame' ? QQGAME : OFFICIAL;
    const chrome=viewport.chrome(dedicatedLayout);
    const extraHeight=chrome.top+chrome.bottom,extraWidth=chrome.left+chrome.right;
    const width=Math.min(1440,Math.floor(area.width*.95),Math.floor((area.height*.95-extraHeight)*16/9)+extraWidth);
    const win = makeWindow({ width, height:Math.round((width-extraWidth)*9/16)+extraHeight, minWidth:640, minHeight:dedicatedLayout?404:360+extraHeight, game:true });
    games.add(win); guests.set(win, new Set());
    closeGuard.protect(win);
    shortcuts(win.webContents, win);
    win.once('closed', () => officialSessions.cancel(win));
    win.webContents.on('will-attach-webview', (event, preferences, params) => {
      if (!officialSessions.authorize(win, params.partition, params.src)) { event.preventDefault(); return; }
      preferences.nodeIntegration = false; preferences.nodeIntegrationInSubFrames = false;
      preferences.enableRemoteModule = false; preferences.sandbox = false;
      // Flash preloads patch the main world before the game's embed is constructed. No Node APIs are exposed.
      preferences.contextIsolation = false;
      preferences.preload = path.join(__dirname, '../preload/flash-quality.js');
      const size=win.getContentSize();
      const dedicated = easyplusplus.usesLayout(win);
      const chrome=viewport.chrome(dedicated,win.isFullScreen());
      preferences.zoomFactor=viewport.target(size[0]-chrome.left-chrome.right,size[1]-chrome.top-chrome.bottom,
        dedicated?'auto':settings.get('renderWidth')).zoom;
    });
    win.webContents.on('did-attach-webview', (_event, guest) => {
      let roleActive = false, stopPower = null, stopCurrency = null, ticketRefreshTimer = null;
      const clearTicketRefresh = () => {
        if (ticketRefreshTimer) { clearTimeout(ticketRefreshTimer); ticketRefreshTimer = null; }
      };
      guest.once('destroyed', () => { clearTicketRefresh(); stopPower?.(); stopCurrency?.(); });
      function resetRole() {
        if (loginContext.revoked && !win.isDestroyed() && !guest.isDestroyed()) {
          win.webContents.send('game-authenticated', guest.id, null, true);
        }
        if (!roleActive) {
          if (!loginContext.revoked && loginContext.unverified.has(guest) && !win.isDestroyed() && !guest.isDestroyed())
            win.webContents.send('game-authenticated', guest.id, null, false, true);
          return;
        }
        escortSearch.cancel(visibilityControllers.get(guest));
        rounds.cancel(guest,'角色已重置，活动已停止');
        roleActive = false;
        clearTicketRefresh();
        stopPower?.();
        stopPower = null;
        stopCurrency?.();
        stopCurrency = null;
        const controller = visibilityControllers.get(guest);
        if (controller) {
          activities.release(controller);
          copperMarket.release(controller);
          controller.resetRole();
          controller.dailyProfileReady = controller.dailyQueue.unbindProfile();
          controller.dailyProfileReady.catch(() => log('停止旧角色的日常队列失败'));
        }
        if (!loginContext.revoked && !win.isDestroyed() && !guest.isDestroyed()) win.webContents.send('game-authenticated', guest.id, null, false, loginContext.unverified.has(guest));
      }
      let fallback;
      const loginContext = officialSessions.attach(win, guest.session, resetRole, entry => {
        fallback = require('./game-runtime').loginFallback(entry);
      });
      if (!loginContext) { guest.destroy(); return; }
      loginContexts.set(guest, loginContext);
      const flash=diagnostic.attachFlash(guest);
      const loadStep = loadRecovery.attach(guest, reason => {
        flash.step(reason);
        log('游戏资源加载异常（' + reason + '）');
      });
      let trackingReentry=Boolean(loginContext.returnFrom);
      if (trackingReentry) flash.step('reentryStarted');
      const set = guests.get(win); set.add(guest);
      syncPageSettings();
      guest.setAudioMuted(true);
      const pageHost = url => {
        try { return new URL(url).hostname || '无主机名'; } catch (_) { return '无主机名'; }
      };
      guest.on('did-start-navigation', (_event, url, inPage, isMainFrame) => {
        if (isMainFrame && !inPage && !isReturnPage(url)) {
          const previous = confirmedEntries.get(guest);
          if (previous?.offered && !win.isDestroyed()) {
            previous.offered = false;
            win.webContents.send('reentry-offer', guest.id, null);
          }
          if (!gameLocation(url)) confirmedEntries.delete(guest);
        }
        if (isMainFrame && !inPage && loginContext.remembered &&
            (loginContext.verifyingLegacy || !(loginContext.qq && gameLocation(url)?.zone === loginContext.zone))) {
          if (!officialSessions.markUnverified(loginContext, guest)) guest.stop();
        }
        if (isMainFrame && !inPage) log(`游戏标签 ${guest.id}：开始加载 ${pageHost(url)}`);
      });
      guest.on('did-navigate', (_event, url) => {
        const trust=visibilityControllers.get(guest)?.trusteeship;
        trust?.resetPage();
        if (!isReturnPage(url) && !gameLocation(url)) confirmedEntries.delete(guest);
        const previous = confirmedEntries.get(guest);
        if (previous && !previous.offered && isReturnPage(url) && loginContext.confirmed && !loginContext.revoked && !win.isDestroyed() &&
            loginContext.unverified.has(guest) && loginContext.unverified.size === 1 && loginContext.uses === 1) {
          const card = accounts.findZone(previous.qq, previous.zone);
          if (card && card.heldPartition === loginContext.partition) {
            previous.offered = true;
            flash.step('returnedHome');
            win.webContents.send('reentry-offer', guest.id, card.id);
            log('角色重进：已返回官网，等待用户选择');
          }
        }
        if (!fallback || loginContext.revoked || guest.isDestroyed()) return;
        const entry = fallback(url);
        if (entry && officialSessions.handleLoginReturn(loginContext, guest) &&
            !loginContext.revoked && !guest.isDestroyed()) {
          guest.loadURL(entry).catch(() => log('返回官方登录入口失败'));
        }
      });
      guest.on('did-frame-navigate', (_event, url, status, _text, isMainFrame) => {
        if (isMainFrame) log(`游戏标签 ${guest.id}：已收到网页 ${pageHost(url)}（HTTP ${status}）`);
      });
      guest.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
        if (isMainFrame && code !== -3) {
          loadStep('failed');
          flash.step('failed');
          if ([-7,-21,-101,-102,-105,-106,-118].includes(code)) flash.step('networkError');
          diagnostic.record('load',code);
          if (!roleActive && !loginContext.revoked) diagnostic.loginStep('failed');
        }
        if (code === -3) return;
        log(`游戏标签 ${guest.id}：${isMainFrame ? '主页面' : '内嵌页面'}加载失败 ${pageHost(url)} ${description} (${code})`);
      });
      requestRouter.attach(guest.session);
      guest.once('destroyed', () => {
        escortSearch.cancel(visibilityControllers.get(guest));
        set.delete(guest);
        syncPageSettings();
        if (loginContext.unverified.has(guest)) log('角色会话：关闭时尚未确认，暂停复用');
        officialSessions.release(loginContext, resetRole, guest);
        if (selectedGuests.get(win) === guest.id) selectedGuests.delete(win);
        if (fpsGuests.get(win) === guest) syncFpsMonitor(win);
        scheduler?.schedule();
      });
      guest.on('will-navigate', (event, next) => { if (!/^https?:\/\//i.test(next)) event.preventDefault(); });
      shortcuts(guest, win);
      speed.track(guest);
      const scheduleActiveFlash = () => {
        if (activeGuest() === guest.id) scheduler?.schedule();
      };
      guest.on('plugin-crashed',()=>{loadStep('pluginCrash');flash.step('pluginCrash');
        const q=visibilityControllers.get(guest)?.dailyQueue;
        const owner=q?.priority?.owner;
        diagnostic.record('plugin',undefined,owner?(owner.label==='组织通灵兽'?'beast':owner.label==='押镖'?'escort':'timed'):
          q?.services.trusteeship?.active?'trust':q?.active?'daily':'idle');
      });
      guest.on('did-frame-finish-load', scheduleActiveFlash);
      const reportCrash=kind=>{
        if(guest.isDestroyed() || win.isDestroyed())return;
        const queue=visibilityControllers.get(guest)?.dailyQueue;
        const trust=queue?.services?.trusteeship;
        if(kind==='plugin' && trust?.protectCrash) kind='trust-plugin';
        rounds.cancel(guest,'游戏组件已退出，已停止活动，请刷新后核对剩余次数');
        if(queue?.active)queue.interrupted().catch(()=>log('异常退出后停止队列失败'));
        win.webContents.send('guest-crash',guest.id,kind);
      };
      guest.on('plugin-crashed',()=>{
        log('游戏标签 '+guest.id+'：插件崩溃，已通知恢复栏');
        scheduleActiveFlash();reportCrash('plugin');
      });
      guest.on('render-process-gone',(_event,details)=>{
        if(details.reason!=='clean-exit'){
          loadStep('rendererExit');
          flash.step('rendererExit');
          diagnostic.record('renderer',details.exitCode);
          reportCrash('renderer');
        }
      });
      qualityControllers.set(guest, new FlashQuality(guest, settings.display('flashQuality'), log, settings.get('flashRenderMode')));
      renderScales.set(guest,new GameRenderScale(guest,log,easyplusplus.usesLayout(win)||settings.get('renderWidth')==='auto',settings.get('gameRenderDensity')));
      guest.once('destroyed',()=>renderScales.delete(guest));
      visibilityControllers.set(guest, new PlayerVisibility(guest, log, {
        waitForLogin: true,
        onPotionGain: payload => { if (settings.get('recordPotionGains')) onPotionGain(payload); },
        potionLoggingEnabled: () => settings.get('recordPotionGains'),
        onMerchantPurchase,
        carnival: settings.get('carnivalOdds') ? {
          threshold: () => settings.get('carnivalThreshold'),
          send: data => {
            if ((!data || roleActive) && !guest.isDestroyed() && !win.isDestroyed() && !win.webContents.isDestroyed())
              win.webContents.send('carnival-reminder',guest.id,data);
          }
        } : null,
        shopEnabled: () => settings.get('shopAutoPurchase'),
        replayEnabled: () => settings.get('battleReplayCapture'),
        onShopVisibility: open => { if (!win.isDestroyed()) win.webContents.send('shop-visibility-changed', guest.id, open); },
        fragmentDetailsEnabled: () => settings.get('fragmentDetails'),
        skillTooltipScrollEnabled: () => settings.get('skillTooltipScroll'),
        combatChangeDetailsEnabled: () => settings.get('combatChangeDetails'),
        breakAttrsEnabled: () => settings.get('assistLevels'),
        combatPowerKey: (uin, url) => {
          if (loginContext.revoked || !loginContext.qq || !loginContext.zone) return '';
          const verified = characterKey(loginContext.qq, 'https://game.huoying.qq.com/main.html?sServerID=' + loginContext.zone);
          return characterKey(uin, url) === verified ? verified : '';
        },
        onCombatPowerGain: (key, event) => {
          if (loginContext.revoked || !loginContext.qq || !loginContext.zone) return;
          const verified = characterKey(loginContext.qq, 'https://game.huoying.qq.com/main.html?sServerID=' + loginContext.zone);
          if (key === verified) combatPower.record(key, event);
        },
        gameFrameRate: () => settings.display('gameFrameRate'),
        onFps: fps => { if (!win.isDestroyed() && fpsGuests.get(win) === guest) win.webContents.send('game-fps', guest.id, fps); },
        fairyActivityEnabled: () => false,
        onlineGiftsEnabled: () => settings.get('autoOnlineGifts'),
        festivalGiftsEnabled: () => settings.get('autoFestivalGifts'),
        merchantPurchasesEnabled: () => settings.get('autoMerchantPotions'),
        meowQuizChanged: state => {
          tabThrottle.quiz(guest, state.active);
          if (!win.isDestroyed() && !guest.isDestroyed()) win.webContents.send('meow-quiz-changed', guest.id, state);
        },
        meowQuizBank: meowQuizBank.forRun,
        meowQuizRecord: detail => {
          const learned = detail.type === 'answer' && meowQuizBank.learn(detail.learnKey, detail.answer);
          try {
            const time = new Date().toISOString();
            appendFileSync(path.join(paths.logs, 'meow-quiz-' + time.slice(0, 10) + '.jsonl'),
              JSON.stringify({ time, tabId: guest.id, ...detail, ...(learned ? { learned } : {}) }) + '\n', 'utf8');
          } catch (_) { log('喵问答辅助：写入题目记录失败'); }
        },
        resource: { enabled: key => settings.get(key), diagnostics:flash }
      }));
      const replayController=visibilityControllers.get(guest);
      replayController.copperSettings = (contextId, action) => {
        if (action === 'show') return copperMarket.syncChoice(replayController, contextId);
        if (action === 'configure' && !win.isDestroyed() && !guest.isDestroyed() && activeGuest() === guest.id &&
            visibleGuests.get(win) === guest.id) {
          showCopperSettings(win, guest.id, contextId).catch(() => log('黑市铜币购买：当前角色已变化，未修改设置'));
        }
      };
      replayController.dailyQueue.recordFailure=diagnostic.record;
      const reportActivity=label=>message=>{
        if(roleActive && !guest.isDestroyed() && !win.isDestroyed())
          activityLog(replayController.dailyQueue,log,guest.id,label,message);
      };
      replayController.dailyQueue.onIncomplete=reportActivity('日常');
      replayController.trusteeship.onFailure=reportActivity('托管');
      replayController.battleReplays=new (require('./battle-replay-capture').BattleReplayCapture)(replayController,replayStore,()=>settings.get('battleReplayCapture'),log);
      guest.once('destroyed', () => qualityControllers.delete(guest));
      guest.once('destroyed', () => {rounds.cancel(guest);activities.release(replayController);copperMarket.release(replayController);visibilityControllers.delete(guest);});
      const cookieEvents = loginContext.remembered && !loginContext.legacyBrowser &&
        !loginContext.switchingZone && guest.session?.cookies;
      if (cookieEvents?.on) {
        const onCookieChanged = (_event, cookie) => {
          if (!roleActive || loginContext.revoked || loginContext.unverified.size || !loginContext.qq) return;
          if (!cookie || !/(^|\.)qq\.com$/i.test(String(cookie.domain || '').replace(/^\./, ''))) return;
          clearTicketRefresh();
          ticketRefreshTimer = setTimeout(() => {
            ticketRefreshTimer = null;
            if (roleActive && !guest.isDestroyed() && !loginContext.revoked && !loginContext.unverified.size && loginContext.qq) {
              officialSessions.captureTicket(loginContext, guest.session, loginContext.qq);
            }
          }, 1500);
          ticketRefreshTimer.unref?.();
        };
        require('./guest-listeners').listenUntilDestroyed(guest, cookieEvents, 'changed', onCookieChanged);
      }
      attachLoginMemory(guest, (qq, zone, name, matched, route) => {
        const source = loginContext.returnFrom;
        const oldGuest = source && [...source.unverified][0];
        const confirmed = officialSessions.confirm(loginContext, qq, zone, name, () => {
          confirmedEntries.set(guest, { qq, zone, route });
          matched();
        }, guest, route);
        // Only close the original return page after the replacement binding has committed.
        const previous = oldGuest && confirmedEntries.get(oldGuest);
        if (confirmed && source?.revoked && !loginContext.returnFrom && !win.isDestroyed() &&
            oldGuest && !oldGuest.isDestroyed() && previous?.qq === qq && previous.zone === zone &&
            isReturnPage(oldGuest.getURL())) {
          const complete = () => {
            if (!win.isDestroyed() && !oldGuest.isDestroyed() && !guest.isDestroyed() &&
                !loginContext.revoked && roleActive && confirmedEntries.get(oldGuest) === previous &&
                isReturnPage(oldGuest.getURL()) && !oldGuest.isLoadingMainFrame())
              win.webContents.send('reentry-complete', oldGuest.id, guest.id);
          };
          if (oldGuest.isLoadingMainFrame()) oldGuest.once('did-stop-loading', complete);
          else complete();
        }
        return confirmed;
      }, log, {
        confirmLogin: () => { const controller = visibilityControllers.get(guest); return !!controller && !loginContext.revoked && controller.hasPlayerModel(); },
        probePlayer: () => {
          if (!loginContext.revoked && !replayController.hasPlayerModel() && !replayController.busy)
            replayController.scheduleCheck(0);
        },
        onLoginIssue: diagnostic.record,
        onLoginStep: step=>{
          flash.step(step);
          diagnostic.loginStep(step);
          const offer = loadStep(step);
          if (['loadSlow','loadTimeout','timeout','player'].includes(step) && !loginContext.revoked &&
              !win.isDestroyed() && !win.webContents.isDestroyed() && !guest.isDestroyed())
            win.webContents.send('role-load-notice',guest.id,step,offer);
        },
        requirePrimaryIdentity: loginContext.legacyBrowser || loginContext.sameAccount,
        onLoginSaved: () => {
          if (loginContext.remembered && !loginContext.switchingZone && !loginContext.revoked && loginContext.qq) {
            officialSessions.captureTicket(loginContext, guest.session, loginContext.qq);
          }
        },
        onRoleReset: () => {
          if (roleActive) log(loginContext.unverified.has(guest) ?
            '角色会话：等待重新确认' : '角色会话：游戏内页重置');
          resetRole();
        },
        onAuthenticated: (qq, zoneId) => {
          fallback = null;
          roleActive = true;
          flash.step('confirmed');
          if (trackingReentry) {
            flash.step('reentryConfirmed');
            trackingReentry=false;
          }
          log('角色会话：已确认角色');
          const card = accounts.findZone(qq, zoneId);
          const controller=visibilityControllers.get(guest);
          controller?.carnival?.bindRole(card?.id);
          if(controller){
            if (settings.get('isolateMapPlayers')) syncMapPlayers(controller);
            if (settings.get('autoMerchantPotions')) {
              const key = qq + ':' + zoneId;
              try { controller.bindMerchantPreference(qq, zoneId, merchantPotions.get(key), enabled => merchantPotions.set(key, enabled)); }
              catch (_) { log('商人体力药水：读取角色勾选状态失败'); }
            }
            // Flash automation belongs to a verified role and guest, not the visible tab.
            const live=()=>roleActive&&!loginContext.revoked&&!loginContext.unverified.size&&
              loginContext.qq===qq&&loginContext.zone===zoneId&&!guest.isDestroyed()&&!win.isDestroyed()&&
              guests.get(win)?.has(guest)&&visibilityControllers.get(guest)===controller&&controller.hasAuthenticatedPlayer()&&
              require('./ninja-awakening').officialGuest(guest);
            activities.bind(controller,qq+':'+zoneId,(token,retry=false)=>{
              if(!live())return;
              return runActivity(win,guest.id,{kind:'beast',action:'auto',token},!retry);
            },notice=>{
              // Gvg already writes the result to the file log.
              if(notice?.message&&live())controller.dailyQueue.add(notice.message);
            },()=>rounds.jobs.has(guest),{
              fox:(token,retreat,manual)=>live()&&runActivity(win,guest.id,{kind:'fox',action:'auto',token,retreat},true,false,manual),
              roleLabel:[zoneId+'区',card?.windowName?.trim()].filter(Boolean).join(' · '),
              plans:{readProfile:key=>{
                dailyPlans=dailyPlans || new (require('./daily-plans').DailyPlans)(path.join(paths.root,'daily-plans.json'));
                return dailyPlans.readProfile(key);
              }},ui:require('./priority-scene').sceneUI(controller,live),
              allowDaily:()=>settings.get('dailyTasks')&&live(),foreground:live,live:()=>live()&&!rounds.jobs.has(guest)&&!controller.meowQuiz.state().active
            });
            controller.confirmLogin();
            copperMarket.bind(controller, qq, zoneId, live, card?.windowName);
            stopPower?.();
            stopPower = power.bind({
              guest, controller,
              eligible: () => roleActive && !loginContext.revoked && !loginContext.unverified.size &&
                loginContext.qq === qq && loginContext.zone === zoneId && settings.get('recordWeeklyPower') &&
                !guest.isDestroyed() && !win.isDestroyed() && activeGuest() === guest.id &&
                visibleGuests.get(win) === guest.id && controller.hasAuthenticatedPlayer() &&
                require('./ninja-awakening').officialGuest(guest),
              save(value, week) {
                const role = accounts.findZone(qq, zoneId);
                if (role && accounts.recordPower(role.id, zoneId, value, week)) broadcast('accounts-changed');
              }
            });
            stopCurrency?.();
            stopCurrency = currency.bind({
              guest, controller, roleKey: qq + ':' + zoneId,
              eligible: () => roleActive && !loginContext.revoked && !loginContext.unverified.size &&
                loginContext.qq === qq && loginContext.zone === zoneId && settings.get('recordCurrencyChanges') &&
                !guest.isDestroyed() && !win.isDestroyed() && activeGuest() === guest.id &&
                visibleGuests.get(win) === guest.id && controller.hasAuthenticatedPlayer() &&
                require('./ninja-awakening').officialGuest(guest),
              onError: () => log('货币日报：余额采样失败，将自动重试'),
              onChange: (key, change) => currencyChanges.record(key, change),
              onRecorded: () => broadcast('currency-log-changed')
            });
            controller.dailyProfileReady=(async()=>{
              dailyPlans=dailyPlans || new (require('./daily-plans').DailyPlans)(path.join(paths.root,'daily-plans.json'));
              return controller.dailyQueue.bindProfile(dailyPlans,dailyPlans.key(qq,zoneId));
            })();
            controller.dailyProfileReady.catch(error=>log('自动日常配置加载失败：'+error.message));
          }
          if (!win.isDestroyed()) win.webContents.send('game-authenticated', guest.id, { qq, zoneId, windowName: card?.windowName });
        }
      });
      let cleanupReported = false;
      guest.on('console-message', (_event, _level, message) => {
        if (cleanupReported || message !== 'EasyLauncher:effect-cleanup-failed') return;
        cleanupReported = true;
        flash.step('cleanupError');
        log('战斗特效清理失败，继续执行游戏原生清理（每个标签仅记录一次）');
      });
      guest.on('render-process-gone', (_event, details) => {
        log(`游戏标签 ${guest.id}：渲染进程退出 ${details.reason} (${details.exitCode})`);
        scheduleActiveFlash();
      });
    });
    win.webContents.once('did-finish-load', () => {
      // Resolve again in case the chosen card was deleted or replaced during startup.
      const initial = startupKey === settings.get('startupAccount') && startupAccount.selected(accounts.items, startupKey);
      const account = initial ? officialSessions.cardForWindow(accounts.pick(initial.id), guests.get(win)) : null;
      if (startupKey && (!account || account.pending)) homeLaunch.release(win);
      win.webContents.send('game-info', { game: { name: 'EasyLauncher', url }, development, accounts: accounts.all(), groups: accounts.groups, account:account && !account.pending ? account : null,
        flashQuality: settings.display('flashQuality'), renderWidth:settings.get('renderWidth'), easyPlusPlusMode:easyplusplus.usesLayout(win), tabDisplayMode: settings.get('tabDisplayMode'), shortcuts: settings.get('shortcuts'), operationRecording: settings.get('operationRecording'), dailyTasks: settings.get('dailyTasks'), meowQuizAssist: settings.get('meowQuizAssist'), shopAutoPurchase: settings.get('shopAutoPurchase'), runningInWine, isolateMapPlayers: settings.get('isolateMapPlayers') });
      win.webContents.send('theme-update', colors());
      sendSpeeds();
      win.webContents.send('foreground-audio', settings.get('foregroundAudioOnly'));
      win.webContents.send('mute-update', settings.get('muted'));
      win.webContents.send('audio-volume-update', settings.get('audioVolume'));
    });
    let repaintTimer;
    const repaint = () => {
      if (win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
      win.webContents.invalidate();
      const guest = [...(guests.get(win) || [])].find(guest => guest.id === visibleGuests.get(win));
      if (guest && !guest.isDestroyed()) guest.invalidate();
    };
    for (const [event, message] of [['focus', 'window-focus'], ['blur', 'window-blur'], ['minimize', 'window-minimized'], ['restore', 'window-restored']]) {
      win.on(event, () => {
        recorder?.foregroundChanged();
        rounds.checkForeground();
        power.sync();
        currency.sync();
        win.webContents.send(message);
        if (event === 'minimize' || event === 'restore') syncFpsMonitor(win);
        if (scheduler) scheduler.schedule();
        if (event === 'restore' || event === 'focus') {
          repaint(); clearTimeout(repaintTimer); repaintTimer = setTimeout(repaint, 300);
        }
      });
    }
    for (const event of ['show', 'hide']) win.on(event, () => { power.sync(); currency.sync(); syncFpsMonitor(win); scheduler?.schedule(); });
    const stopSearch = () => {
      for (const guest of guests.get(win) || []) escortSearch.cancel(visibilityControllers.get(guest));
    };
    for (const event of ['blur','hide','minimize']) win.on(event, stopSearch);
    win.once('closed', () => clearTimeout(repaintTimer));
    win.on('enter-full-screen', () => win.webContents.send('fullscreen-changed', true));
    win.on('leave-full-screen', () => win.webContents.send('fullscreen-changed', false));
    win.on('resize', repaint);
    win.on('will-resize',(event,bounds,details)=>{
      if(easyplusplus.usesLayout(win)||settings.get('renderWidth')==='auto'||win.isDestroyed()||win.isMaximized()||win.isFullScreen()||!details||!details.edge)return;
      const fitted=viewport.windowBounds(bounds,details.edge,win.getBounds());
      if(fitted.width!==bounds.width||fitted.height!==bounds.height||fitted.x!==bounds.x||fitted.y!==bounds.y){event.preventDefault();win.setBounds(fitted);}
    });
    win.once('closed', () => {
      games.delete(win); guests.delete(win);selectedGuests.delete(win);if(scheduler)scheduler.schedule();
      syncPageSettings();
      if (!games.size) {
        audioVolume.stop();
        speed.reset().catch(() => log('还原变速失败'));
        showLauncher();
      }
    });
    win.loadFile(renderer('game.html'));
    return win;
  }
  async function runActivity(win,id,options,scheduled=false,owned=false,manualPass=false){
      if(!games.has(win))throw Error('请在游戏窗口操作');
      const guest=[...(guests.get(win)||[])].find(item=>item.id===id&&!item.isDestroyed());
      if(!guest)throw Error('请先选择游戏标签');
      if(options.action==='stop'){
        visibilityControllers.get(guest)?.dailyQueue.priority?.cancelBattle();
        rounds.cancel(guest);return;
      }
      if(options.action!=='auto'&&!settings.get('operationRecording'))throw Error('请先在辅助功能开启鼠标记忆');
      const controller=visibilityControllers.get(guest);
      const binding=activities.bindings.get(controller);
      const {action,kind,token}=options;
      if(kind==='beast'&&action==='auto'&&binding&&activities.captureFinished(binding)) {
        if(scheduled)return;
        throw Error('今日通灵兽攻击次数已用完');
      }
      if(!binding||binding.token!==token)throw Error('请重新打开当前角色的活动页');
      if(!owned&&binding.priority?.owner){
        if(scheduled)return;
        throw Error('请等待当前限时活动结束');
      }
      if(binding.gvg?.attempt||binding.gvg?.request){
        if(scheduled)return;
        throw Error('正在检查忍战或确认进场，请稍后再试');
      }
      const fox=kind==='fox'&&scheduled;
      const due=()=>!scheduled||(fox?require('./fox-schedule').eligible(binding,Date.now(),manualPass):
        activities.canCapture(binding,Date.now()));
      if(scheduled&&(!due()||rounds.jobs.has(guest)))return;
      const service=getRecorder();
      const capture=kind==='beast'&&action==='auto';
      const focused=()=>activeGuest()===id&&visibleGuests.get(win)===id;
      const current=()=>recorder===service && !guest.isDestroyed() && !win.isDestroyed() &&
        guests.get(win)?.has(guest) && visibilityControllers.get(guest)===controller &&
        (action==='auto'?binding.priority?.foreground():focused()) &&
        activities.bindings.get(controller)===binding && binding.token===token && controller.hasAuthenticatedPlayer();
      const notify=message=>{
        if(!guest.isDestroyed()&&activities.bindings.get(controller)===binding)
          activityLog(controller.dailyQueue,log,id,kind==='beast'?'组织通灵兽':'九尾',message);
      };
      const progress=message=>{
        if(action==='auto')notify(message);
        else if(!win.isDestroyed())win.webContents.send('activity-round-status',id,message);
      };
      const confirmCapture=async allowed=>{
        const ready=()=>allowed()&&!rounds.jobs.has(guest)&&service.state(guest).mode==='idle'&&
          !binding.gvg?.request&&!binding.gvg?.attempt;
        const unavailable=()=>{
          if(!scheduled&&current())notify('当前角色忙，未启动通灵兽抓捕。请等日常或托管停止后重试');
          return false;
        };
        if(!ready())return unavailable();
        const check=()=>{if(!ready())throw Error('角色或预约已变化');};
        const {adapter,captureBlocker}=require('./boss-entry');
        let reason;
        try{reason=await captureBlocker(adapter(controller,'beast',check));}
        catch{reason='未确认本组织的抓捕状态，未进场';}
        if(!ready())return unavailable();
        binding.captureStatus=reason;
        if(reason&&!scheduled)notify(reason);
        return !reason;
      };
      if(binding.priority&&!owned&&action==='auto'){
        if(kind==='fox'&&require('./boss-entry').foxDelay(Date.now())===null)
          throw Error('九尾仅在北京时间周四 20:10–20:59 可启动');
        const priority=binding.priority;
        const eligible=()=>current()&&due();
        if(priority.owner||!eligible()||service.state(guest).mode!=='idle'){
          if(scheduled)return;
          throw Error('请确认角色空闲且没有其他限时活动运行');
        }
        if(capture&&!await confirmCapture(eligible))return;
        return priority.run(kind==='beast'?'组织通灵兽':'九尾',eligible,async alive=>{
          const completed=await runActivity(win,id,options,scheduled,true,manualPass);
          if(!alive())return false;
          if(fox&&binding.foxRecord(Date.now())){
            const valid=()=>alive()&&current();
            const check=()=>{if(!valid())throw Error('九尾已停止');};
            let call;
            // Never release during an unconfirmed map transition.
            if(!completed){
              priority.owner.unconfirmed=true;
              if(priority.pass)priority.pass.uncertain=true;
              return false;
            }
            const back=await require('./fox-schedule').awaitVillage(priority,valid,()=>{
              call=call||require('./boss-entry').adapter(controller,'fox',check);
              return call('leave:'+completed.scene+':'+(completed.leave?'retreat':'end'));
            });
            if(back&&valid()&&!completed.uncertain)binding.markFox('completed');
            return back;
          }
          if(!completed){
            if(priority.pass){
              priority.pass.skipped=true;
              controller.dailyQueue.add((fox?'九尾':'通灵兽')+'未确认完成，已跳过，请核对游戏结果','skipped');
            }
            return await priority.ui.read()==='village'&&alive();
          }
          // After a beast exit the adapter has already waited for the landing.
          // Independently confirm the village before resuming daily work.
          const polls=capture?30:1800;
          for(let n=0;n<polls&&alive()&&current();n++){
            if(await priority.ui.read()==='village')return true;
            await priority.sleep();
          }
          if(alive()&&current())priority.returnTimeout();
          return false;
        },{key:fox?'fox':scheduled||capture&&priority.pass?'beast':undefined,confirm:capture?confirmCapture:undefined});
      }
      const valid=()=>current() && (owned?!binding.priority?.owner?.manualStop:!binding.priority?.owner) &&
        (!controller.dailyQueue.active||(owned&&controller.dailyQueue.paused)) && !controller.dailyQueue.stopping && !controller.trusteeship?.active &&
        (!scheduled||!activities.busy(controller,Date.now())) &&
        require('./ninja-awakening').officialGuest(guest);
      if(capture&&!await confirmCapture(()=>valid()&&(!scheduled||activities.canCapture(binding,Date.now()))))return;
      if(!valid())throw Error('请确认角色已就绪，并先停止日常或托管');
      let size=win.getContentSize(),revision=0;
      const resizeBattle=()=>{
        if(action!=='auto')return;
        const next=win.getContentSize();
        if(next.some((n,i)=>n!==size[i])){size=next;revision++;}
      };
      let entered=false,foxScene;
      try{
        if(action==='auto')win.on('resize',resizeBattle);
        const reserve=fox?()=>{
          if(!valid()||!due())throw Error('九尾进场窗口或角色已变化');
          binding.markFox('uncertain');
        }:kind==='beast'&&action==='auto'?()=>{
          if(!valid())throw Error('角色或配置已变化');
          return activities.reserveCapture(binding,scheduled);
        }:undefined;
        // A skipped entry must not hold the activity queue for a 30-minute map exit.
        if(action==='auto'){
          tabThrottle.round(guest, true);
        }
        const result=await rounds.run({reserve,guest,controller,binding,service,valid,action,kind,
          backgroundFlash:action==='auto',focused,layoutRevision:()=>revision,
          notify:progress,
          scheduledFox:fox,retreat:options.retreat===true,onEntered:scene=>{entered=true;foxScene=scene;}});
        if(capture&&entered&&result.includes('剩余攻击次数为 0'))activities.finishCapture(binding);
        notify(result);
        if(fox&&entered)return {scene:foxScene,leave:options.retreat===true};
        return action!=='auto'||entered;
      }catch(error){
        notify(error.message);
        return fox&&entered?{scene:foxScene,leave:false,uncertain:true}:false;
      }
      finally{
        win.removeListener('resize',resizeBattle);
        if(action==='auto') tabThrottle.round(guest, false);
      }
  }
  function registerIpc() {
    ipcMain.on('get-flash-preload-settings', event => {
      event.returnValue = qualityControllers.has(event.sender)
        ? { quality: settings.display('flashQuality'), renderMode: settings.get('flashRenderMode') }
        : null;
    });
    handle('easyplusplus-result', (event, id, result) => {
      const pending = automationCalls.get(id);
      if (!pending || pending.sender !== event.sender) return;
      automationCalls.delete(id); clearTimeout(pending.timer);
      if (result.error) pending.reject(new Error(result.error));
      else pending.resolve(result);
    });
    handle('launcher-state', event => ({
      startupAccounts: event.sender === launcher?.webContents ? startupAccount.choices(accounts.items) : [],
      version, runningInWine, reloadSettings, gamePagesOpen:hasGameTabs(guests), settings: settings.all(), appearance: colors(), development, bossError, dataPath: paths.root, themes: Object.fromEntries(Object.entries(THEMES).map(([id, t]) => [id, t.name])), speedAvailable: speed.available(), usageNoticeTitle, usageNotice }));
    handle('account-backups', async (event, action, name) => {
      if (!launcher || event.sender !== launcher.webContents) throw Error('请从首页打开数据管理');
      const center = require('./backup-center');
      if (action === 'check') return center.checkOriginal(process.resourcesPath);
      if (action === 'create') center.create(accounts);
      else if (action === 'restore') {
        if (games.size) throw Error('请先关闭所有游戏窗口');
        const result = await dialog.showMessageBox(launcher, {
          type: 'warning', message: '补回缺失的账号卡？恢复后需重新登录。',
          detail: '备份不含密码和登录会话。已有角色及分组不覆盖，同一 QQ 仍可使用当前保存的密码。',
          buttons: ['取消', '确认恢复'], defaultId: 0, cancelId: 0
        });
        if (result.response !== 1) return null;
        if (games.size || event.sender !== launcher?.webContents) throw Error('请先关闭所有游戏窗口');
        const count = center.restore(accounts, name);
        changed();
        return count;
      } else if (action !== 'list') throw Error('未知备份操作');
      const warnings = new Set(backupWarning ? [backupWarning] : []);
      const rows = center.list(accounts.vault,false,warnings);
      return { rows, warning:[...warnings].join(' ') };
    });
    async function runDiagnostics(event,share){
      const win=BrowserWindow.fromWebContents(event.sender);
      if(!win || (win!==launcher && !games.has(win)) || exporting.has(win))return false;
      if(share && (win!==launcher || event.sender!==win.webContents))return false;
      exporting.add(win);
      try{
        let metrics=[];
        try{metrics=app.getAppMetrics();}catch{ /* report unavailable memory */ }
        const tabs=[...guests.values()].reduce((sum,set)=>sum+set.size,0);
        const login = {
          legacyMigration:accounts.legacyMigration, upgrade:upgradeState, partitionLayout,
          originalLoginStored:accounts.retained141.size > 0,
          cardStates:require('./login-diagnostics').cardStates(accounts,officialSessions),
          localChecks:[...new Set(accounts.originalStatus.values())],
          legacyPending:accounts.items.some(card => card.legacyLogin === 'candidate'),
          legacyConfirmed:accounts.items.some(card => card.legacyLogin === 'verified' && card.browserPartition),
          awaitingConfirmation:[...officialSessions.live.values()].some(ctx => !ctx.revoked && (!ctx.confirmed || ctx.unverified.size > 0)),
          heldLogin:accounts.items.some(card => !!card.heldPartition && card.legacyLogin !== 'candidate')
        };
        const content=diagnostic.report({version,wine:runningInWine,settings,tabs,metrics,login});
        if(share){
          const valid=()=>launcher===win&&!win.isDestroyed()&&!event.sender.isDestroyed()&&event.sender===win.webContents;
          const message=await require('./error-report').shareReport({dialog,shell,clipboard:require('electron').clipboard,win,valid},content);
          return {message};
        }
        return await notifyExport(dialog,win,content);
      }finally{exporting.delete(win);}
    }
    handle('flash-status',event=>{
      if(!launcher || launcher.isDestroyed() || event.sender!==launcher.webContents)return null;
      return diagnostic.flashStatus(settings);
    });
    handle('export-diagnostics',event=>runDiagnostics(event,false));
    handle('share-diagnostics',event=>runDiagnostics(event,true));
    handle('open-data', () => shell.openPath(paths.root));
    handle('open-install-directory', () => shell.openPath(path.dirname(process.execPath)));
    handle('open-latest-release', () => shell.openExternal('https://github.com/WizLiang/EasyLauncher/releases/latest'));
    handle('open-project-home', () => shell.openExternal('https://github.com/WizLiang/EasyLauncher'));
    handle('open-project-releases', () => shell.openExternal('https://github.com/WizLiang/EasyLauncher/releases'));
    handle('open-udon-wiki', () => shell.openExternal('https://udonwiki.net/'));
    handle('check-for-update', async event => {
      if (BrowserWindow.fromWebContents(event.sender) !== launcher) return null;
      const latest = await (updateCheck ||= checkForUpdate(version));
      if (!latest || quitting || event.sender.isDestroyed()) return null;
      const announce = !updateShown;
      updateShown = true;
      return { ...latest, announce };
    });
    handle('cdn-preview', async (event, action) => {
      if (action === 'init') return { appearance: colors(), preview: cdnPreview.markRead() };
      if (action === 'state') return cdnPreview.snapshot();
      if (action === 'open') { openPreviewWindow(); return true; }
      if (action === 'check') {
        const res = await cdnPreview.checkNow({ manual: true });
        if (res.ok && res.found && previewWindow && !previewWindow.isDestroyed() && event.sender === previewWindow.webContents) {
          return { ...res, snapshot: cdnPreview.markRead() };
        }
        return res;
      }
      if (action === 'mark-read') return cdnPreview.markRead();
      throw new Error('不支持的前瞻操作');
    });
    handle('quit', () => app.quit());
    handle('confirm-close-tab', (event, index, state, name, guestId) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || win.webContents !== event.sender) return false;
      return closeGuard.confirmTab(win, index, state, name, guestId);
    });
    handle('set-setting', async (_event, key, value) => {
      checkSettingChange(guests, key);
      if (key === 'startupAccount') {
        if (_event.sender !== launcher?.webContents) throw Error('请从启动器选择默认启动账号');
        if (value !== '' && !startupAccount.selected(accounts.items, value)) throw Error('账号卡已变更，请重新选择');
      }
      if(key==='diskCacheMiB' && (!launcher||launcher.isDestroyed()||_event.sender!==launcher.webContents))
        throw Error('请从启动器调整缓存上限');
      if(key==='speedMode') {
        const previous=settings.get(key); settings.set(key,value);
        try { await speed.setMode(value); } catch(error) {settings.set(key,previous);throw error;}
        sendSpeeds();return settings.all();
      }
      if (key === 'theme' && settings.get('followSystem')) throw new Error('请先关闭主题跟随系统，再选择外观模式');
      const previousShortcuts=settings.get('shortcuts');
      if(key==='shortcuts')boss.bind(shortcutKeys.validate(value)['boss-key']);
      try { settings.set(key, value); } catch(error) { if(key==='shortcuts')boss.bind(previousShortcuts['boss-key']);throw error; }
      if(key==='shortcuts')bossError='';
      if (key === 'theme' || key === 'followSystem') updateTheme();
      if (key === 'shortcuts') broadcast('shortcuts-update', settings.get('shortcuts'));
      if (key === 'recordWeeklyPower') power.sync();
      if (key === 'recordCurrencyChanges') {
        currency.sync(!value);
        broadcast('currency-log-changed');
      }
      if (key === 'foregroundAudioOnly') broadcast('foreground-audio',settings.get(key));
      if (key === 'tabDisplayMode') broadcast('tab-display-mode-update', value);
      if (key === 'renderWidth') updateRenderConfig();
      if (key === 'gameRenderDensity') {
        for (const controller of renderScales.values()) controller.setDensity(value);
      }
      if (key === 'flashQuality' || key === 'minimalBattle') {
        const quality = settings.display('flashQuality');
        for (const controller of qualityControllers.values()) controller.set(quality);
        broadcast('flash-quality-update', quality);
      }
      if (key === 'flashRenderMode') {
        await Promise.all([...qualityControllers.values()].map(controller => controller.setRenderMode(value)));
      }
      publishAudioSetting(key, value);
      if (key === 'isolateMapPlayers') {
        for (const controller of visibilityControllers.values()) syncMapPlayers(controller);
        broadcast('map-players-enabled', value);
      }
      if (key === 'fragmentDetails' || key === 'skillTooltipScroll' || key === 'combatChangeDetails' || key === 'gameFrameRate' || key === 'minimalBattle') {
        for (const controller of visibilityControllers.values()) controller.updateDisplaySettings();
      }
      if (key === 'autoFairyActivity') activities.refreshDefaults();
      if (key === 'wednesdayCdnPreview') cdnPreview.setEnabled(value);
      if (key === 'autoOnlineGifts') for (const controller of visibilityControllers.values()) controller.updateOnlineGifts();
      if (key === 'autoFestivalGifts' && !value) for (const controller of visibilityControllers.values()) controller.festivalGifts.stop();
      if (key === 'recordPotionGains') {
        for (const controller of visibilityControllers.values()) {
          if (value) controller.startPotionLogging();
          else controller.stopPotionLogging();
        }
      }
      if (key === 'meowQuizAssist') {
        broadcast('meow-quiz-enabled', value);
        if (!value) await Promise.all([...visibilityControllers.values()].map(controller => controller.meowQuiz.stop('喵问答辅助已关闭')));
      }
      if (key === 'dailyTasks') {
        broadcast('daily-tasks-enabled', value);
        if (!value) await Promise.all([...visibilityControllers.values()].map(async controller => {
          await controller.dailyQueue.stop('自动日常已关闭');
          await Promise.all([controller.sealedNinja.stop('自动日常已关闭'), controller.teamDungeon.stop('自动日常已关闭'), controller.treasure.stop('自动日常已关闭'), controller.abundance.stop('自动日常已关闭'), controller.ninjaQuiz.stop('自动日常已关闭'), controller.survival.stop('自动日常已关闭'), controller.rankedBattle.stop('自动日常已关闭'), controller.arena.stop('自动日常已关闭'), controller.befall.stop('自动日常已关闭'), controller.wanted.stop('自动日常已关闭'), controller.escort.stop('自动日常已关闭')]);
        }));
      }
      if (key === 'operationRecording') {
        if (!value && recorder) { recorder.dispose(); recorder = null; }
        broadcast('operation-recording-enabled', value);
      }
      if (key === 'shopAutoPurchase') {
        broadcast('shop-auto-purchase-enabled', value);
        if (!value) await Promise.all([...visibilityControllers.values()].map(controller => controller.shopPurchase?.stop()));
      }
      if (key === 'shopAutoPurchase' || key === 'battleReplayCapture') {
        for (const controller of visibilityControllers.values()) controller.updateFeatureWatches();
      }
      if (key === 'minimalBattle' && videoCache) {
        videoCache.minimal = value;
        if (value) await videoCache.start();
      }
      if (key === 'h264Cache' && videoCache) {
        videoCache.enabled = value;
        if (value) await videoCache.start();
      }
      if (key === 'flashChoice') await closeGuard.restart();
      return settings.all();
    });
    handle('battle-replays', async (event, action, id) => {
      const win=BrowserWindow.fromWebContents(event.sender);if(!games.has(win))throw Error('请从游戏窗口打开录像');
      if(action==='list')return {items:await replayStore.list(),automatic:settings.get('battleReplayCapture')};
      if(action==='folder'){require('fs').mkdirSync(replayStore.root,{recursive:true});return shell.openPath(replayStore.root);}
      if(action==='save'){
        const guest=[...(guests.get(win)||[])].find(g=>g.id===id && !g.isDestroyed()),controller=guest && visibilityControllers.get(guest);
        if(!controller || !controller.battleReplays)throw Error('请先选择游戏标签');return controller.battleReplays.save();
      }
      if(action==='import'){
        const result=await dialog.showOpenDialog(win,{title:'导入战斗录像',properties:['openFile'],filters:[{name:'战斗录像',extensions:['nbr']}]});
        if(result.canceled)return null;return replayStore.save(await replayStore.loadFile(result.filePaths[0]));
      }
      if(action==='play')return require('./battle-replay-player').openReplay({BrowserWindow,bytes:await replayStore.read(id),icon:systemIcons.path(),parent:win,log}).then(player=>{hosts.add(player);systemIcons.addWindow(player);player.once('closed',()=>hosts.delete(player));return true;});
      throw Error('不支持的录像操作');
    });
    function requireMeowIdle(controller) {
      const { active, starting, stopping } = controller.meowQuiz.state();
      if (active || starting || stopping) throw Error('请先停止当前标签页的喵问答');
    }
    handle('sealed-ninja', async (event, action, id) => {
      if (!settings.get('dailyTasks') && !['state','stop'].includes(action)) throw new Error('自动日常未开启');
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !['state','start','stop'].includes(action)) throw new Error('不支持的操作');
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (!controller) throw new Error('请先选择游戏标签');
      if (action === 'state') return controller.sealedNinja.state();
      if (action === 'start') {
        requireMeowIdle(controller);
        if (controller.wanted.active || controller.wanted.state().stopping) throw new Error('请先停止通缉任务');
        if (controller.befall.active || controller.befall.state().stopping) throw new Error('请先停止强者降临任务');
        if (controller.rankedBattle.active || controller.rankedBattle.state().stopping) throw new Error('请先停止排位战任务');
        if (controller.survival.active || controller.survival.state().stopping) throw new Error('请先停止生存演习任务');
        if (controller.ninjaQuiz.active || controller.ninjaQuiz.state().stopping) throw new Error('请先停止忍者测验任务');
        if (controller.dailyQueue.active || controller.dailyQueue.stopping) throw new Error('请先停止自动日常队列');
        if (!controller.hasAuthenticatedPlayer()) throw new Error('请先进入游戏');
        if (controller.teamDungeon.active) throw new Error('请先停止组队副本任务');
        if (controller.abundance.active) throw new Error('请先停止丰饶之间刷铜币任务');
        return controller.sealedNinja.start(undefined,controller.dailyQueue.profile);
      }
      return controller.sealedNinja.stop();
    });
    handle('team-dungeon', async (event, action, id, options) => {
      if (!settings.get('dailyTasks') && !['state','stop'].includes(action)) throw new Error('自动日常未开启');
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !['state','start','stop'].includes(action)) throw new Error('不支持的操作');
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (!controller) throw new Error('请先选择游戏标签');
      if (action === 'state') return controller.teamDungeon.state();
      if (action === 'start') {
        requireMeowIdle(controller);
        if (controller.wanted.active || controller.wanted.state().stopping) throw new Error('请先停止通缉任务');
        if (controller.befall.active || controller.befall.state().stopping) throw new Error('请先停止强者降临任务');
        if (controller.rankedBattle.active || controller.rankedBattle.state().stopping) throw new Error('请先停止排位战任务');
        if (controller.survival.active || controller.survival.state().stopping) throw new Error('请先停止生存演习任务');
        if (controller.ninjaQuiz.active || controller.ninjaQuiz.state().stopping) throw new Error('请先停止忍者测验任务');
        if (controller.dailyQueue.active || controller.dailyQueue.stopping) throw new Error('请先停止自动日常队列');
        if (!controller.hasAuthenticatedPlayer()) throw new Error('请先进入游戏');
        if (controller.sealedNinja.active) throw new Error('请先停止封印忍者任务');
        if (controller.abundance.active) throw new Error('请先停止丰饶之间刷铜币任务');
        return controller.teamDungeon.start(options);
      }
      return controller.teamDungeon.stop();
    });
    handle('abundance', async (event, action, id, options) => {
      if (!settings.get('dailyTasks') && !['state','stop'].includes(action)) throw new Error('自动日常未开启');
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !['state','start','stop'].includes(action)) throw new Error('不支持的操作');
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (!controller) throw new Error('请先选择游戏标签');
      if (action === 'state') return controller.abundance.state();
      if (action === 'start') {
        requireMeowIdle(controller);
        if (controller.wanted.active || controller.wanted.state().stopping) throw new Error('请先停止通缉任务');
        if (controller.befall.active || controller.befall.state().stopping) throw new Error('请先停止强者降临任务');
        if (controller.rankedBattle.active || controller.rankedBattle.state().stopping) throw new Error('请先停止排位战任务');
        if (controller.survival.active || controller.survival.state().stopping) throw new Error('请先停止生存演习任务');
        if (controller.ninjaQuiz.active || controller.ninjaQuiz.state().stopping) throw new Error('请先停止忍者测验任务');
        if (controller.dailyQueue.active || controller.dailyQueue.stopping) throw new Error('请先停止自动日常队列');
        if (!controller.hasAuthenticatedPlayer()) throw new Error('请先进入游戏');
        if (controller.sealedNinja.active || controller.teamDungeon.active) throw new Error('请先停止当前标签页的其他自动日常任务');
        return controller.abundance.start(options);
      }
      return controller.abundance.stop();
    });
    const sampleResources = require('./tab-resources').sampler(()=>app.getAppMetrics());
    handle('tab-resources', event => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !win.isVisible() || win.isMinimized()) return [];
      return sampleResources(guests.get(win));
    });
    handle('activity-round',(event,id,options={})=>runActivity(BrowserWindow.fromWebContents(event.sender),id,options));
    handle('timed-activities',async(event,id,payload)=>{
      const win=BrowserWindow.fromWebContents(event.sender);
      if(!games.has(win))throw Error('请在游戏窗口操作');
      const guest=[...(guests.get(win)||[])].find(item=>item.id===id&&!item.isDestroyed());
      const controller=visibilityControllers.get(guest);
      return activities.state(controller,payload);
    });
    handle('daily-queue', async (event, action, id, payload) => {
      if (!settings.get('dailyTasks') && !['state','stop'].includes(action)) throw new Error('自动日常未开启');
      const win = BrowserWindow.fromWebContents(event.sender);
      const copyActions=['targets','copy','template','remove'];
      const configurationActions=['create','select','rename','delete'];
      if (!games.has(win) || !['state','save','start','stop','clearActivity',...configurationActions,...copyActions].includes(action)) throw new Error('不支持的操作');
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (!controller) throw new Error('请先选择游戏标签');
      const queue = controller.dailyQueue;
      const needsProfile=['save','start',...configurationActions,...copyActions].includes(action);
      if((action==='state' || needsProfile) && controller.dailyProfileReady)await controller.dailyProfileReady;
      if (action === 'state') return queue.state();
      if(needsProfile && !queue.profile)throw new Error('请先进入角色，自动日常配置会按角色保存');
      if(copyActions.includes(action)){
        if(guest.isDestroyed() || !controller.hasAuthenticatedPlayer())throw Error('请先进入角色');
        if(action==='copy' || action==='remove'){
          const sourceProfile=queue.profileData;
          const {targets,templates}=require('./daily-copy')(queue,accounts,[], 'preview',payload);
          const clean=value=>String(value).replace(/[\r\n\t\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,' ');
          const template=templates.find(t=>t.id===payload?.template);
          let message,detail;
          if(action==='remove'){
            if(!template)throw Error('请选择模板');
            message='删除共享模板「'+clean(template.name)+'」？';
            detail='已复制的配置不受影响。';
          }else{
            if(!Array.isArray(payload?.tokens) || !payload.tokens.length)throw Error('请先选择目标角色');
            const selected=new Set(payload.tokens);
            const names=targets.filter(t=>selected.has(t.token)).map(t=>clean(t.group)+' · '+clean(t.label));
            if(names.length!==selected.size)throw Error('目标已变化，请重新选择');
            message='为 '+names.length+' 个角色'+(payload.overwrite?'覆盖当前配置？':'新增配置？');
            const source=payload.template?template:sourceProfile.configurations.find(c=>c.id===sourceProfile.activeId);
            if(!source)throw Error('来源已变化，请重新选择');
            detail=(payload.template?'共享模板':'当前配置')+'「'+clean(source.name)+'」\n'+(payload.overwrite?'原当前配置会被替换。':'已有配置保持不变。')+'\n'+names.join('\n');
          }
          const result=await dialog.showMessageBox(win,{type:'question',buttons:['取消',action==='copy'?'确认复制':'删除模板'],
            defaultId:0,cancelId:0,message,detail});
          if(result.response!==1)return '已取消';
          if(queue.profileData!==sourceProfile)throw Error('来源已变化，请重新选择');
          if(guest.isDestroyed() || !controller.hasAuthenticatedPlayer() || !settings.get('dailyTasks'))throw Error('角色状态已变化');
        }
        const outcome=require('./daily-copy')(queue,accounts,visibilityControllers.values(),action,payload);
        if(action==='copy' && !win.isDestroyed()){
          dialog.showMessageBox(win,{type:'info',message:outcome,detail:'配置已保存。可在目标角色中查看，无需重复复制。'}).catch(()=>{});
        }
        return outcome;
      }
      if (configurationActions.includes(action)) return queue.configure(action,payload || {});
      if (action === 'save') return queue.save(payload?.items,payload?.trustAfter,payload?.expectedId,payload?.expectedRevision,payload?.skipDone);
      if(action==='start' && queue.profile){
        const {key,store}=queue.profile;
        const interrupted=store.interrupted?.get(key);
        if(interrupted && interrupted.day===queue.day()){
          const label=require('../shared/daily-tasks').get(interrupted.type)?.label || '日常任务';
          const result=await dialog.showMessageBox(win,{type:'warning',buttons:['取消','已核对，继续'],defaultId:0,cancelId:0,
            message:label+' 上次异常中断，完成情况待核对。',detail:'请先查看游戏内记录，避免重复消耗资源。'});
          if(result.response!==1)return queue.state();
          if(guest.isDestroyed() || queue.profile?.key!==key || store.interrupted.get(key)!==interrupted || !settings.get('dailyTasks'))throw Error('角色状态已变化');
          store.interrupted.delete(key);
        }
      }
      if (action === 'clearActivity') return queue.clearActivity();
      if (action === 'stop') {
        if(!payload)return queue.stop();
        if(!queue.priority){
          if(payload.scope==='daily'&&payload.id===null&&payload.epoch===queue.epoch)return queue.stop();
          throw Error('角色状态已变化，请重新打开面板');
        }
        return activities.stop(controller,payload,()=>rounds.cancel(guest));
      }
      if (!controller.hasAuthenticatedPlayer()) throw new Error('请先进入游戏');
      requireMeowIdle(controller);
      if(payload?.retry===true){
        queue.checkSelection(payload.expectedId,payload.expectedRevision);
        if(!queue.report().retryable || queue.active || queue.stopping)throw Error('没有可重试的任务');
        const revision=queue.revision,profile=queue.profile;
        const answer=await dialog.showMessageBox(win,{type:'question',buttons:['取消','仅重试失败任务'],cancelId:0,defaultId:0,
          message:'仅重新执行失败任务？',detail:'已消耗的资源不会返还，固定场次会从头开始。仍遵守今日跳过设置，不会启动托管。'});
        if(answer.response!==1)return queue.state();
        if(guest.isDestroyed() || queue.profile!==profile || profile.store.interrupted?.get(profile.key)?.day===queue.day() || queue.revision!==revision || !settings.get('dailyTasks') || !controller.hasAuthenticatedPlayer())
          throw Error('角色或队列已变化，请重试');
        requireMeowIdle(controller);
      }
      if(queue.priority?.needsVillage){
        const p=queue.priority,profile=queue.profile;
        if(!p.live()||await p.ui.read()!=='village'||p!==queue.priority||queue.profile!==profile||
           !p.live()||p.owner||!settings.get('dailyTasks'))throw Error('上次活动回村未确认，请返回木叶再运行');
        p.needsVillage=false;
      }
      if(action==='start'&&payload?.skipActivity){
        const p=queue.priority,skip=p?.recovery,epoch=queue.epoch;
        const valid=()=>skip&&skip.id===payload.skipActivity&&queue.priority===p&&p.recovery===skip&&
          !payload.retry&&skip.profile===queue.profile&&skip.day===queue.day()&&queue.epoch===epoch&&
          !guest.isDestroyed()&&!queue.active&&!queue.stopping&&!p.owner&&!p.pending.size&&
          p.live()&&p.foreground()&&settings.get('dailyTasks')&&controller.hasAuthenticatedPlayer();
        if(!valid())throw Error('活动状态已变化，请重新核对');
        const result=await dialog.showMessageBox(win,{type:'warning',buttons:['取消','已核对，本轮跳过'],defaultId:0,cancelId:0,
          message:'本轮跳过'+skip.label+'并继续运行？',
          detail:'请确认已结算、未在匹配或等待自动进场，并返回木叶村。只跳过本轮检查，不清除进场记录，不关闭定时监听。'});
        if(result.response!==1)return queue.state();
        if(!valid())throw Error('活动状态已变化，请重新核对');
        return queue.start(payload.expectedId,payload.expectedRevision,false,skip);
      }
      if(queue.priority&&!queue.active&&!queue.stopping){
        queue.checkSelection(payload?.expectedId,payload?.expectedRevision);
        const priority=queue.priority;
        if(priority.owner)return queue.start(payload?.expectedId,payload?.expectedRevision,payload?.retry===true);
        const scene=await priority.ui.read();
        if(queue.priority!==priority||!controller.hasAuthenticatedPlayer()||!settings.get('dailyTasks'))
          throw Error('角色或设置已变化');
        if(priority.owner)return queue.start(payload?.expectedId,payload?.expectedRevision,payload?.retry===true);
        const keepTrust=scene==='trust'&&queue.trustAfter&&!payload?.retry&&!priority.hasTimed?.()&&!queue.items.some(item=>item.enabled);
        if(!keepTrust&&(scene==='trust'||controller.trusteeship?.active)){
          const ready=await priority.run('退出托管',()=>settings.get('dailyTasks'),async()=>true,{restore:false});
          if(!ready||queue.priority!==priority||!controller.hasAuthenticatedPlayer())throw Error('未确认退出托管，请重试');
        }
      }
      return queue.start(payload?.expectedId,payload?.expectedRevision,payload?.retry===true);
    });
    handle('meow-quiz', async (event, action, id) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !['state', 'start', 'stop'].includes(action)) throw Error('不支持的操作');
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (!controller) throw Error('请先选择游戏标签');
      if (action === 'state') return controller.meowQuiz.state();
      if (action === 'stop') return controller.meowQuiz.stop();
      if (!settings.get('meowQuizAssist')) throw Error('喵问答辅助未开启');
      if (!controller.hasAuthenticatedPlayer()) throw Error('请先进入游戏');
      return controller.meowQuiz.start(async () => {
        const queue = controller.dailyQueue;
        await queue.stop('已停止自动日常，开始喵问答');
        if (queue.stopping) throw Error('自动日常正在停止，请稍后重试');
        const services = Object.values(queue.services);
        await Promise.all(services.filter(service => service.active).map(service => service.stop()));
        if (services.some(service => service.active || service.state().stopping)) {
          throw Error('当前标签页的自动日常正在停止，请稍后重试');
        }
      });
    });
    handle('map-players', async (event, action, id) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !settings.get('isolateMapPlayers')) return null;
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (!controller?.hasAuthenticatedPlayer()) return null;
      if (action === 'read') return settings.get('mapPlayersHidden');
      if (action !== 'toggle') return null;
      const work = mapPlayersToggle.catch(() => {}).then(async () => {
        await controller.mapPlayersWork?.catch(() => {});
        if (!settings.get('isolateMapPlayers') || selectedGuests.get(win) !== id || !controller.hasAuthenticatedPlayer()) return null;
        const hidden = !settings.get('mapPlayersHidden');
        const result = await applyMapPlayerPreference(controller, hidden);
        if (result === 'busy') return { error: '请在战斗结束后切换。' };
        if (result !== 'ok') {
          log('屏蔽其他玩家：切换失败 (' + result + ')');
          return { error: '当前游戏的玩家组件没有响应，屏蔽状态未更改。' };
        }
        if (!settings.get('isolateMapPlayers')) { syncMapPlayers(controller); return null; }
        try { settings.set('mapPlayersHidden', hidden); }
        catch (error) { await applyMapPlayerPreference(controller, !hidden); throw error; }
        for (const other of visibilityControllers.values()) {
          if (other !== controller) syncMapPlayers(other);
        }
        broadcast('map-players-enabled', true);
        return hidden;
      });
      mapPlayersToggle = work;
      return work;
    });
    function escortPanel(event, id) {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || win.webContents !== event.sender || !Number.isInteger(id)) return null;
      const guest = [...(guests.get(win) || [])].find(item => !item.isDestroyed() && item.id === id);
      const controller = guest && visibilityControllers.get(guest);
      const binding = controller && activities.bindings.get(controller);
      if (!binding?.priority?.foreground) return null;
      const current = () => games.has(win) && !win.isDestroyed() && win.isVisible() && !win.isMinimized() &&
        win.isFocused() && selectedGuests.get(win) === id && activities.bindings.get(controller) === binding &&
        binding.priority.foreground();
      return {win, controller, binding, current};
    }
    handle('escort-search', (event, id, request) => {
      const context = escortPanel(event, id);
      if (!context) return {state:'stopped', reason:'changed'};
      const {win, controller, binding, current} = context;
      const {priority} = binding, queue = controller.dailyQueue;
      const available = () => current() && visibleGuests.get(win) === id && escortWatchFocus.has(event.sender) &&
        priority.live() && !priority.owner && !priority.pass && !priority.pending.size && !priority.closed &&
        !queue.active && !queue.stopping && !activities.busy(controller,Date.now());
      return escortSearch.run(controller, binding, available, request);
    });
    on('escort-watch-focus', (event, held) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || win.webContents !== event.sender || typeof held !== 'boolean') return;
      if (held) escortWatchFocus.add(event.sender);
      else {
        escortWatchFocus.delete(event.sender);
        for (const guest of guests.get(win) || []) escortSearch.cancel(visibilityControllers.get(guest));
      }
    });
    handle('escort-watch', async (event, id, options) => {
      const context = escortPanel(event, id);
      if (!context) return { state:'changed' };
      const {controller, current} = context;
      const watch = require('./escort-watch');
      const result = await watch.read(controller, current, options);
      log(watch.diagnostic(result));
      return result;
    });
    handle('shop-purchase', async (event, action, id, plan) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !['locate', 'load', 'save', 'start', 'state', 'resume', 'cancel'].includes(action)) throw Error('不支持的杂货屋操作');
      if (!settings.get('shopAutoPurchase')) {
        if (action === 'locate') return { open: false };
        throw Error('杂货屋自动购买未开启');
      }
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (selectedGuests.get(win) !== id || !controller?.hasAuthenticatedPlayer()) {
        if (action === 'locate') return { open: false };
        throw Error('请进入当前角色的杂货屋');
      }
      const { ShopPlans, ShopPurchase } = require('./shop-purchase');
      const purchase = controller.shopPurchase || (controller.shopPurchase = new ShopPurchase(controller));
      if (action === 'locate') return purchase.call('locate');
      if (controller.dailyProfileReady) await controller.dailyProfileReady;
      if (!settings.get('shopAutoPurchase')) throw Error('杂货屋自动购买未开启');
      if (selectedGuests.get(win) !== id || !controller.hasAuthenticatedPlayer()) throw Error('当前游戏标签已变化');
      const role = controller.dailyQueue.profile?.key;
      if (!role) throw Error('角色信息尚未加载');
      shopPlans = shopPlans || new ShopPlans(path.join(paths.root, 'shop-plans.json'));
      if (action === 'load') return shopPlans.read(role);
      if (action === 'save') return shopPlans.write(role, plan);
      if (action === 'start') {
        if (Object.values(controller.dailyQueue.services).some(service => service.active) || controller.dailyQueue.active || controller.dailyQueue.stopping)
          throw Error('请先停止此角色的自动日常');
        const saved = shopPlans.write(role, plan);
        if (!Object.keys(saved).length) throw Error('请先选择要购买的商品');
        return purchase.call(action, JSON.stringify(saved), role);
      }
      return purchase.call(action, '', role);
    });
    handle('ninja-awakening', (event, action, id) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win)) throw Error('请先打开游戏窗口。');
      const guest = [...(guests.get(win) || [])].find(item => !item.isDestroyed() && item.id === id);
      return awakening.handle(win, guest, action);
    });
    handle('operation-recording', async (event, action, id, options = {}) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || !settings.get('operationRecording')) throw new Error('鼠标记忆未开启');
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      if (action !== 'state' && !guest) throw new Error('请先选择游戏标签');
      if(rounds.jobs.has(guest) && action!=='state'){
        if(action==='stop'){visibilityControllers.get(guest)?.dailyQueue.priority?.cancelBattle();rounds.cancel(guest);return recorder.state(guest);}
        throw Error('请先停止活动回放');
      }
      const service = getRecorder();
      let savedId;
      switch (action) {
        case 'state': break;
        case 'record': await service.record(guest); break;
        case 'play': {
          const loops = Number(options.loops);
          if (!Number.isInteger(loops) || loops < 1 || loops > 9999) throw new Error('循环次数须为 1～9999 的整数');
          await service.play(guest, options.script, loops);
          break;
        }
        case 'stop':
          if (service.state(guest).mode === 'record') {
            savedId = service.finish(guest, String(options.name || '').trim().slice(0, 40) || '鼠标记忆');
          } else {
            service.stop(guest);
          }
          break;
        case 'remove': service.remove(options.script); broadcast('operation-recording-changed'); break;
        default: throw new Error('未知的录制操作');
      }
      if (recorder !== service) throw new Error('鼠标记忆已关闭');
      return { ...service.state(guest), savedId };
    });
    handle('import-battle-status', async event => {
      if (!launcher || launcher.isDestroyed() || event.sender !== launcher.webContents)
        throw Error('请从启动器导入战斗状态名称');
      const choice = await dialog.showOpenDialog(launcher, {
        title:'选择原版 2.4.0 的 app.asar 或 2.3.3 的 battle-status-catalog.json',
        properties:['openFile'], filters:[{name:'战斗状态数据',extensions:['asar','json']}]
      });
      if (choice.canceled || !choice.filePaths.length) return null;
      try { battleCatalog.install(choice.filePaths[0]); }
      catch { return '导入失败，请检查文件版本和数据目录写入权限。原有状态名称已保留。'; }
      return '已导入 1,734 条状态，其中 1,490 条有名称。重新打开游戏标签后生效。';
    });
    handle('import-ultimate-videos', async event => {
      if (!videoCache) throw new Error('奥义视频清单不可用');
      const win = BrowserWindow.fromWebContents(event.sender);
      const choice = await dialog.showOpenDialog(win, {
        title: '导入奥义视频', properties: ['openFile'], filters: [{ name: '奥义视频压缩包', extensions: ['zip'] }]
      });
      if (choice.canceled || !choice.filePaths.length) return null;
      return videoCache.importArchive(choice.filePaths[0]);
    });
    function cacheOwner(event,inspect=false){
      if(!launcher||launcher.isDestroyed()||event.sender!==launcher.webContents)throw Error('请从启动器管理缓存');
      if(clearing)throw Error('请等待缓存清理完成');
      if(launching&&!inspect)throw Error('请等待游戏启动完成');
    }
    handle('clear-video-cache',event=>{
      cacheOwner(event);
      if(games.size)throw Error('请先关闭所有游戏窗口，再清理奥义视频缓存');
      if(!videoCache)throw Error('视频缓存不可用');
      videoCache.clear();
      return true;
    });
    handle('clear-cache',async(event,mode='web')=>{
      cacheOwner(event,mode==='inspect');
      if(!['inspect','web','legacy'].includes(mode))throw Error('缓存操作无效');
      const inspect=mode==='inspect';
      if(!inspect&&games.size)throw Error('请先关闭所有游戏窗口，再清理缓存');
      if(mode==='legacy'){
        const result=await dialog.showMessageBox(launcher,{type:'warning',message:'删除旧临时标签分区？',
          detail:'这些旧分区的 Cookie 和本地数据也会删除。保留角色登录分区。',buttons:['取消','删除旧分区'],defaultId:0,cancelId:0});
        if(result.response!==1)return null;
        cacheOwner(event);
        if(games.size)throw Error('请先关闭游戏窗口');
      }
      if(!inspect)clearing=true;
      try{
        const measure=async ses=>{
          if(!inspect)return clearSessionCache(ses);
          try{const size=await ses.getCacheSize();return Number.isFinite(size)&&size>=0?size:null;}catch{return null;}
        };
        const report=await clearPartitionCaches(paths.profile,name=>measure(session.fromPartition('persist:'+name)),mode);
        if(mode!=='legacy'){
          const bytes=await measure(session.defaultSession);
          report.cacheSessions++;
          if(bytes===null)report.unmeasured++;else report.cacheBytes+=bytes;
        }
        if(inspect)report.videoBytes=videoCache?await videoCache.cacheBytes().catch(()=>null):null;
        return report;
      }finally{if(!inspect)clearing=false;}
    });
    on('launcher-minimize', () => launcher && launcher.minimize());
    on('launcher-close', () => launcher && launcher.close());
    homeLaunch = startupAccount.createLaunch({ settings, accounts, guests, loginContexts, officialSessions, createGame });
    on('launch-game', (event, key) => {
      if (event.sender === launcher?.webContents) homeLaunch.launch(key);
    });
    on('min-window', event => BrowserWindow.fromWebContents(event.sender).minimize());
    on('max-window', event => toggleGameMaximize(BrowserWindow.fromWebContents(event.sender), screen));
    on('close-window', event => BrowserWindow.fromWebContents(event.sender).close());
    on('toggle-fullscreen', event => { const win = BrowserWindow.fromWebContents(event.sender); win.setFullScreen(!win.isFullScreen()); });
    const forWindow = (event,card) => officialSessions.cardForWindow(card,guests.get(BrowserWindow.fromWebContents(event.sender)));
    const sendAccounts = event => event.reply('accounts-update', accounts.all().map(card=>forWindow(event,card)), accounts.groups);
    on('get-accounts-window', sendAccounts);
    on('update-account',(event,data)=>{
      if(!data||!data.id||Object.keys(data).some(key=>!['id','password','windowName'].includes(key)))throw new Error('QQ 和区服由游戏识别，不能手动修改');
      accounts.save(data);sendAccounts(event);changed();
    });
    on('remove-account', (event, id) => {
      officialSessions.forget(accounts.find(id), true);
      officialSessions.drain();
      sendAccounts(event);
    });
    handle('clear-weekly-power', (event, id, zone, week) => {
      if (!games.has(BrowserWindow.fromWebContents(event.sender))) throw new Error('请在游戏窗口操作');
      accounts.recordPower(id, zone, null, week);
      broadcast('accounts-changed');
    });
    handle('currency-log', async (event, action, id, payload = {}) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win)) throw new Error('请在游戏窗口查看货币日报');
      if (action === 'openFolder') {
        await require('fs').promises.mkdir(currencyReader.directory, { recursive: true });
        const error = await shell.openPath(currencyReader.directory);
        if (error) throw new Error(error);
        return { ok: true };
      }
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      if (!guest) throw new Error('请先选择游戏标签');
      const login = loginContexts.get(guest);
      if (!login?.qq || !login?.zone || login.revoked || login.unverified?.size) {
        throw new Error('请先进入游戏角色');
      }

      const currentQq = normalizeUin(login.qq);
      const currentZone = String(login.zone);
      const requestedQq = currencyLog.validIdentity(payload.qq, payload.zone) ? String(payload.qq) : currentQq;
      const requestedZone = currencyLog.validIdentity(payload.qq, payload.zone) ? String(payload.zone) : currentZone;
      const qq = requestedQq;
      const zone = requestedZone;
      const date = typeof payload.date === 'string' ? payload.date : currencyLog.currentDayKey();
      // Only a manual refresh of today's active character may request a fresh balance.
      if (action === 'read' && payload.sampleNow === true && qq === currentQq && zone === currentZone &&
          date === currencyLog.currentDayKey() && settings.get('recordCurrencyChanges')) {
        await currency.refresh(id);
        if (guest.isDestroyed() || loginContexts.get(guest) !== login || login.revoked || login.unverified?.size ||
            normalizeUin(login.qq) !== currentQq || String(login.zone) !== currentZone) {
          throw new Error('角色已切换，请重新打开货币日报');
        }
      }
      const enabled = settings.get('recordCurrencyChanges') === true;
      const revision = currencyChanges.revision;
      if (action === 'read' && payload.revision === revision && payload.enabled === enabled) {
        return { unchanged: true };
      }
      const identities = await currencyReader.identities({ qq: currentQq, zone: currentZone });

      if (action === 'dates') {
        return { qq, zone, identities, dates: await currencyReader.dates(qq, zone) };
      }
      if (action !== 'read') throw new Error('不支持的操作');

      const limit = Number.isSafeInteger(payload.limit) && payload.limit > 0 ? payload.limit : 100;
      const { records, total, summary } = await currencyReader.readDay(qq, zone, date, limit);
      return {
        qq, zone, date, identities, enabled, revision, records, total, summary,
        dates: await currencyReader.dates(qq, zone)
      };
    });
    handle('reorder-accounts', (_event, ids) => { accounts.reorder(ids); changed(); return accounts.all(); });
    handle('update-account-group', (_event, action, data) => {
      accounts.updateGroup(action, data); changed();
    });
    handle('reorder-account-group-cards', (_event, groupId, ids) => {
      accounts.reorderGroupCards(groupId, ids); changed();
    });
    handle('account-context-menu', (event, kind, id) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(window)) return null;
      const group = kind === 'group' && accounts.groups.find(entry => entry.id === id);
      const card = kind === 'card' && accounts.find(id);
      if (!group && !card && kind !== 'blank') return null;
      return new Promise(resolve => {
        const item = (label, action, groupId, enabled = true) => ({ label, enabled, click: () => resolve({ action, groupId }) });
        const template = group ? [
          item('更改分组名', 'rename', id),
          item('删除分组', 'delete', id, accounts.groups.length > 1 && !accounts.all().some(account => account.groupId === id)),
          { type: 'separator' }, item('新增分组', 'create')
        ] : card ? [
          item('进入该 QQ 的其他区服', 'other-zone'),
          { label: '更改卡片分组', enabled: accounts.groups.length > 1,
            submenu: accounts.groups.map(entry => item(entry.name.replace(/&/g, '&&'), 'move', entry.id, entry.id !== card.groupId)) }
        ] : [item('新增分组', 'create')];
        Menu.buildFromTemplate(template).popup({ window, callback: () => resolve(null) });
      });
    });
    handle('check-account-switch', (event,id,qq,zoneId,guestId) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const account = accounts.pick(id);
      if (!games.has(win) || !account || account.qq !== qq || typeof zoneId !== 'string')
        throw Error('账号卡已变更，请重试');
      const current = forWindow(event,{...account,zoneId});
      if (current.pending) throw Error('该角色正在重新登录，请确认角色后重试');
      if (current.deviceRemembered && !current.reusableGuests.includes(guestId))
        throw Error('登录会话已变更，请重新打开账号卡');
      return true;
    });
    handle('resolve-account-zone', async (event, accountId, target) => {
      if (!games.has(BrowserWindow.fromWebContents(event.sender))) throw new Error('请在游戏窗口操作');
      const account = accounts.pick(accountId);
      if (!account) throw new Error('账号卡不存在');
      const zone = await resolveAccountZone(target);
      return forWindow(event,{ ...account, ...zone, windowName: accounts.findZone(account.qq, zone.zoneId)?.windowName || '' });
    });
    on('set-account-zone', (_event, id, zone) => { accounts.setZone(id, zone); changed(); });
    on('launch-account-window', (event, payload) => {
      const a = accounts.pick(payload.accountId, payload.zoneId);
      if (a) event.reply('launch-account', forWindow(event,a));
    });
    handle('batch-settings', (event,group) => {
      if(!games.has(BrowserWindow.fromWebContents(event.sender)))throw Error('请在游戏窗口操作');
      const items=accounts.items.filter(card=>group===undefined || card.groupId===group)
        .map(({id,qq,zoneId})=>({id,qq,zoneId}));
      return [items,Number(settings.get('batchInterval'))*1000,Number(settings.get('batchLimit'))];
    });
    handle('batch-card', (event,id,group) => {
      if(!games.has(BrowserWindow.fromWebContents(event.sender)))return null;
      const card=accounts.pick(id);
      return card && (group===undefined || group===card.groupId) ? forWindow(event,card) : null;
    });
    handle('prepare-account', async (event, tabId, accountId, target, mode) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win)) throw new Error('请在游戏窗口操作');
      try {
        return await prepareAccount(win, event, tabId, accountId, target, mode);
      } finally {
        if (accountId && !target) homeLaunch.release(win, accountId);
      }
    });
    async function prepareAccount(win, event, tabId, accountId, target, mode) {
      const generation = hostGeneration.get(win);
      const requestSerial = officialSessions.serial;
      const destination = target ? await resolveAccountZone(target) : null;
      if (win.isDestroyed() || hostGeneration.get(win) !== generation) throw new Error('游戏窗口已关闭或重新加载');
      const card = accountId ? accounts.find(accountId) : null;
      if ((accountId || target) && !card) throw new Error('账号卡不存在');
      const entry = settings.get('gameEntry') === 'qqgame' ? QQGAME : OFFICIAL;
      if ((mode === 'verify-legacy' || mode === 'same-account') &&
          (!card || target || win.webContents !== event.sender)) throw Error('请从账号卡选择登录方式');
      const offer = mode === undefined && card && !target ? officialSessions.loginAlternatives(card) : null;
      const loginMode = mode === undefined && settings.get('rememberOfficialLogin') &&
        !offer?.legacy && !offer?.source ? 'remember' : mode;
      const sourceId = mode?.reentryGuest;
      let plan;
      if (sourceId !== undefined) {
        const guest = [...(guests.get(win) || [])].find(item => !item.isDestroyed() && item.id === sourceId);
        const previous = guest && confirmedEntries.get(guest);
        if (!previous || !card || target || win.webContents !== event.sender || selectedGuests.get(win) !== sourceId ||
            previous.qq !== normalizeUin(card.qq) || previous.zone !== card.zoneId || !isReturnPage(guest.getURL()))
          throw Error('请在转职后返回官网的原角色标签重进');
        plan = officialSessions.prepareReentry(win, tabId, card, loginContexts.get(guest), guest);
      } else {
        try {
          plan = officialSessions.prepare(win, tabId, card, destination || card, loginMode, entry, requestSerial);
        } catch (error) {
          diagnostic.record('loginPrepare');
          throw error;
        }
      }
      if (!plan.chooseLogin) {
        const restored = sourceId === undefined ? await officialSessions.restoreTicket(win, tabId) :
          await officialSessions.restoreReentry(win, tabId);
        if (sourceId !== undefined) log(restored ? '角色重进：新标签已恢复原角色会话，等待官方验证' :
          '角色重进：没有可恢复的会话，等待官方验证');
        if (win.isDestroyed() || hostGeneration.get(win) !== generation) {
          officialSessions.cancel(win, tabId);
          throw new Error('游戏窗口已关闭或重新加载');
        }
      }
      return plan;
    }
    on('cancel-account-tab', (event, tabId) => officialSessions.cancel(BrowserWindow.fromWebContents(event.sender), tabId));
    handle('refresh-game', require('./session-refresh').createRefreshHandler({
      log,
      reentryRole: guest => confirmedEntries.get(guest),
      lookupCard: id => accounts.pick(id),
      resolve(event, id) {
        if (event.sender.isDestroyed()) return;
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!games.has(win) || win.webContents !== event.sender || selectedGuests.get(win) !== id) return;
        const guest = [...(guests.get(win) || [])].find(item => !item.isDestroyed() && item.id === id);
        const ctx = guest && loginContexts.get(guest);
        if (!ctx || ctx.revoked) return;
        const isReady = () => !ctx.unverified.size && visibilityControllers.get(guest)?.hasAuthenticatedPlayer();
        return { win, guest, ctx, isReady, authenticated: !!isReady() };
      },
      confirm: async win => (await dialog.showMessageBox(win, {
        type:'question', message:'无法单独刷新当前游戏，是否刷新整个 QQ 游戏大厅？',
        detail:'重新加载大厅可能需要再次扫码。取消会保留当前页面。',
        buttons:['取消','刷新大厅'], defaultId:0, cancelId:0
      })).response === 1
    }));
    handle('open-official-login', async (event, id, entry, retryCardId, stalled) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const guest = [...(guests.get(win) || [])].find(item => !item.isDestroyed() && item.id === id);
      const ctx = guest && loginContexts.get(guest);
      if (!ctx || ![OFFICIAL, QQGAME].includes(entry)) throw new Error('请先选择游戏标签');
      if (ctx.revoked) throw new Error('此标签的登录已撤销，请关闭标签，从原账号卡重新打开。');
      if (stalled !== undefined) {
        if (retryCardId !== undefined || !games.has(win) || win.webContents !== event.sender ||
            selectedGuests.get(win) !== id || !loadRecovery.take(guest, stalled, visibilityControllers.get(guest)))
          return 'changed';
        log('角色加载较慢，用户选择在原标签打开官方入口');
      }
      if (retryCardId !== undefined) {
        const card = accounts.pick(retryCardId);
        if (!card || !forWindow(event,card).loginGuests?.includes(id))
          throw Error('登录状态已变化，请重新选择角色');
      }
      if (ctx.remembered) {
        if (!officialSessions.beginOfficialLogin(ctx, guest)) throw Error('无法安全切换登录，请稍后重试');
        if (confirmedEntries.get(guest)?.offered) win.webContents.send('reentry-offer', guest.id, null);
        confirmedEntries.delete(guest);
        win.webContents.send('game-authenticated', guest.id, null, false, true);
      }
      await guest.loadURL(entry);
    });
    handle('clear-login-environment', async (_event, id, zone) => {
      const card = accounts.find(id);
      if (!card || (zone && card.zoneId !== String(zone))) return false;
      officialSessions.forget(card, false);
      await officialSessions.drain();
      return true;
    });
    on('get-config', (event, key) => event.reply('config-result', settings.get(key)));
    on('set-config', (event, key, value) => {
      if (!games.has(BrowserWindow.fromWebContents(event.sender))) return;
      if (!['muted', 'audioVolume'].includes(key)) throw new Error('不支持修改此设置');
      publishAudioSetting(key, settings.set(key, value));
    });
    on('set-game-speed', async (event, rate, id) => { await speed.set(rate,speedGuest(event,id)); sendSpeeds(); });
    on('toggle-game-speed', async (event,id) => { await speed.toggle(settings.get('speedToggleRate'),speedGuest(event,id)); sendSpeeds(); });
    on('set-render-zoom',(event,data)=>{
      if(!data||!Number.isFinite(data.zoom)||data.zoom<1||data.zoom>16)return;
      const win=BrowserWindow.fromWebContents(event.sender),guest=webContents.fromId(data.webContentsId);
      if((guests.get(win)||new Set()).has(guest)&&renderScales.has(guest))renderScales.get(guest).setZoom(data.zoom);
    });
    on('show-game-fps', (event, enabled) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!games.has(win) || typeof enabled !== 'boolean') return;
      if (enabled) fpsWindows.add(win);
      else fpsWindows.delete(win);
      syncFpsMonitor(win);
    });
    on('set-tab-throttle', (event, data) => {
      if(!data || !Number.isInteger(data.webContentsId) || typeof data.throttled!=='boolean')return;
      const win = BrowserWindow.fromWebContents(event.sender); const guest = webContents.fromId(data.webContentsId);
      if ((guests.get(win) || new Set()).has(guest) && !guest.isDestroyed()) {
        tabThrottle.request(guest, data.throttled);
        const visible = typeof data.selected === 'boolean' ? data.selected : !data.throttled;
        if (!visible || data.throttled) escortSearch.cancel(visibilityControllers.get(guest));
        if (visible) {
          const previous = visibleGuests.get(win);
          visibleGuests.set(win, guest.id);
          if (previous !== guest.id && win.isVisible() && !win.isMinimized()) guest.invalidate();
        } else if (visibleGuests.get(win) === guest.id) visibleGuests.delete(win);
        if(!data.throttled)selectedGuests.set(win,guest.id);
        else if(selectedGuests.get(win)===guest.id)selectedGuests.delete(win);
        if (fpsWindows.has(win)) syncFpsMonitor(win);
        power.sync();
        currency.sync();
        awakening.foregroundChanged();
        recorder?.foregroundChanged();
        rounds.checkForeground();
        if(scheduler)scheduler.schedule();
      }
    });
    on('send-escape-to-guest', (event, id) => {
      const win = BrowserWindow.fromWebContents(event.sender); const guest = webContents.fromId(id);
      if (!(guests.get(win) || new Set()).has(guest)) return;
      forwardedEscape.add(id);
      guest.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); guest.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      setTimeout(() => forwardedEscape.delete(id), 100);
    });
  }
  let automationQueue = Promise.resolve();
  const automationCalls = new Map();
  let automationCallId = 0;
  function commandGame(command) {
    const windows = [...games].filter(win => !win.isDestroyed());
    if (windows.length !== 1) throw new Error('Easy++ 需要且只能有一个游戏窗口');
    const win = windows[0];
    return new Promise((resolve, reject) => {
      const id = ++automationCallId;
      const timer = setTimeout(() => {
        automationCalls.delete(id); reject(new Error('游戏窗口未响应 Easy++ 指令'));
      }, 10000);
      automationCalls.set(id, { resolve, reject, timer, sender: win.webContents });
      win.webContents.send('easyplusplus-command', id, command);
    });
  }
  let resolveAutomationReady;
  const automationReady = new Promise(resolve => { resolveAutomationReady = resolve; });
  function showLauncherWhenReady() {
    automationReady.then(() => { if (!quitting) showLauncher(); });
  }
  function launchAutomation(launch) {
    automationQueue = automationQueue.then(async () => {
      await automationReady;
      if(clearing){
        const message='正在清理缓存，请在清理结束后重新启动 Easy++。';
        throw Error(message);
      }
      launching=true;
      try {
        await easyplusplus.openGame({
        games, speed, settings, qualityControllers, updateRenderConfig, broadcast, sendSpeeds, createGame, launcher
        });
      } finally { launching=false; }
      easyplusplus.complete(launch, { success: true, pid: process.pid });
      log('Easy++：高画质、自适应、标签页单独变速已设置，游戏窗口已最大化');
    }).catch(error => {
      log('Easy++ 自动启动失败：' + error.message);
      if(!launch.receipt && !quitting)dialog.showErrorBox('暂时无法启动 Easy++',error.message);
      try { easyplusplus.complete(launch, { success: false, error: error.message }); }
      catch (writeError) { log('Easy++ 启动结果写入失败：' + writeError.message); }
    });
    return automationQueue;
  }
  app.on('second-instance', (_event, args) => {
    if (!app.isReady()) return;
    const launch = easyplusplus.request(args);
    if (launch) launchAutomation(launch);
    else showLauncherWhenReady();
  });
  app.on('window-all-closed', () => {});
  app.on('activate', showLauncherWhenReady);
  let quitting = false;
  app.on('before-quit', event => {
    if (!closeGuard.allowQuit(event)) return;
    quitting = true;
    officialSessions?.disarmForQuit();
    cdnPreview.stop();
    audioVolume.stop();
    if(scheduler)scheduler.stop();if (speed) speed.stop(); if (videoCache) videoCache.stop();
  });
  app.once('will-quit',()=>boss.destroy());
  app.whenReady().then(async () => {
    try {
      videoCache = new VideoCache({ directory: paths.media, resources: resource('videos'), log,
        manifest: JSON.parse(require('./runtime-files').readComponent(resource(), 'videos/manifest.json').toString('utf8')) });
      videoCache.enabled = settings.get('h264Cache');
      videoCache.minimal = settings.get('minimalBattle');
      if (videoCache.enabled || videoCache.minimal) await videoCache.start();
    } catch (_) { log('奥义缓存：预置资源不可用，使用官方原片'); }
    requestRouter = new RequestRouter(videoCache);
    const vault = new Vault(paths.accounts, protectLocal);
    const saved = await vault.readForStartup(() => clearRestoredGameSessions(paths.profile, name => session.fromPartition(name)));
    const {partitions,layout} = await inspectAccountPartitions(paths.profile);
    partitionLayout = layout;
    const inspection = require('./legacy-profile').inspectUpgrade(saved, partitions,
      pendingLocal => require('./runtime-source').upgradedFromOriginal(resource(), pendingLocal));
    const migration = confirmLegacyUpgrade(saved, dialog, inspection);
    if (!migration) return app.quit();
    upgradeState = inspection.state;
    const preserve = migration === 'preserve';
    accounts = new Accounts(vault, saved, partitions, preserve || inspection.state === 'native' ? inspection.candidates : undefined, preserve);
    for (const state of new Set(accounts.originalStatus.values())) {
      const label = require('./login-diagnostics').localStatusLabel(state);
      if (label) log('本机续登检查：' + label);
    }
    officialSessions = new OfficialSessions(accounts, name => session.fromPartition(name), changed, log, paths.profile, diagnostic.record, diagnostic.loginStep);
    try {
      const backups = vault.sanitizeMigrationBackups();
      if (backups.sanitized) log('已清理历史账号迁移备份中的登录凭证及密码');
      if (backups.failed) {
        log('部分账号迁移备份无法安全处理，请检查本地备份');
        dialog.showMessageBoxSync({ type: 'warning', message: '部分账号迁移备份无法安全处理', detail: '这些备份可能仍包含旧登录凭证或密码。请妥善保管，不要交给他人。' });
      }
    } catch (_) {
      log('检查历史账号迁移备份失败');
      dialog.showMessageBoxSync({ type: 'warning', message: '无法检查历史账号迁移备份', detail: '旧备份可能仍包含登录凭证或密码，请妥善保管。' });
    }
    try { require('./backup-center').daily(accounts); }
    catch (_) {
      backupWarning = '本次启动的自动备份或清理未完成，请核对备份日期。';
      log(backupWarning);
    }
    await officialSessions.drain();
    publishCards();
    speed = new SpeedControl(app, resource, paths.temp, log);
    speed.mode=settings.get('speedMode');speed.onUpdate=sendSpeeds;
    scheduler=new ForegroundScheduler(app,speed,activeGuest,log);
    registerIpc();
    const control = easyplusplusControl.listen(async command => {
      const cards = easyplusplusControl.catalog(accounts);
      if (command.type === 'catalog') return { cards };
      if (command.type === 'open-card') {
        const card = cards.find(item => item.id === command.id);
        if (!card) throw new Error('角色卡不存在');
        return commandGame({ type: 'open-card', account: accounts.pick(card.id) });
      }
      if (command.type === 'select-tab' && Number.isInteger(command.index) && command.index >= 1 && command.index <= 9) {
        return commandGame({ type: 'select-tab', index: command.index });
      }
      if (command.type === 'tabs') return commandGame({ type: 'tabs' });
      throw new Error('不支持的 Easy++ 指令');
    }, log);
    app.once('will-quit', () => control.close());
    resolveAutomationReady();
    if(process.argv.includes('--memory-log')){
      const stopMemoryLog=require('./performance-log')(app,paths.logs,()=>({
        windows:games.size, guests:visibilityControllers.size,
        daily:[...visibilityControllers.values()].filter(c=>c.dailyQueue?.active).length,
        replayWrites:[...visibilityControllers.values()].filter(c=>c.battleReplays?.busy).length
      }),true,()=>dialog.showMessageBox({
        type:'warning', title:'EasyLauncher',
        message:'无法采集或写入内存记录，已停止采样。请检查磁盘空间和日志目录权限后重启。'
      }));
      app.once('will-quit',stopMemoryLog);
    }else if(development&&process.argv.includes('--perf')){
      const stopPerformanceLog=require('./performance-log')(app,paths.logs,()=>({windows:games.size,guests:[...guests.values()].reduce((sum,set)=>sum+set.size,0)}));
      app.once('will-quit',stopPerformanceLog);
    }
    try { boss.bind(settings.get('shortcuts')['boss-key']); } catch(error) { bossError=error.message;log(bossError); }
    await systemIcons.ready;
    tray = new Tray(systemIcons.path(true));
    systemIcons.setTray(tray);
    tray.setToolTip('EasyLauncher');
    trayMenu = require('./tray-menu')({ tray, screen, colors, openLauncher:() => showLauncher(), newGame:() => {
      try { createGame(); }
      catch(error) { dialog.showErrorBox('暂时无法新建游戏窗口',error.message); }
    }, quit:() => app.quit() });
    app.once('will-quit', () => trayMenu.destroy());
    const launch = easyplusplus.request(process.argv);
    if (launch) await launchAutomation(launch);
    else showLauncher();
    cdnPreview.start();
    log('EasyLauncher 已启动；数据目录位于程序目录内');
  }).catch(error => { dialog.showErrorBox('EasyLauncher 无法启动', error.message); app.exit(1); });
}
module.exports = { start };
