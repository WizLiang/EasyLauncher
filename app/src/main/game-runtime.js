'use strict';
const fs = require('fs');
const path = require('path');
const { setFlashLocale } = require('./wine-compat');
const { normalizeUin, gameLocation, loginRoute, isQQGameHall, isSelection } = require('./credentials');
const OFFICIAL = 'https://huoying.qq.com/';
const QQGAME = 'https://minigame.qq.com/plat/social_hall/app_frame/?appid=10190';
function isGameUrl(value) {
  try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && /(^|\.)qq\.com$/.test(u.hostname); } catch (_) { return false; }
}
function configureRuntime(app, settings, resource) {
  setFlashLocale(app.commandLine);
  const version = settings.get('flashChoice') === 'bundled' ? '32_0_0_344' : '34_0_0_376';
  const dll = resource('flash', `pepflashplayer64_${version}.dll`);
  if (!fs.existsSync(dll)) throw new Error('缺少内置 Flash 组件，请重新解压完整程序');
  app.commandLine.appendSwitch('ppapi-flash-path', dll);
  app.commandLine.appendSwitch('ppapi-flash-version', version.replace(/_/g, '.'));
  app.commandLine.appendSwitch('ppapi-flash-Allow-Windows-Sandbox', 'true');
  // Electron 11's PPAPI process has its own sandbox, independent of the webview's sandbox preference.
  // The bundled legacy speed hook cannot load in that process while this sandbox is enabled.
  // Restore the upstream Flash compatibility mode; this does not modify Windows HVCI settings.
  app.commandLine.appendSwitch('no-sandbox');
  // Background guest scheduling is controlled per tab. Global disable-* switches
  // would defeat that policy and keep hidden pages competing with the active game.
  app.commandLine.appendSwitch('disk-cache-size', String(Math.min(2147483647,(Number(settings.get('diskCacheMiB'))||1024)*1048576)));
  if (settings.get('softwareRender')) app.disableHardwareAcceleration();
  else if (settings.get('forceGpu')) app.commandLine.appendSwitch('ignore-gpu-blacklist');
  app.userAgentFallback = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.141 Safari/537.36';
}
// Only the initial direct navigation may fall back. Do not replay a failed
// login, reload a running game or interrupt an embedded login challenge.
const loginHost = /^(?:(?:[a-z0-9-]+\.)*ptlogin2|login|qlogin)\.qq\.com$/i;
function loginFallback(entry) {
  let active = entry === OFFICIAL || entry === QQGAME;
  return value => {
    if (!active) return;
    if (gameLocation(value)) return;
    active = false;
    let u;
    try { u = new URL(value); } catch { return; }
    if (u.protocol !== 'https:' || u.port || u.username || u.password) return;
    if (loginHost.test(u.hostname) ||
        (entry === QQGAME && u.origin === 'https://huoying.qq.com' && u.pathname === '/')) return entry;
  };
}

// An embedded login frame can load in the background. Its presence is
// diagnostic only: never redirect, clear a login or infer rejection here.
function navigationStep(value, main) {
  let url;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
  if (loginHost.test(url.hostname)) return main ? 'loginPage' : 'loginFrame';
  if (isSelection(value)) return 'selectionPage';
  if (main && isQQGameHall(value)) return 'hallPage';
  if (main && url.hostname === 'huoying.qq.com' && url.pathname === '/') return 'homePage';
}

function attachLoginMemory(guest, confirmRole, log, options = {}) {
  let timer, generation = 0, current = '', last = '', notified = '', stopped = false;
  let gameFrame = '', playerSeen = false, authenticated = false;
  const confirmLogin = options.confirmLogin || (() => false);
  const delay = options.delay === undefined ? 1500 : options.delay;
  const retryDelay = options.retryDelay === undefined ? 2000 : options.retryDelay;
  const maxAttempts = options.maxAttempts || 150;
  // The Flash monitor can stop polling before a slow map finishes loading.
  // Only extend observation on the same page while no player has been seen.
  const lateChecks = options.probePlayer ? 20 : 0;
  const lateDelay = options.lateDelay ?? 15000;
  const finalAttempt = maxAttempts + lateChecks - 1;
  const alive = token => !stopped && !guest.isDestroyed() && token === generation;
  const capture = async (url, token, attempt) => {
    if (!alive(token)) return;
    try {
      // A main.html navigation also happens on failed logins. Wait for the game's player model.
      if (!await confirmLogin()) {
        if (!alive(token) || playerSeen) return;
        if (attempt === 30 && attempt + 1 < maxAttempts) options.onLoginStep?.('loadSlow');
        // Schedule the asynchronous Flash check before the next observation,
        // never on the final pass or after a navigation invalidates the page.
        const extended = attempt >= maxAttempts - 1;
        if (attempt < finalAttempt && (extended || (attempt + 1) % 8 === 0))
          options.probePlayer?.();
        return;
      }
      if (!alive(token)) return;
      const u = new URL(url), zoneId = gameLocation(url).zone;
      if (!playerSeen) { options.onLoginStep?.('player'); playerSeen = true; }
      let qq = '';
      // Retained browsers can have stale account hints from a login form.
      // Only accept unambiguous primary identity on the actual game page.
      const strict = options.requirePrimaryIdentity;
      const names = strict ? ['uin','p_uin'] : ['uin','p_uin','pt2gguin','luin','ptui_loginuin','fake_id'];
      if (strict && ['zone_id','sServerID'].some(key => u.searchParams.getAll(key).some(z => z !== zoneId))) {
        options.onLoginStep?.('ambiguous');
        return;
      }
      for (const name of names) {
        const cookies = await guest.session.cookies.get({ url: 'https://game.huoying.qq.com/', name });
        if (!alive(token)) return;
        const identities = cookies.filter(c => c.name === name && /^\.?(?:game\.huoying\.|huoying\.)?qq\.com$/i.test(c.domain))
          .sort((a,b) => b.domain.length - a.domain.length).map(c => normalizeUin(c.value)).filter(Boolean);
        if (!identities.length) continue;
        if (!qq) qq = identities[0];
        if (!strict) break;
        if (identities.some(id => id !== qq)) {
          options.onLoginStep?.('ambiguous');
          return;
        }
      }
      if (!qq) { options.onLoginStep?.('missingIdentity'); return; }
      if (!await confirmLogin() || !alive(token)) return;
      const matched = () => {
        const role = qq + '/' + zoneId;
        if (notified === role) return;
        if (options.onAuthenticated) options.onAuthenticated(qq, zoneId);
        notified = role;
      };
      const route = loginRoute(u.searchParams.get('sFrom'), u.searchParams.get('iUseQQConnect'));
      if (!confirmRole(qq, zoneId, u.searchParams.get('sServerName'), matched, route)) {
        notified = '';
        if (options.onRoleReset) options.onRoleReset();
        last = url;
        options.onLoginIssue?.('loginRejected');
        log('当前登录与账号卡不符，此标签的会话不会绑定到账号卡');
        return;
      }
      matched();
      authenticated = true;
      last = url;
      if (options.onLoginSaved) options.onLoginSaved();
    } catch (_) {
      if (alive(token) && !attempt) {
        options.onLoginIssue?.('loginCheck');
        options.onLoginStep?.('checkFailed');
      }
      log('记录已登录的账号区服失败');
    }
    finally {
      if (alive(token) && last !== url) {
        if (attempt + 1 < maxAttempts) timer = setTimeout(() => capture(url, token, attempt + 1), retryDelay);
        else {
          if (!playerSeen && attempt === maxAttempts - 1) {
            options.onLoginIssue?.('loadTimeout');
            options.onLoginStep?.('loadTimeout');
            log('角色加载超时，尚未检测到角色，无法判断登录是否失效');
          }
          // Only a missing player at the initial deadline opens the extra
          // window. A late player can finish verification within that window.
          if (attempt < finalAttempt && (attempt >= maxAttempts || !playerSeen)) {
            timer = setTimeout(() => capture(url, token, attempt + 1), lateDelay);
          } else {
            current = '';
            if (playerSeen) {
              options.onLoginIssue?.('loginTimeout');
              options.onLoginStep?.('timeout');
              log('角色已加载，但身份尚未确认，请核对官方页面');
            }
          }
        }
      }
    }
  };
  const observe = url => {
    if (url === current || !gameLocation(url)) return;
    if (current && current !== url) {
      last = ''; notified = '';
      if (options.onRoleReset) options.onRoleReset();
    }
    playerSeen = false;
    options.onLoginStep?.('game');
    clearTimeout(timer); current = url; const token = ++generation;
    timer = setTimeout(() => capture(url, token, 0), delay);
  };
  // Subframe login redirects must not cancel the main game's capture attempt.
  guest.on('did-start-navigation', (_event, url, inPlace, isMainFrame, processId, frameId) => {
    const leavingGame = gameFrame && gameFrame === processId + ':' + frameId;
    if (!inPlace && (isMainFrame || leavingGame || gameLocation(url))) {
      generation++; current = ''; last = ''; notified = ''; gameFrame = ''; authenticated = false; clearTimeout(timer);
      if (options.onRoleReset) options.onRoleReset();
    }
  });
  guest.on('did-navigate', (_event, url) => observe(url));
  guest.on('did-navigate-in-page', (_event, url, main, processId, frameId) => {
    const owner = gameFrame ? gameFrame === processId + ':' + frameId : main;
    if (owner && current && !authenticated && !gameLocation(url)) {
      generation++;
      clearTimeout(timer);
      current = '';
      gameFrame = '';
      return;
    }
    observe(url);
  });
  guest.on('did-frame-navigate', (_event, url, _code, _status, _isMain, processId, frameId) => {
    if (!authenticated && !stopped && typeof _isMain === 'boolean') {
      const step = navigationStep(url, _isMain);
      if (step) options.onLoginStep?.(step);
    }
    if (gameLocation(url) && Number.isInteger(processId) && Number.isInteger(frameId)) gameFrame = processId + ':' + frameId;
    observe(url);
  });
  guest.once('destroyed', () => { stopped = true; generation++; clearTimeout(timer); });
}
module.exports = { loginFallback, OFFICIAL, QQGAME, isGameUrl, configureRuntime, attachLoginMemory };
