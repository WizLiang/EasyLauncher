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
const { prepareTicket, normalizeUin } = require('./credentials');
const { Accounts } = require('./accounts');
const { resolveAccountZone } = require('./account-zones');
const { isTemporaryGamePartition, listQqPartitions, clearSessionAuthCookies, clearRestoredGameCookies, clearPartitionCaches, clearSessionCache } = require('./game-partitions');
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
const { OFFICIAL, QQGAME, attachLoginMemory } = require('./game-runtime');
const easyplusplus = require('./easyplusplus-launch');
const easyplusplusControl = require('./easyplusplus-control');

function start({ app, paths, settings, resource }) {
  const development = !app.isPackaged && process.env.EASYLAUNCHER_DEV_SESSION === '1';
  const log = require('./logger')(paths.logs);
  const audioVolume = new AudioVolume(resource('native', 'easy-audio-volume.exe'), settings.get('audioVolume'), log);
  const meowQuizBank = require('./meow-quiz-bank').createMeowQuizBank(path.join(paths.root, 'meow-quiz-learned.json'), log);
  const onPotionGain = require('./potion-gain-log').createPotionGainLog(paths.root, log);
  const onMerchantPurchase = require('./merchant-purchase-log').createMerchantPurchaseLog(paths.root, log);
  const merchantPotions = require('./merchant-potion-preferences').merchantPotionPreferences(path.join(paths.root, 'merchant-potions.json'));
  const renderer = name => path.join(__dirname, '../renderer', name);
  const preload = path.join(__dirname, '../preload/bridge.js');
  let launcher = null, tray = null, trayMenu = null, accounts, speed, scheduler, videoCache, requestRouter;
  let windowSlot = 0;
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
  const selectedGuests = new Map();
  const visibleGuests = new WeakMap();
  let recorder;
  let updateCheck, updateShown = false;
  const activeGuest = () => {
    for(const win of games)if(!win.isDestroyed() && win.isFocused() && win.isVisible() && !win.isMinimized())return selectedGuests.get(win);
    return null;
  };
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
  const sessionIdentities = new WeakMap();
  const temporaryGameSessions = new WeakSet();
  const preparingSessions = new WeakMap();
  const forwardedEscape = new Set();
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
      gradient: t.bg, mode, followSystem: settings.get('followSystem') };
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
  const EXPIRY_RETRY_MS = 60 * 1000;
  const deferredSessionClears = new Map();
  const qqClearGenerations = new Map();
  const isSessionActive = ses => [...guests.values()].some(set => [...set].some(g => !g.isDestroyed() && g.session === ses));
  let partitionRetryTimer = null;
  function bumpQqGeneration(qq) {
    const next = (qqClearGenerations.get(qq) || 0) + 1;
    qqClearGenerations.set(qq, next);
    return next;
  }
  function schedulePartitionClearRetry() {
    if (quitting || !accounts || partitionRetryTimer || !accounts.pendingPartitionOwners.length) return;
    partitionRetryTimer = setTimeout(() => {
      partitionRetryTimer = null;
      if (quitting || !accounts) return;
      for (const qq of [...accounts.pendingPartitionOwners]) {
        purgeQqPartitions(qq).catch(() => log('重试清理账号分区登录态失败'));
      }
    }, EXPIRY_RETRY_MS);
    partitionRetryTimer.unref?.();
  }
  async function purgeQqPartitions(qq, expectedGen) {
    const normalized = normalizeUin(qq);
    if (!normalized) return;
    const gen = expectedGen !== undefined ? expectedGen : bumpQqGeneration(normalized);
    if (qqClearGenerations.get(normalized) !== gen) return;
    let partitions;
    try {
      const knownZones = accounts ? accounts.items.filter(a => normalizeUin(a.qq) === normalized).map(a => a.zoneId) : [];
      partitions = await listQqPartitions(paths.profile, normalized, knownZones);
    } catch (_) {
      log('枚举待清理账号分区失败，稍后重试');
      schedulePartitionClearRetry();
      return;
    }
    let allCleared = true;
    let hadFailure = false;
    for (const partition of partitions) {
      const ses = session.fromPartition(partition);
      const clearTask = (preparingSessions.get(ses) || Promise.resolve()).catch(() => {}).then(async () => {
        if (qqClearGenerations.get(normalized) !== gen) return;
        if (!accounts.shouldClearPartition(normalized, partition)) {
          deferredSessionClears.delete(ses);
          return;
        }
        if (isSessionActive(ses)) {
          deferredSessionClears.set(ses, { qq: normalized, gen });
          allCleared = false;
          return;
        }
        await clearSessionAuthCookies(ses);
        const deferred = deferredSessionClears.get(ses);
        if (deferred && deferred.qq === normalized && deferred.gen === gen) {
          deferredSessionClears.delete(ses);
        }
      });
      preparingSessions.set(ses, clearTask);
      try {
        await clearTask;
      } catch (_) {
        allCleared = false;
        hadFailure = true;
        log('清理账号分区登录态失败，稍后重试');
      } finally {
        if (preparingSessions.get(ses) === clearTask) preparingSessions.delete(ses);
      }
    }
    if (allCleared && qqClearGenerations.get(normalized) === gen && accounts) {
      try {
        accounts.acknowledgeClear(normalized);
      } catch (_) {
        hadFailure = true;
      }
    }
    if (hadFailure) schedulePartitionClearRetry();
  }
  let credentialExpiryTimer = null;
  let purgeBroadcastPending = false;
  function scheduleCredentialExpiry(overrideDelayMs) {
    clearTimeout(credentialExpiryTimer);
    credentialExpiryTimer = null;
    if (quitting || !accounts) return;
    let delayMs = overrideDelayMs;
    if (delayMs === undefined) {
      let nextDeadline = 0;
      try {
        nextDeadline = accounts.nextLoginExpiry();
      } catch (_) {
        log('检查登录凭证到期时间失败，稍后重试');
        delayMs = EXPIRY_RETRY_MS;
      }
      if (delayMs === undefined) {
        if (!nextDeadline) return;
        delayMs = Math.min(Math.max(1000, Math.ceil(nextDeadline * 1000 - Date.now()) + 250), 2147483647);
      }
    }
    credentialExpiryTimer = setTimeout(() => {
      if (quitting || !accounts) return;
      try {
        const purged = accounts.purgeExpiredLogins();
        if (!purged.length) scheduleCredentialExpiry();
      } catch (_) {
        log('自动清除到期登录凭证失败，稍后重试');
        scheduleCredentialExpiry(EXPIRY_RETRY_MS);
      }
    }, delayMs);
    credentialExpiryTimer.unref?.();
  }
  function schedulePurgeBroadcast() {
    if (purgeBroadcastPending) return;
    purgeBroadcastPending = true;
    queueMicrotask(() => {
      purgeBroadcastPending = false;
      if (quitting || !accounts) return;
      try { changed(); } catch (_) { log('刷新已清除凭证状态失败'); }
    });
  }
  app.once('will-quit', () => {
    clearTimeout(credentialExpiryTimer);
    clearTimeout(partitionRetryTimer);
  });
  const publishCards = () => easyplusplusControl.publish(paths.root, easyplusplusControl.catalog(accounts));
  const changed = () => { publishCards(); scheduleCredentialExpiry(); broadcast('accounts-changed'); };
  const cardView = a => a || null;
  function trusted(event) { return hosts.has(BrowserWindow.fromWebContents(event.sender)); }
  function failure(event, error) {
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
    win.webContents.on('render-process-gone', () => log('界面渲染进程已退出'));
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
    wc.on('before-input-event', (event, input) => {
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
  function createGame(account = null, dedicatedLayout = false) {
    audioVolume.start();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
    const slot = ++windowSlot;
    const url = settings.get('gameEntry') === 'qqgame' ? QQGAME : OFFICIAL;
    const chrome=viewport.chrome(dedicatedLayout);
    const extraHeight=chrome.top+chrome.bottom,extraWidth=chrome.left+chrome.right;
    const width=Math.min(1440,Math.floor(area.width*.95),Math.floor((area.height*.95-extraHeight)*16/9)+extraWidth);
    const win = makeWindow({ width, height:Math.round((width-extraWidth)*9/16)+extraHeight, minWidth:640, minHeight:dedicatedLayout?404:360+extraHeight, game:true });
    games.add(win); guests.set(win, new Set());
    shortcuts(win.webContents, win);
    win.webContents.on('will-attach-webview', (event, preferences, params) => {
      if (!/^https?:\/\//i.test(params.src || '')) { event.preventDefault(); return; }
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
      const set = guests.get(win); set.add(guest);
      guest.setAudioMuted(true);
      const pageHost = url => {
        try { return new URL(url).hostname || '无主机名'; } catch (_) { return '无主机名'; }
      };
      guest.on('did-start-navigation', (_event, url, inPage, isMainFrame) => {
        if (isMainFrame && !inPage) log(`游戏标签 ${guest.id}：开始加载 ${pageHost(url)}`);
      });
      guest.on('did-frame-navigate', (_event, url, status, _text, isMainFrame) => {
        if (isMainFrame) log(`游戏标签 ${guest.id}：已收到网页 ${pageHost(url)}（HTTP ${status}）`);
      });
      guest.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
        if (code === -3) return;
        log(`游戏标签 ${guest.id}：${isMainFrame ? '主页面' : '内嵌页面'}加载失败 ${pageHost(url)} ${description} (${code})`);
      });
      requestRouter.attach(guest.session);
      const guestSession = guest.session;
      guest.once('destroyed', () => {
        set.delete(guest);
        if (temporaryGameSessions.has(guestSession)) {
          Promise.all([guestSession.clearStorageData(), guestSession.clearCache()])
            .catch(error => log('清理临时游戏会话失败：' + error.message));
        } else {
          const deferred = deferredSessionClears.get(guestSession);
          if (deferred && !isSessionActive(guestSession)) {
            if (qqClearGenerations.get(deferred.qq) === deferred.gen) {
              purgeQqPartitions(deferred.qq, deferred.gen)
                .catch(error => log('清理账号分区登录态失败：' + error.message));
            } else {
              deferredSessionClears.delete(guestSession);
            }
          }
        }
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
      guest.on('did-frame-finish-load', scheduleActiveFlash);
      guest.on('plugin-crashed', scheduleActiveFlash);
      qualityControllers.set(guest, new FlashQuality(guest, settings.get('flashQuality'), log, settings.get('flashRenderMode')));
      renderScales.set(guest,new GameRenderScale(guest,log,easyplusplus.usesLayout(win)||settings.get('renderWidth')==='auto',settings.get('gameRenderDensity')));
      guest.once('destroyed',()=>renderScales.delete(guest));
      visibilityControllers.set(guest, new PlayerVisibility(guest, log, {
        waitForLogin: true,
        onPotionGain: payload => { if (settings.get('recordPotionGains')) onPotionGain(payload); },
        potionLoggingEnabled: () => settings.get('recordPotionGains'),
        onMerchantPurchase,
        shopEnabled: () => settings.get('shopAutoPurchase'),
        replayEnabled: () => settings.get('battleReplayCapture'),
        onShopVisibility: open => { if (!win.isDestroyed()) win.webContents.send('shop-visibility-changed', guest.id, open); },
        fragmentDetailsEnabled: () => settings.get('fragmentDetails'),
        skillTooltipScrollEnabled: () => settings.get('skillTooltipScroll'),
        combatChangeDetailsEnabled: () => settings.get('combatChangeDetails'),
        gameFrameRate: () => settings.get('gameFrameRate'),
        onFps: fps => { if (!win.isDestroyed() && fpsGuests.get(win) === guest) win.webContents.send('game-fps', guest.id, fps); },
        fairyActivityEnabled: () => settings.get('autoFairyActivity'),
        onlineGiftsEnabled: () => settings.get('autoOnlineGifts'),
        festivalGiftsEnabled: () => settings.get('autoFestivalGifts'),
        merchantPurchasesEnabled: () => settings.get('autoMerchantPotions'),
        meowQuizChanged: state => {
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
        resource: { enabled: key => settings.get(key) }
      }));
      const replayController=visibilityControllers.get(guest);
      replayController.battleReplays=new (require('./battle-replay-capture').BattleReplayCapture)(replayController,replayStore,()=>settings.get('battleReplayCapture'),log);
      guest.once('destroyed', () => qualityControllers.delete(guest));
      guest.once('destroyed', () => visibilityControllers.delete(guest));
      attachLoginMemory(guest, accounts, changed, log, () => sessionIdentities.get(guest.session), {
        confirmLogin: () => { const controller = visibilityControllers.get(guest); return !!controller && controller.hasAuthenticatedPlayer(); },
        onAuthenticated: (qq, zoneId) => {
          const card = accounts.findZone(qq, zoneId);
          const controller=visibilityControllers.get(guest);
          if(controller){
            if (settings.get('isolateMapPlayers')) syncMapPlayers(controller);
            if (settings.get('autoMerchantPotions')) {
              const key = qq + ':' + zoneId;
              try { controller.bindMerchantPreference(qq, zoneId, merchantPotions.get(key), enabled => merchantPotions.set(key, enabled)); }
              catch (_) { log('商人体力药水：读取角色勾选状态失败'); }
            }
            controller.dailyProfileReady=Promise.resolve().then(()=>{
              dailyPlans=dailyPlans || new (require('./daily-plans').DailyPlans)(path.join(paths.root,'daily-plans.json'));
              return controller.dailyQueue.bindProfile(dailyPlans,dailyPlans.key(qq,zoneId));
            });
            controller.dailyProfileReady.catch(error=>log('自动日常配置加载失败：'+error.message));
          }
          if (!win.isDestroyed()) win.webContents.send('game-authenticated', guest.id, { qq, zoneId, windowName: card?.windowName });
        },
        onLoginSaved: () => visibilityControllers.get(guest)?.confirmLogin()
      });
      guest.on('render-process-gone', (_event, details) => {
        log(`游戏标签 ${guest.id}：渲染进程退出 ${details.reason} (${details.exitCode})`);
        scheduleActiveFlash();
      });
    });
    win.webContents.once('did-finish-load', () => {
      win.webContents.send('game-info', { game: { name: 'EasyLauncher', url }, development, accounts: accounts.all(), groups: accounts.groups, account:cardView(account),
        windowSlot: slot, flashQuality: settings.get('flashQuality'), renderWidth:settings.get('renderWidth'), easyPlusPlusMode:easyplusplus.usesLayout(win), tabDisplayMode: settings.get('tabDisplayMode'), shortcuts: settings.get('shortcuts'), operationRecording: settings.get('operationRecording'), dailyTasks: settings.get('dailyTasks'), meowQuizAssist: settings.get('meowQuizAssist'), shopAutoPurchase: settings.get('shopAutoPurchase'), isolateMapPlayers: settings.get('isolateMapPlayers') });
      win.webContents.send('theme-update', colors());
      sendSpeeds();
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
        win.webContents.send(message);
        if (event === 'minimize' || event === 'restore') syncFpsMonitor(win);
        if (scheduler) scheduler.schedule();
        if (event === 'restore' || event === 'focus') {
          repaint(); clearTimeout(repaintTimer); repaintTimer = setTimeout(repaint, 300);
        }
      });
    }
    for (const event of ['show', 'hide']) win.on(event, () => { syncFpsMonitor(win); scheduler?.schedule(); });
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
      if (!games.size) {
        audioVolume.stop();
        speed.reset().catch(() => log('还原变速失败'));
        showLauncher();
      }
    });
    win.loadFile(renderer('game.html'));
    return win;
  }
  function registerIpc() {
    ipcMain.on('get-flash-preload-settings', event => {
      event.returnValue = qualityControllers.has(event.sender)
        ? { quality: settings.get('flashQuality'), renderMode: settings.get('flashRenderMode') }
        : null;
    });
    handle('easyplusplus-result', (event, id, result) => {
      const pending = automationCalls.get(id);
      if (!pending || pending.sender !== event.sender) return;
      automationCalls.delete(id); clearTimeout(pending.timer);
      if (result.error) pending.reject(new Error(result.error));
      else pending.resolve(result);
    });
    handle('launcher-state', () => ({ version, runningInWine, settings: settings.all(), appearance: colors(), development, bossError, dataPath: paths.root, themes: Object.fromEntries(Object.entries(THEMES).map(([id, t]) => [id, t.name])), speedAvailable: speed.available(), usageNoticeTitle, usageNotice }));
    handle('open-data', () => shell.openPath(paths.root));
    handle('open-project-home', () => shell.openExternal('https://github.com/WizLiang/EasyLauncher'));
    handle('open-project-releases', () => shell.openExternal('https://github.com/WizLiang/EasyLauncher/releases'));
    handle('open-udon-wiki', () => shell.openExternal('https://udonwiki.net/'));
    handle('check-for-update', async event => {
      if (BrowserWindow.fromWebContents(event.sender) !== launcher) return null;
      const latest = await (updateCheck ||= checkForUpdate(version));
      if (!latest || quitting || event.sender.isDestroyed()) return null;
      const announce = !updateShown;
      updateShown = true;
      return { latest, announce };
    });
    handle('quit', () => app.quit());
    handle('set-setting', async (_event, key, value) => {
      if(key==='speedMode') {
        const previous=settings.get(key); settings.set(key,value);
        try { await speed.setMode(value); } catch(error) {settings.set(key,previous);throw error;}
        sendSpeeds();return settings.all();
      }
      if (key === 'theme' && settings.get('followSystem')) throw new Error('请先关闭主题跟随系统，再选择浅色或暗色');
      const previousShortcuts=settings.get('shortcuts');
      if(key==='shortcuts')boss.bind(shortcutKeys.validate(value)['boss-key']);
      try { settings.set(key, value); } catch(error) { if(key==='shortcuts')boss.bind(previousShortcuts['boss-key']);throw error; }
      if(key==='shortcuts')bossError='';
      if (key === 'theme' || key === 'followSystem') updateTheme();
      if (key === 'shortcuts') broadcast('shortcuts-update', settings.get('shortcuts'));
      if (key === 'tabDisplayMode') broadcast('tab-display-mode-update', value);
      if (key === 'renderWidth') updateRenderConfig();
      if (key === 'gameRenderDensity') {
        for (const controller of renderScales.values()) controller.setDensity(value);
      }
      if (key === 'flashQuality') {
        for (const controller of qualityControllers.values()) controller.set(value);
        broadcast('flash-quality-update', value);
      }
      if (key === 'flashRenderMode') {
        await Promise.all([...qualityControllers.values()].map(controller => controller.setRenderMode(value)));
      }
      publishAudioSetting(key, value);
      if (key === 'isolateMapPlayers') {
        for (const controller of visibilityControllers.values()) syncMapPlayers(controller);
        broadcast('map-players-enabled', value);
      }
      if (key === 'fragmentDetails' || key === 'skillTooltipScroll' || key === 'combatChangeDetails' || key === 'gameFrameRate') {
        for (const controller of visibilityControllers.values()) controller.updateDisplaySettings();
      }
      if (key === 'autoFairyActivity') for (const controller of visibilityControllers.values()) controller.updateFairyActivity();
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
          await Promise.all([controller.sealedNinja.stop('自动日常已关闭'), controller.teamDungeon.stop('自动日常已关闭'), controller.abundance.stop('自动日常已关闭'), controller.ninjaQuiz.stop('自动日常已关闭'), controller.survival.stop('自动日常已关闭'), controller.rankedBattle.stop('自动日常已关闭'), controller.arena.stop('自动日常已关闭'), controller.befall.stop('自动日常已关闭'), controller.wanted.stop('自动日常已关闭'), controller.escort.stop('自动日常已关闭')]);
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
      if (key === 'h264Cache' && videoCache) {
        videoCache.enabled = value;
        if (value) await videoCache.start();
      }
      if (key === 'flashChoice') {
        const result = await dialog.showMessageBox({ title: 'EasyLauncher', message: '设置已保存，重启后生效。', buttons: ['稍后', '立即重启'], defaultId: 0, cancelId: 0 });
        if (result.response === 1) { app.relaunch(); app.quit(); }
      }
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
        return controller.sealedNinja.start();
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
    handle('daily-queue', async (event, action, id, payload) => {
      if (!settings.get('dailyTasks') && !['state','stop'].includes(action)) throw new Error('自动日常未开启');
      const win = BrowserWindow.fromWebContents(event.sender);
      const configurationActions=['create','select','rename','delete'];
      if (!games.has(win) || !['state','save','start','stop','clearActivity',...configurationActions].includes(action)) throw new Error('不支持的操作');
      const guest = [...(guests.get(win) || [])].find(item => item.id === id && !item.isDestroyed());
      const controller = guest && visibilityControllers.get(guest);
      if (!controller) throw new Error('请先选择游戏标签');
      const queue = controller.dailyQueue;
      const needsProfile=['save','start',...configurationActions].includes(action);
      if((action==='state' || needsProfile) && controller.dailyProfileReady)await controller.dailyProfileReady;
      if (action === 'state') return queue.state();
      if(needsProfile && !queue.profile)throw new Error('请先进入角色，自动日常配置会按角色保存');
      if (configurationActions.includes(action)) return queue.configure(action,payload || {});
      if (action === 'save') return queue.save(payload?.items,payload?.trustAfter,payload?.expectedId,payload?.expectedRevision);
      if (action === 'clearActivity') return queue.clearActivity();
      if (action === 'stop') return queue.stop();
      if (!controller.hasAuthenticatedPlayer()) throw new Error('请先进入游戏');
      requireMeowIdle(controller);
      return queue.start(payload?.expectedId);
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
      const service = recorder || (recorder = require('./operation-recorder')(paths.root,
        item => activeGuest() === item.id, () => broadcast('operation-recording-changed')));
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
    handle('import-ultimate-videos', async event => {
      if (!videoCache) throw new Error('奥义视频清单不可用');
      const win = BrowserWindow.fromWebContents(event.sender);
      const choice = await dialog.showOpenDialog(win, {
        title: '导入奥义视频', properties: ['openFile'], filters: [{ name: '奥义视频压缩包', extensions: ['zip'] }]
      });
      if (choice.canceled || !choice.filePaths.length) return null;
      return videoCache.importArchive(choice.filePaths[0]);
    });
    handle('clear-video-cache', () => {
      if (games.size) throw new Error('请先关闭所有游戏窗口，再清理奥义视频缓存');
      if (videoCache) videoCache.clear();
      return true;
    });
    handle('clear-cache', async () => {
      if (games.size) throw new Error('请先关闭所有游戏窗口，再清理缓存');
      const report = await clearPartitionCaches(paths.profile, name => clearSessionCache(session.fromPartition('persist:' + name)));
      const defaultCacheBytes = await clearSessionCache(session.defaultSession);
      report.cacheSessions++;
      if (defaultCacheBytes === null) report.unmeasured++;
      else report.cacheBytes += defaultCacheBytes;
      return report;
    });
    on('launcher-minimize', () => launcher && launcher.minimize());
    on('launcher-close', () => launcher && launcher.close());
    on('launch-game', () => createGame());
    on('min-window', event => BrowserWindow.fromWebContents(event.sender).minimize());
    on('max-window', event => toggleGameMaximize(BrowserWindow.fromWebContents(event.sender), screen));
    on('close-window', event => BrowserWindow.fromWebContents(event.sender).close());
    on('toggle-fullscreen', event => { const win = BrowserWindow.fromWebContents(event.sender); win.setFullScreen(!win.isFullScreen()); });
    const sendAccounts = event => event.reply('accounts-update', accounts.all(), accounts.groups);
    on('get-accounts-window', sendAccounts);
    on('update-account',(event,data)=>{
      if(!data||!data.id||Object.keys(data).some(key=>!['id','password','windowName'].includes(key)))throw new Error('QQ 和区服由游戏识别，不能手动修改');
      accounts.save(data);sendAccounts(event);changed();
    });
    on('remove-account', (event, id) => {
      const orphanedQq = accounts.remove(id);
      if (orphanedQq) purgeQqPartitions(orphanedQq).catch(() => log('清理已删账号分区登录态失败'));
      sendAccounts(event); changed();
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
          item('进入该 QQ 的其他区服', 'other-zone', undefined, accounts.pick(id).loginSaved),
          { label: '更改卡片分组', enabled: accounts.groups.length > 1,
            submenu: accounts.groups.map(entry => item(entry.name.replace(/&/g, '&&'), 'move', entry.id, entry.id !== card.groupId)) }
        ] : [item('新增分组', 'create')];
        Menu.buildFromTemplate(template).popup({ window, callback: () => resolve(null) });
      });
    });
    handle('resolve-account-zone', async (event, accountId, target) => {
      if (!games.has(BrowserWindow.fromWebContents(event.sender))) throw new Error('请在游戏窗口操作');
      const account = accounts.pick(accountId);
      if (!account?.loginSaved) throw new Error('请先用此 QQ 登录任一区服');
      const zone = await resolveAccountZone(target);
      return { ...account, ...zone, windowName: accounts.findZone(account.qq, zone.zoneId)?.windowName || '' };
    });
    on('set-account-zone', (_event, id, zone) => { accounts.setZone(id, zone); changed(); });
    on('launch-account-window', (event, payload) => {
      const a = accounts.pick(payload.accountId, payload.zoneId);
      if (a?.loginSaved) event.reply('launch-account', a);
    });
    on('launch-all-accounts-window', (event, groupId) => {
      for (const account of accounts.all()) {
        if (account.loginSaved && (groupId === undefined || account.groupId === groupId)) event.reply('launch-account', account);
      }
    });
    handle('prepare-account', async (event, partition, accountId, target) => {
      if (!games.has(BrowserWindow.fromWebContents(event.sender))) return null;
      let fallback = settings.get('gameEntry') === 'qqgame' ? QQGAME : OFFICIAL;
      if (!accountId && isTemporaryGamePartition(partition)) temporaryGameSessions.add(session.fromPartition(partition));
      const account = accounts.find(accountId);
      if (target && !accounts.pick(accountId)?.loginSaved) throw new Error('此 QQ 的登录凭证已清除，请先重新登录');
      if (!account) return { url: fallback, fallback };
      const qq = normalizeUin(account.qq);
      const destination = target ? await resolveAccountZone(target) : account;
      const expectedPartition = qq && /^\d{1,8}$/.test(destination.zoneId) ? 'persist:qq-' + qq + '-zone-' + destination.zoneId : null;
      if (target && (!expectedPartition || partition !== expectedPartition)) throw new Error('目标区服已变化，请重新选择');
      if (partition !== expectedPartition && !/^tab-\d+-[\w-]+$/.test(partition || '')) return { url: fallback, fallback };
      const ses = session.fromPartition(partition);
      sessionIdentities.set(ses, { qq, partition });
      const prepare = (preparingSessions.get(ses) || Promise.resolve()).catch(() => {}).then(() => {
        const current = accounts.find(accountId);
        if (!current || current.qq !== account.qq || current.zoneId !== account.zoneId) return { url: fallback };
        // A second tab of the same role may already be using this partition.
        // Preserve the cookies of that live session.
        const inUse = isSessionActive(ses);
        const ticket = accounts.loginFor(current.qq);
        if (target && ticket?.entry?.source === 'qqgame') fallback = QQGAME;
        else if (target && ticket?.entry?.source === 'website') fallback = OFFICIAL;
        return prepareTicket(ses, target ? { ...current, ...destination } : current, ticket, fallback, inUse);
      });
      preparingSessions.set(ses, prepare);
      try { return { ...await prepare, fallback }; }
      finally { if (preparingSessions.get(ses) === prepare) preparingSessions.delete(ses); }
    });
    handle('clear-login-environment', async (_event, id, zone) => {
      const cleared = accounts.clearLogin(id, zone);
      if (!cleared) return false;
      if (typeof cleared === 'string') {
        await purgeQqPartitions(cleared).catch(() => log('清理账号分区登录态失败'));
      }
      changed(); return true;
    });
    on('reject-account-login', (event, id, revision) => {
      const rejectedQq = games.has(BrowserWindow.fromWebContents(event.sender)) && accounts.rejectLogin(id, revision);
      if (rejectedQq) {
        purgeQqPartitions(rejectedQq).catch(() => log('清理失效分区登录态失败'));
        changed();
      }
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
        guest.setBackgroundThrottling(data.throttled);
        const visible = typeof data.selected === 'boolean' ? data.selected : !data.throttled;
        if (visible) {
          const previous = visibleGuests.get(win);
          visibleGuests.set(win, guest.id);
          if (previous !== guest.id && win.isVisible() && !win.isMinimized()) guest.invalidate();
        } else if (visibleGuests.get(win) === guest.id) visibleGuests.delete(win);
        if(!data.throttled)selectedGuests.set(win,guest.id);
        else if(selectedGuests.get(win)===guest.id)selectedGuests.delete(win);
        if (fpsWindows.has(win)) syncFpsMonitor(win);
        awakening.foregroundChanged();
        recorder?.foregroundChanged();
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
      await easyplusplus.openGame({
        games, speed, settings, qualityControllers, updateRenderConfig, broadcast, sendSpeeds, createGame, launcher
      });
      easyplusplus.complete(launch, { success: true, pid: process.pid });
      log('Easy++：高画质、自适应、标签页单独变速已设置，游戏窗口已最大化');
    }).catch(error => {
      log('Easy++ 自动启动失败：' + error.message);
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
  app.on('before-quit', () => {
    quitting = true;
    audioVolume.stop();
    if(scheduler)scheduler.stop();if (speed) speed.stop(); if (videoCache) videoCache.stop();
  });
  app.once('will-quit',()=>boss.destroy());
  app.whenReady().then(async () => {
    try {
      videoCache = new VideoCache({ directory: paths.media, resources: resource('videos'), log });
      videoCache.enabled = settings.get('h264Cache');
      if (videoCache.enabled) await videoCache.start();
    } catch (_) { log('奥义缓存：预置资源不可用，使用官方原片'); }
    requestRouter = new RequestRouter(videoCache);
    const dpapi = resource('native', 'easy-dpapi.exe');
    const vault = new Vault(paths.accounts, (input, decrypt) => protectWindows(input, decrypt, dpapi));
    const saved = await vault.readForStartup(() => clearRestoredGameCookies(paths.profile, name => session.fromPartition(name)));
    accounts = new Accounts(
      vault,
      () => false,
      {
        onPurge: qqs => {
          log('本地登录凭证已满 5 天保留期，已自动清除');
          for (const qq of qqs) {
            purgeQqPartitions(qq).catch(() => log('自动清理到期分区登录态失败'));
          }
          schedulePurgeBroadcast();
        },
        onLoginSaved: qq => {
          if (accounts.pendingPartitionOwners.includes(qq)) purgeQqPartitions(qq).catch(() => schedulePartitionClearRetry());
        }
      }, saved
    );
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
    if (accounts.initialPurgedQQs.length) {
      log('已自动清除超过 5 天保留期的本地登录凭证');
    }
    if (accounts.pendingPartitionOwners.length) {
      for (const qq of [...accounts.pendingPartitionOwners]) {
        await purgeQqPartitions(qq).catch(() => log('自动清理待处理分区登录态失败'));
      }
    }
    publishCards();
    scheduleCredentialExpiry();
    speed = new SpeedControl(app, resource, paths.temp, log);
    speed.mode=settings.get('speedMode');speed.onUpdate=sendSpeeds;
    scheduler=new ForegroundScheduler(app,speed,activeGuest,log);
    registerIpc();
    const control = easyplusplusControl.listen(async command => {
      const cards = easyplusplusControl.catalog(accounts);
      if (command.type === 'catalog') return { cards };
      if (command.type === 'open-card') {
        const card = cards.find(item => item.id === command.id);
        if (!card || !card.available) throw new Error('角色卡不存在或没有保存的登录状态');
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
    if(development&&process.argv.includes('--perf')){
      const stopPerformanceLog=require('./performance-log')(app,paths.logs,()=>({windows:games.size,guests:[...guests.values()].reduce((sum,set)=>sum+set.size,0)}));
      app.once('before-quit',stopPerformanceLog);
    }
    try { boss.bind(settings.get('shortcuts')['boss-key']); } catch(error) { bossError=error.message;log(bossError); }
    await systemIcons.ready;
    tray = new Tray(systemIcons.path(true));
    systemIcons.setTray(tray);
    tray.setToolTip('EasyLauncher');
    trayMenu = require('./tray-menu')({ tray, screen, colors, openLauncher:() => showLauncher(), newGame:() => createGame(), quit:() => app.quit() });
    app.once('will-quit', () => trayMenu.destroy());
    const launch = easyplusplus.request(process.argv);
    if (launch) await launchAutomation(launch);
    else showLauncher();
    log('EasyLauncher 已启动；数据目录位于程序目录内');
  }).catch(error => { dialog.showErrorBox('EasyLauncher 无法启动', error.message); app.exit(1); });
}
module.exports = { start };
