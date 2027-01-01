'use strict';
const HOSTS = ['game.huoying.qq.com', 'huoying.qq.com', 'minigame.qq.com'];
const { Wanted } = require('./wanted');
const { WeekendPursuit } = require('./weekend-pursuit');
const { Escort } = require('./escort');
const { Befall } = require('./befall');
const { RankedBattle } = require('./ranked-battle');
const { Arena } = require('./arena');
const { Survival } = require('./survival');
const { NinjaQuiz } = require('./ninja-quiz');
const { SealedNinja } = require('./sealed-ninja');
const { TeamDungeon, Abundance } = require('./team-dungeon');
const { MeowQuiz } = require('./meow-quiz');
const { DailyQueue } = require('./daily-queue');
const { FairyActivity } = require('./fairy-activity');
const { OnlineGifts } = require('./online-gifts');
const { FestivalGifts } = require('./festival-gifts');
const { gameLocation, normalizeUin } = require('./credentials');
const MERCHANT_BINDING = 'easyLauncherMerchantPurchase';
const MERCHANT_PREFERENCE_BINDING = 'easyLauncherMerchantPreference';
const FEATURE_BINDING = 'easyLauncherGameFeature';
const COMBAT_POWER_BINDING = 'easyLauncherCombatPower';
const MAX_INITIALIZATION_CHECKS = 40;
const POTION_HUD_DELAY = 5000;
const POTION_HUD_WAIT = 30000;

function isGamePage(value, hosts) {
  try { return hosts.includes(new URL(value).hostname); }
  catch (_) { return false; }
}

function watchGameFeatures(shop, replay, fps) {
  window.easyReportGameFeature = (kind, value) => window.easyLauncherGameFeature(JSON.stringify([kind, value]));
  const ready = {};
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyVisibilityReady !== 'function') continue;
    if (fps !== null && !ready.fps) {
      try { ready.fps = movie.easyWatchFps?.(fps) === true; }
      catch (_) { ready.fps = false; }
    }
    for (const [kind, callback, enabled, args] of [
      ['shop', 'easyShop', shop, ['', '']],
      ['replay', 'easyBattleReplay', replay, []],
    ]) {
      if (enabled === null || ready[kind]) continue;
      try { ready[kind] = JSON.parse(movie[callback](enabled ? 'watch' : 'watchStop', ...args)).status === 'ok'; }
      catch (_) { ready[kind] = false; }
    }
  }
  return ready;
}

// Runs in each ordinary frame's main world using fixed Flash callbacks.
function applyVisibility(hosts, watchPotions = false, fragmentDetails = true, skillTooltipScroll = true, combatChangeDetails = true, gameFrameRate = 0, showPotionHud = false, watchCombatPower = combatChangeDetails, breakAttrs = true) {
  if (!hosts.includes(location.hostname)) return [];
  const key = '__easyLauncherVisibility1';
  const state = window[key] || (window[key] = { fragments: new WeakMap(), skillScroll: new WeakMap(), combatChange: new WeakMap(), gameFrameRate: new WeakMap(), breakAttrs: new WeakMap(), combatPower: null });
  if (!watchCombatPower && state.combatPower) {
    try { state.combatPower.easyCombatPower('stop', ''); } catch (_) {}
    state.combatPower = null;
  }
  const results = [];
  let ready = false, settled = true;
  for (const movie of document.querySelectorAll('object,embed')) {
    try {
      if (typeof movie.easyVisibilityReady !== 'function' || movie.easyVisibilityReady() !== 'EasyLauncher.visibility.1') continue;
      if (typeof movie.easyCombatChangeDetails === 'function' && state.combatChange.get(movie) !== combatChangeDetails) {
        if (movie.easyCombatChangeDetails(combatChangeDetails) === true) state.combatChange.set(movie, combatChangeDetails);
        else settled = false;
      }
      if (typeof movie.easyBreakAttrs === 'function' && state.breakAttrs.get(movie) !== breakAttrs) {
        if (movie.easyBreakAttrs(breakAttrs) === true) state.breakAttrs.set(movie, breakAttrs);
        else settled = false;
      }
      // The day's gain is kept by the launcher: the movie only reports each change of
      // the current combat power, so the game's limited record list is not involved.
      if (watchCombatPower && typeof movie.easyCombatPower === 'function' && state.combatPower !== movie) {
        window.easyReportCombatPower = window.easyReportCombatPower || (json => {
          try { json = JSON.stringify({ ...JSON.parse(json), url: location.href }); } catch (_) {}
          window.easyLauncherCombatPower(json);
        });
        try { state.combatPower = movie.easyCombatPower('watch', '') === 'ok' ? movie : null; }
        catch (_) { state.combatPower = null; }
      }
      if (typeof movie.easySkillTooltipScroll === 'function' && state.skillScroll.get(movie) !== skillTooltipScroll) {
        if (movie.easySkillTooltipScroll(skillTooltipScroll) === true) state.skillScroll.set(movie, skillTooltipScroll);
        else settled = false;
      }
      if (typeof movie.easyFragmentDetails === 'function' && state.fragments.get(movie) !== fragmentDetails) {
        if (movie.easyFragmentDetails(fragmentDetails) === true) {
          state.fragments.set(movie, fragmentDetails);
          if (fragmentDetails) results.push('fragments-ready');
        } else settled = false;
      }
      if (movie.easyVisibilityRead() !== '{"status":"ready"}') { settled = false; continue; }
      if (showPotionHud && state.potionHudMovie !== movie && typeof movie.easyWatchPotionHud === 'function') {
        if (movie.easyWatchPotionHud()) state.potionHudMovie = movie;
        else results.push('potion-hud-pending');
      }
      if ((state.gameFrameRate.get(movie) ?? 0) !== gameFrameRate) {
        state.gameFrameRate.set(movie, gameFrameRate);
        if (movie.easyGameFrameRate?.(gameFrameRate) !== true) results.push('frame-rate-unavailable');
      }
      if (watchPotions && state.potionMovie !== movie && typeof movie.easyWatchPotionGains === 'function') {
        try {
          window.easyReportPotionGains = (qq, gains) =>
            window.easyLauncherPotionGain(JSON.stringify({ qq, gains, url: location.href }));
          if (movie.easyWatchPotionGains()) {
            state.potionMovie = movie;
            results.push('potion-listening');
          }
        } catch (_) { /* Keep the login and visibility checks independent of the bag listener. */ }
      }
      if (watchPotions && state.potionMovie === movie) results.push('potion-ready');
      ready = true;
      results.push('player-ready');
    } catch (_) { settled = false; results.push('unavailable'); }
  }
  if (ready && settled) results.push('visibility-settled');
  return results;
}

class PlayerVisibility {
  constructor(contents, log, options = {}) {
    this.contents = contents; this.log = log;
    this.fragmentDetailsEnabled = options.fragmentDetailsEnabled || (() => true);
    this.skillTooltipScrollEnabled = options.skillTooltipScrollEnabled || (() => true);
    this.combatChangeDetailsEnabled = options.combatChangeDetailsEnabled || (() => true);
    this.breakAttrsEnabled = options.breakAttrsEnabled || (() => true);
    this.gameFrameRate = options.gameFrameRate || (() => 0);
    this.api = contents.debugger;
    this.hosts = options.hosts || HOSTS; this.contexts = new Set(); this.busy = false; this.revision = 0; this.stopped = false;
    this.timer = null;
    this.initializationChecks = 0;
    this.readyContexts = new Set();
    this.featureContexts = new Map();
    this.probeContexts = new Set();
    this.combatPowerKeys = new Map();
    this.combatPowerOwners = new Map();
    this.combatPowerRate = new Map();
    this.combatPowerWarned = false;
    this.combatPowerKey = options.combatPowerKey || (() => '');
    this.onCombatPowerGain = options.onCombatPowerGain || (() => {});
    this.featureAttempts = 0;
    this.carnival = options.carnival && require('./carnival-reminder').carnivalReminder(options.carnival);
    this.shopEnabled = options.shopEnabled || (() => false);
    this.replayEnabled = options.replayEnabled || (() => false);
    this.fpsVisible = false;
    this.onShopVisibility = options.onShopVisibility || (() => {});
    this.potionContexts = new Set();
    this.officialGameContexts = new Set();
    this.merchantContexts = new Set();
    this.potionAttempts = 0;
    this.waitForLogin = !!options.waitForLogin;
    this.watchMerchantPurchases = options.merchantPurchasesEnabled || (() => false);
    this.onlineGifts = new OnlineGifts(this.api, () => [...this.readyContexts], log);
    this.festivalGifts = new FestivalGifts(this.api, () => [...this.readyContexts], log);
    this.festivalGiftsEnabled = options.festivalGiftsEnabled || (() => false);
    const dailyLog = type => message => { log(message); if (this.dailyQueue) this.dailyQueue.record(type,message); };
    this.sealedNinja = new SealedNinja(this.api, () => [...this.readyContexts], dailyLog('sealed-ninja'));
    this.teamDungeon = new TeamDungeon(this.api, () => [...this.readyContexts], dailyLog('team-dungeon'));
    const {Treasure}=require('./treasure');
    this.treasure=new Treasure(this.api,()=>[...this.readyContexts],dailyLog('treasure'));
    this.abundance = new Abundance(this.api, () => [...this.readyContexts], dailyLog('abundance'));
    this.ninjaQuiz = new NinjaQuiz(this.api, () => [...this.readyContexts], dailyLog('ninja-quiz'));
    this.survival = new Survival(this.api, () => [...this.readyContexts], dailyLog('survival'));
    this.rankedBattle = new RankedBattle(this.api, () => [...this.readyContexts], dailyLog('ranked-battle'));
    this.arena = new Arena(this.api, () => [...this.readyContexts], log);
    this.befall = new Befall(this.api, () => [...this.readyContexts], dailyLog('befall'));
    this.escort = new Escort(this.api, () => [...this.readyContexts], dailyLog('escort'));
    this.weekendPursuit = new WeekendPursuit(this.api, () => [...this.readyContexts], dailyLog('weekend-pursuit'));
    this.wanted = new Wanted(this.api, () => [...this.readyContexts], dailyLog('wanted'));
    const trustTabId = contents.id;
    this.trusteeship = new (require('./trusteeship').Trusteeship)(this.api, () => [...this.readyContexts],
      message => log('游戏标签 ' + trustTabId + '：' + message));
    this.meowQuiz = new MeowQuiz(this.api, () => [...this.readyContexts], options.meowQuizChanged, options.meowQuizRecord, options.meowQuizBank);
    this.dailyQueue = new DailyQueue({sealedNinja:this.sealedNinja,teamDungeon:this.teamDungeon,treasure:this.treasure,abundance:this.abundance,ninjaQuiz:this.ninjaQuiz,survival:this.survival,rankedBattle:this.rankedBattle,befall:this.befall,wanted:this.wanted,weekendPursuit:this.weekendPursuit,escort:this.escort,arena:this.arena,trusteeship:this.trusteeship});
    this.fairyActivity = new FairyActivity(this.api, () => [...this.readyContexts], log);
    this.fairyActivityEnabled = options.fairyActivityEnabled || (() => false);
    this.onlineGiftsEnabled = options.onlineGiftsEnabled || (() => false);
    this.loginConfirmed = false;
    this.navigation = (_event, url, inPlace, isMainFrame) => {
      if (inPlace || (!isMainFrame && !isGamePage(url, this.hosts))) return;
      if (isMainFrame) this.resetRole();
      this.potionAttempts = 0;
      this.revision++; this.startPolling();
    };
    contents.on('did-start-navigation', this.navigation);
    this.message = (_event, method, params) => {
      // The game can be a child frame of the QQ hall. Use the emitting
      // default game context rather than the top-level webview URL.
      if (method==='Runtime.consoleAPICalled' && params.type==='info' &&
          params.args?.[0]?.value==='EasyLauncher:crew-refresh' &&
          this.officialGameContexts.has(params.executionContextId)) {
        options.resource?.diagnostics?.step('refreshRequested');
      }
      this.meowQuiz.onMessage(method, params);
      if (method === 'Runtime.executionContextDestroyed' && this.meowQuiz.contextId === params.executionContextId) {
        this.meowQuiz.stop('游戏页面已变化，喵问答已停止');
      }
      if (method === 'Runtime.executionContextCreated' && params.context.auxData && params.context.auxData.isDefault) {
        if (/^https?:\/\//i.test(params.context.origin) && !isGamePage(params.context.origin, this.hosts)) return;
        this.featureAttempts = 0;
        if (params.context.origin === 'https://game.huoying.qq.com') {
          this.officialGameContexts.add(params.context.id);
          this.potionAttempts = 0;
        }
        this.contexts.add(params.context.id); this.revision++; this.startPolling();
        if (params.context.origin === 'https://game.huoying.qq.com' && this.watchMerchantPurchases()) {
          this.installMerchantBridge(params.context.id);
        }
      }
      if (method === 'Runtime.executionContextDestroyed') {
        if (!this.contexts.delete(params.executionContextId)) return;
        this.potionContexts.delete(params.executionContextId);
        if (this.officialGameContexts.delete(params.executionContextId)) this.carnival?.hide();
        this.merchantContexts.delete(params.executionContextId);
        this.probeContexts.delete(params.executionContextId);
        this.clearCombatPowerContext(params.executionContextId);
        this.readyContexts.delete(params.executionContextId);
        this.featureContexts.delete(params.executionContextId);
        if (this.shopContext === params.executionContextId) this.resetShopWatch();
        if (!this.readyContexts.size) { this.loginConfirmed = false; this.onlineGifts.stop(); this.festivalGifts.stop(); this.fairyActivity.stop(); this.dailyQueue.stop('游戏页面已变化，任务队列已停止'); this.meowQuiz.stop('游戏页面已变化，喵问答已停止'); this.sealedNinja.stop(); this.teamDungeon.stop(); this.treasure.stop(); this.abundance.stop(); this.ninjaQuiz.stop(); this.survival.stop(); this.rankedBattle.stop(); this.arena.stop(); this.befall.stop(); this.wanted.stop(); this.escort.stop(); }
        this.revision++; this.startPolling();
      }
      if (method === 'Runtime.executionContextsCleared') {
        this.resetMerchantPreference();
        this.featureContexts.clear();
        this.carnival?.hide();
        this.resetShopWatch();
        this.festivalGifts.stop();
        this.onlineGifts.stop(); this.fairyActivity.stop(); this.dailyQueue.stop('游戏页面已变化，任务队列已停止'); this.meowQuiz.stop('游戏页面已变化，喵问答已停止'); this.sealedNinja.stop(); this.teamDungeon.stop(); this.treasure.stop(); this.abundance.stop(); this.ninjaQuiz.stop(); this.survival.stop(); this.rankedBattle.stop(); this.arena.stop(); this.befall.stop(); this.wanted.stop(); this.escort.stop();
        this.potionContexts.clear();
        this.officialGameContexts.clear();
        this.merchantContexts.clear();
        this.probeContexts.clear();
        this.combatPowerKeys.clear();
        this.combatPowerOwners.clear();
        this.combatPowerRate.clear();
        this.contexts.clear(); this.readyContexts.clear(); this.loginConfirmed = false;
        this.revision++; this.startPolling();
      }
      if (method === 'Runtime.bindingCalled' && params.name === 'easyLauncherPotionGain' &&
        this.potionContexts.has(params.executionContextId)) options.onPotionGain?.(params.payload);
      if (method === 'Runtime.bindingCalled' && params.name === MERCHANT_BINDING &&
        this.merchantContexts.has(params.executionContextId) && this.watchMerchantPurchases()) {
        options.onMerchantPurchase?.(params.payload);
      }
      if (method === 'Runtime.bindingCalled' && params.name === MERCHANT_PREFERENCE_BINDING &&
        this.merchantContexts.has(params.executionContextId) && this.watchMerchantPurchases()) {
        this.saveMerchantPreference(params);
      }
      if (method === 'Runtime.bindingCalled' && params.name === COMBAT_POWER_BINDING &&
        this.probeContexts.has(params.executionContextId) && this.combatChangeDetailsEnabled()) {
        this.onCombatPower(params);
      }
      if (method === 'Runtime.bindingCalled' && params.name === FEATURE_BINDING &&
        this.readyContexts.has(params.executionContextId) && this.featureContexts.has(params.executionContextId)) {
        let signal;
        try { signal = JSON.parse(params.payload); } catch (_) { return; }
        if (!Array.isArray(signal)) return;
        const [kind, value] = signal;
        if (kind === 'copperMarket' && (value === 'show' || value === 'configure') &&
            this.hasAuthenticatedPlayer() && this.readyContexts.size === 1 &&
            this.officialGameContexts.has(params.executionContextId)) {
          this.copperSettings?.(params.executionContextId, value);
          return;
        }
        if (kind === 'carnival' && this.carnival && this.hasAuthenticatedPlayer() &&
            this.readyContexts.size === 1 && this.officialGameContexts.has(params.executionContextId)) {
          this.carnival.update(value);
        }
        if (kind === 'shop' && typeof value === 'boolean' && this.shopEnabled()) {
          if (value) {
            this.shopContext = params.executionContextId;
            this.onShopVisibility(true);
          } else if (this.shopContext === params.executionContextId) this.resetShopWatch();
        }
        if (kind === 'fps' && this.fpsVisible && Number.isInteger(value) && value > 0) {
          const installed = this.featureContexts.get(params.executionContextId);
          if (!installed.fps) return;
          const time = process.hrtime.bigint();
          const previous = installed.fpsSample;
          installed.fpsSample = { time, frames: value };
          if (previous && value >= previous.frames) {
            const seconds = Number(time - previous.time) / 1e9;
            if (seconds >= 0.25) options.onFps?.(Math.round((value - previous.frames) / seconds));
          }
        }
        if (kind === 'replay' && Number.isInteger(value) && value > 0)
          this.battleReplays?.notify(params.executionContextId);
      }
    };
    this.api.on('message', this.message);
    try { if (!this.api.isAttached()) this.api.attach('1.3'); }
    catch (_) { this.api.removeListener('message', this.message); this.stopped = true; options.resource?.diagnostics?.monitor(false); log('玩家显示：Flash 桥接初始化失败，未修改游戏显示'); return; }
    const { VisibilityResource } = require('./visibility-resource');
    this.resource = new VisibilityResource(contents, log, options.resource);
    this.watchPotions = options.potionLoggingEnabled || (() => !!options.onPotionGain);
    this.api.sendCommand('Runtime.enable').catch(() => { if (!this.stopped) log('玩家显示：Flash 桥接初始化失败'); });
    this.startPolling();
    contents.once('destroyed', () => this.stop());
  }
  resetShopWatch() {
    if (this.shopContext === undefined) return;
    this.shopContext = undefined;
    this.onShopVisibility(false);
  }
  // The movie reports its character and then every change of the current combat
  // power; the launcher only writes them down, each login starts from zero.
  clearCombatPowerContext(contextId) {
    this.combatPowerKeys.delete(contextId);
    this.combatPowerRate.delete(contextId);
    for (const [key, owner] of this.combatPowerOwners) if (owner === contextId) this.combatPowerOwners.delete(key);
  }
  onCombatPower(params) {
    if (typeof params.payload !== 'string' || params.payload.length > 8192) return;
    let event;
    try { event = JSON.parse(params.payload); } catch (_) { return; }
    if (!event || typeof event !== 'object') return;
    const contextId = params.executionContextId;
    if (event.kind === 'probe') {
      const text = String(event.text || '').replace(/[^A-Za-z0-9_.=,: -]+/g, ' ').slice(0, 500);
      this.log('战力增幅：' + text);
      return;
    }
    if (event.kind === 'hello') {
      const key = this.combatPowerKey(event.uin, event.url);
      if (!key) {
        this.combatPowerKeys.delete(contextId);
        for (const [owned, owner] of this.combatPowerOwners) if (owner === contextId) this.combatPowerOwners.delete(owned);
        if (!this.combatPowerWarned) { this.combatPowerWarned = true; this.log('战力增幅：无法识别当前角色，本次不记录'); }
        return;
      }
      this.combatPowerKeys.set(contextId, key);
      if (!this.combatPowerOwners.has(key)) this.combatPowerOwners.set(key, contextId);
      return;
    }
    const key = this.combatPowerKeys.get(contextId);
    if (!key) return;
    if (event.kind === 'reset') { this.log('战力增幅：已进入新的游戏日，记录已清空'); return; }
    if (event.kind !== 'gain') return;
    const owner = this.combatPowerOwners.get(key);
    if (owner === undefined) this.combatPowerOwners.set(key, contextId);
    else if (owner !== contextId) return;
    const now = Date.now(), rate = this.combatPowerRate.get(contextId);
    if (rate && now - rate.start < 1000) {
      if (rate.count >= 4) return;
      rate.count += 1;
    } else this.combatPowerRate.set(contextId, { start: now, count: 1 });
    this.onCombatPowerGain(key, event);
  }
  updateFeatureWatches() {
    if (!this.shopEnabled()) this.resetShopWatch();
    this.featureAttempts = 0;
    this.revision++;
    this.startPolling();
    this.check();
  }
  setFpsVisible(visible) {
    if (this.stopped || this.fpsVisible === visible) return;
    this.fpsVisible = visible;
    for (const installed of this.featureContexts.values()) delete installed.fpsSample;
    this.updateFeatureWatches();
  }
  async syncFeatureWatches(contextId, gameConfirmed = true) {
    let installed = this.featureContexts.get(contextId);
    const shop = gameConfirmed ? this.shopEnabled() : (installed?.shop ?? false);
    const replay = gameConfirmed ? this.replayEnabled() : (installed?.replay ?? false);
    const fps = this.fpsVisible;
    if (!installed) {
      if (!shop && !replay && !fps && !(gameConfirmed && (this.carnival || this.copperSettings))) return true;
      await this.api.sendCommand('Runtime.addBinding', { name: FEATURE_BINDING, executionContextId: contextId });
      if (this.stopped || !this.readyContexts.has(contextId)) return true;
      installed = { shop: false, replay: false, fps: false };
      this.featureContexts.set(contextId, installed);
    }
    const shopChange = shop === installed.shop ? null : shop;
    const replayChange = replay === installed.replay ? null : replay;
    const fpsChange = fps === installed.fps ? null : fps;
    if (shopChange === null && replayChange === null && fpsChange === null) return true;
    const response = await this.api.sendCommand('Runtime.evaluate', {
      contextId, returnByValue: true,
      expression: '(' + watchGameFeatures.toString() + ')(' + [shopChange, replayChange, fpsChange].map(JSON.stringify).join(',') + ')',
    });
    const ready = response.result?.value;
    if (shopChange !== null && ready?.shop) installed.shop = shop;
    if (replayChange !== null && ready?.replay) installed.replay = replay;
    if (fpsChange !== null && ready?.fps) installed.fps = fps;
    return installed.shop === shop && installed.replay === replay && installed.fps === fps;
  }
  startPolling(delay=1000) {
    this.initializationChecks = 0;
    clearTimeout(this.timer);
    this.timer = null;
    this.scheduleCheck(delay);
  }
  scheduleCheck(delay) {
    if (this.stopped || !this.contexts.size || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.check();
    }, delay);
  }
  async installMerchantBridge(contextId) {
    try {
      await this.api.sendCommand('Runtime.addBinding', { name: MERCHANT_BINDING, executionContextId: contextId });
      await this.api.sendCommand('Runtime.addBinding', { name: MERCHANT_PREFERENCE_BINDING, executionContextId: contextId });
      if (this.stopped || !this.contexts.has(contextId)) return;
      this.merchantContexts.add(contextId);
      await this.api.sendCommand('Runtime.evaluate', { contextId, expression: `
        window.easyReportMerchantPurchase = receipt =>
          window.${MERCHANT_BINDING}(JSON.stringify({ ...receipt, url: location.href }));
        window.easyReportMerchantPreference = (enabled, qq) =>
          window.${MERCHANT_PREFERENCE_BINDING}(JSON.stringify({ enabled, qq, url: location.href }));
      ` });
    } catch (_) { this.merchantContexts.delete(contextId); }
  }
  resetMerchantPreference() {
    clearTimeout(this.merchantTimer);
    this.merchantTimer = null;
    this.merchantProfile = null;
    this.merchantSelection = null;
  }
  saveMerchantPreference({ payload, executionContextId }) {
    if (typeof payload !== 'string' || payload.length > 4096) return;
    let change;
    try { change = JSON.parse(payload); } catch (_) { return; }
    const zone = gameLocation(change?.url)?.zone;
    const qq = normalizeUin(change?.qq);
    if (!zone || !qq || typeof change.enabled !== 'boolean') return;
    if (!this.merchantProfile) {
      this.merchantSelection = { qq, zone, contextId: executionContextId, enabled: change.enabled };
      return;
    }
    if (zone !== this.merchantProfile.zone || qq !== this.merchantProfile.qq) return;
    clearTimeout(this.merchantTimer);
    this.merchantTimer = null;
    try { this.merchantProfile.save(change.enabled); }
    catch (_) { this.log('商人体力药水：保存角色勾选状态失败'); }
  }
  bindMerchantPreference(qq, zone, enabled, save) {
    if (this.merchantProfile?.zone === zone && this.merchantProfile.qq === qq) return;
    clearTimeout(this.merchantTimer);
    this.merchantTimer = null;
    const profile = this.merchantProfile = { qq, zone, save };
    const selection = this.merchantSelection;
    this.merchantSelection = null;
    if (selection?.zone === zone && selection.qq === qq && this.merchantContexts.has(selection.contextId)) {
      save(selection.enabled);
      return;
    }
    if (enabled) this.merchantTimer = setTimeout(() => {
      this.merchantTimer = null;
      this.restoreMerchantPreference(profile);
    }, 3000);
  }
  async restoreMerchantPreference(profile) {
    for (const contextId of this.readyContexts) {
      if (this.stopped || this.merchantProfile !== profile || !this.watchMerchantPurchases()) return;
      if (!this.merchantContexts.has(contextId)) continue;
      try {
        const result = await this.api.sendCommand('Runtime.evaluate', { contextId, returnByValue: true, expression: `
          (() => {
            if ((${gameLocation.toString()})(location.href)?.zone !== ${JSON.stringify(profile.zone)}) return false;
            for (const movie of document.querySelectorAll('embed,object')) {
              if (typeof movie.easyMerchantPotions === 'function') return movie.easyMerchantPotions(${JSON.stringify(profile.qq)});
            }
            return false;
          })()` });
        if (result.result?.value === true) return;
      } catch (_) { /* Navigation may remove the frame while restoring. */ }
    }
  }
  resetRole() {
    this.carnival?.hide();
    this.loginConfirmed = false;
    this.revision++;
    this.resetMerchantPreference();
    this.resetShopWatch();
    const report = () => this.log('角色状态已重置，停止旧活动时遇到错误');
    const stop = (activity, reason) => {
      try { Promise.resolve(activity.stop(reason)).catch(report); }
      catch (_) { report(); }
    };
    stop(this.dailyQueue, '角色状态已重置，任务队列已停止');
    stop(this.meowQuiz, '角色状态已重置，喵问答已停止');
    for (const activity of [this.onlineGifts, this.festivalGifts, this.fairyActivity, this.sealedNinja,
      this.teamDungeon, this.treasure, this.abundance, this.ninjaQuiz, this.survival, this.rankedBattle, this.arena,
      this.befall, this.wanted, this.escort, this.weekendPursuit, this.trusteeship]) {
      stop(activity);
    }
    if (this.fairyActivity) this.fairyActivity.completed = new Set();
    this.readyContexts.clear();
  }
  resetCombatPowerBridge() {
    if (this.stopped || !this.contexts || !this.contents || this.contents.isDestroyed()) return;
    for (const contextId of this.contexts) {
      this.api.sendCommand('Runtime.evaluate', { contextId, expression: `(() => {
        for (const movie of document.querySelectorAll('object,embed')) {
          if (typeof movie.easyCombatPower === 'function') movie.easyCombatPower('reset', '');
        }
      })()` }).catch(() => {});
    }
  }
  confirmLogin() {
    if (!this.loginConfirmed) this.potionHudAt = Date.now() + POTION_HUD_DELAY;
    if (!this.loginConfirmed && !this.stopped && this.festivalGiftsEnabled()) this.festivalGifts.start();
    this.loginConfirmed = true;
    this.resetCombatPowerBridge();
    this.updateOnlineGifts();
    this.updateFairyActivity();
    this.revision++;
    this.startPolling();
  }
  updateDisplaySettings() { this.revision++; this.startPolling(75); }
  updateFairyActivity() {
    if (this.fairyActivityEnabled() && this.loginConfirmed && !this.stopped) this.fairyActivity.start();
    else this.fairyActivity.stop();
  }
  updateOnlineGifts() {
    if (this.onlineGiftsEnabled() && this.loginConfirmed && !this.stopped) this.onlineGifts.start();
    else this.onlineGifts.stop();
  }
  startPotionLogging() {
    this.potionAttempts = 0;
    this.revision++;
    this.startPolling();
    this.check();
  }
  stopPotionLogging() {
    this.revision++;
    for (const contextId of this.contexts) {
      this.api.sendCommand('Runtime.evaluate', { contextId, expression: `(() => {
        for (const movie of document.querySelectorAll('object,embed')) {
          movie.easyStopPotionGains?.();
          movie.easyStopPotionHud?.();
        }
        const state = window.__easyLauncherVisibility1;
        if (state) { delete state.potionMovie; delete state.potionHudMovie; }
      })()` }).catch(() => {});
    }
  }
  hasAuthenticatedPlayer() { return this.loginConfirmed && this.hasPlayerModel(); }
  hasPlayerModel() { return !this.stopped && !this.contents.isDestroyed() && this.readyContexts.size > 0; }
  async check() {
    if (this.busy || this.stopped || this.contents.isDestroyed()) return;
    this.busy = true;
    const revision = this.revision;
    // The game initializes its inventory during login. Install only a passive
    // listener after the login controller has confirmed the playable model.
    const watchPotions = this.watchPotions() && (!this.waitForLogin || this.loginConfirmed);
    const watchCombatPower = this.combatChangeDetailsEnabled() && (!this.waitForLogin || this.loginConfirmed);
    const untilPotionHud = watchPotions && this.waitForLogin ? this.potionHudAt - Date.now() : 0;
    const showPotionHud = watchPotions && untilPotionHud <= 0;
    let settled = false, pending = false, potionReady = false, featuresPending = false;
    let potionHudPending = false;
    let delay = 1000, retry = true;
    try {
      for (const contextId of this.contexts) {
        if (revision !== this.revision || this.stopped) break;
        try {
          if (watchPotions && this.officialGameContexts.has(contextId) && !this.potionContexts.has(contextId)) {
            try {
              await this.api.sendCommand('Runtime.addBinding', { name: 'easyLauncherPotionGain', executionContextId: contextId });
              if (!this.stopped && this.contexts.has(contextId)) this.potionContexts.add(contextId);
            } catch (_) { /* Navigation can destroy the context before the binding is installed. */ }
          }
          if (revision !== this.revision || this.stopped) break;
          if (watchCombatPower && this.officialGameContexts.has(contextId) && !this.probeContexts.has(contextId)) {
            try {
              await this.api.sendCommand('Runtime.addBinding', { name: COMBAT_POWER_BINDING, executionContextId: contextId });
              if (!this.stopped && this.contexts.has(contextId)) this.probeContexts.add(contextId);
            } catch (_) { /* Navigation can destroy the context before the binding is installed. */ }
          }
          const args = [this.hosts, watchPotions && this.potionContexts.has(contextId),
            this.fragmentDetailsEnabled() && (!this.waitForLogin || this.loginConfirmed), this.skillTooltipScrollEnabled(),
            this.combatChangeDetailsEnabled(), this.gameFrameRate(), showPotionHud, watchCombatPower,
            this.breakAttrsEnabled() && (!this.waitForLogin || this.loginConfirmed)];
          const response = await this.api.sendCommand('Runtime.evaluate', {
            contextId, returnByValue: true,
            expression: '(' + applyVisibility.toString() + ')(' + args.map(JSON.stringify).join(',') + ')'
          });
          if (this.stopped || this.contents.isDestroyed()) break;
          const results = response.result && response.result.value;
          if (revision === this.revision && this.contexts.has(contextId) && Array.isArray(results) && results.includes('player-ready')) {
            this.readyContexts.add(contextId);
            const gameConfirmed = !this.waitForLogin || this.loginConfirmed;
            if (this.featureAttempts < 20 && (gameConfirmed || this.fpsVisible || this.featureContexts.get(contextId)?.fps)) {
              try { if (!await this.syncFeatureWatches(contextId, gameConfirmed)) featuresPending = true; }
              catch (_) { featuresPending = true; }
            }
          } else this.readyContexts.delete(contextId);
          if (Array.isArray(results)) {
            if (results.includes('potion-listening')) this.log('体力药水日志：背包监听已就绪');
            if (results.includes('frame-rate-unavailable')) this.log('游戏帧率：无法调整游戏帧率，可刷新游戏标签后重试');
            if (results.includes('fragments-ready')) this.log('碎片明细：礼包说明监听已就绪');

            if (results.includes('potion-ready')) potionReady = true;
            if (results.includes('potion-hud-pending')) potionHudPending = true;
            if (results.includes('player-ready')) {
              if (results.includes('visibility-settled')) settled = true;
              else pending = true;
            }
          }
        } catch (_) { this.readyContexts.delete(contextId); /* Frame may have navigated during evaluation. */ }
      }
      if (revision === this.revision && settled && !pending && (!this.waitForLogin || this.loginConfirmed)) {
        if (featuresPending && ++this.featureAttempts < 20) return;
        if (this.watchPotions() && this.officialGameContexts.size && !potionReady) {
          if (++this.potionAttempts < 30) return;
          this.log('体力药水日志：背包监听未就绪，可刷新游戏标签重试');
        }
        if (untilPotionHud > 0) {
          delay = untilPotionHud;
          return;
        }
        if (potionHudPending && this.loginConfirmed && untilPotionHud > -POTION_HUD_WAIT) return;
        retry = false;
      } else if (revision === this.revision) {
        const checks = ++this.initializationChecks;
        retry = checks < MAX_INITIALIZATION_CHECKS;
        delay = checks < 5 ? 1000 : checks < 10 ? 2000 : 5000;
      }
    } finally {
      this.busy = false;
      if (retry || revision !== this.revision) this.scheduleCheck(delay);
      else {
        clearTimeout(this.timer);
        this.timer = null;
      }
    }
  }
  stop() {
    if (this.stopped) return;
    this.carnival?.reset();
    if(this.battleReplays)this.battleReplays.stop();
    this.festivalGifts.stop();
    this.stopped = true; this.onlineGifts.stop(); this.fairyActivity.stop(); this.dailyQueue.stop('游戏页面已变化，任务队列已停止'); this.meowQuiz.stop('游戏页面已变化，喵问答已停止'); this.sealedNinja.stop(); this.teamDungeon.stop(); this.treasure.stop(); this.abundance.stop(); this.ninjaQuiz.stop(); this.survival.stop(); this.rankedBattle.stop(); this.arena.stop(); this.befall.stop(); this.wanted.stop(); this.escort.stop(); clearTimeout(this.timer); this.timer = null; this.contexts.clear(); this.readyContexts.clear();
    this.merchantContexts.clear();
    this.resetMerchantPreference();
    this.featureContexts.clear();
    this.api.removeListener('message', this.message);
    this.contents.removeListener('did-start-navigation', this.navigation);
    if (this.resource) this.resource.stop();
  }
}
module.exports = { PlayerVisibility, applyVisibility };
