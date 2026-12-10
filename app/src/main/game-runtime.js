'use strict';
const fs = require('fs');
const path = require('path');
const { setFlashLocale } = require('./wine-compat');
const { normalizeUin, gameLocation, IDENTITY, captureTicket } = require('./credentials');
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
  app.commandLine.appendSwitch('disk-cache-size', '1073741824');
  if (settings.get('softwareRender')) app.disableHardwareAcceleration();
  else if (settings.get('forceGpu')) app.commandLine.appendSwitch('ignore-gpu-blacklist');
  app.userAgentFallback = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.141 Safari/537.36';
}
const COOKIE_NAMES = IDENTITY;
function attachLoginMemory(guest, accounts, changed, log, expectedIdentity = () => null, options = {}) {
  let timer, generation = 0, current = '', last = '', stopped = false;
  const confirmLogin = options.confirmLogin || (() => false);
  const delay = options.delay === undefined ? 1500 : options.delay;
  const retryDelay = options.retryDelay === undefined ? 2000 : options.retryDelay;
  const maxAttempts = options.maxAttempts || 150;
  const alive = token => !stopped && !guest.isDestroyed() && token === generation;
  const capture = async (url, token, attempt) => {
    if (!alive(token)) return;
    try {
      // A main.html navigation also happens on failed logins. Wait for the game's player model.
      if (!await confirmLogin()) return;
      if (!alive(token)) return;
      const u = new URL(url), zoneId = gameLocation(url).zone;
      const cookies = (await guest.session.cookies.get({ url: 'https://game.huoying.qq.com/' })).filter(c => COOKIE_NAMES.has(c.name) && c.value && /(^|\.)qq\.com$/.test(c.domain.replace(/^\./, '')));
      if (!alive(token)) return;
      const scoped = cookies.slice().sort((a, b) => b.domain.length - a.domain.length);
      const identity = scoped.find(c => c.name === 'uin') || scoped.find(c => IDENTITY.has(c.name));
      const qq = normalizeUin(identity && identity.value), bound = expectedIdentity();
      if (bound && ((normalizeUin(bound.qq) && normalizeUin(bound.qq) !== qq))) {
        if (attempt === 0) log('登录 QQ 身份不符，未保存或覆盖账号');
        return;
      }
      if (!qq || !await confirmLogin() || !alive(token)) return;
      const ticket = captureTicket(url, qq, await guest.session.cookies.get({}));
      if (!alive(token)) return;
      if (options.onAuthenticated) options.onAuthenticated(qq, zoneId);
      if (accounts.rememberLogin(qq, zoneId, u.searchParams.get('sServerName'), ticket, bound?.partition)) {
        changed(); log(ticket ? '游戏登录已确认，已保存区服进服凭证' : '游戏登录已确认，已新增账号区服卡片');
      }
      last = url;
      if (options.onLoginSaved) options.onLoginSaved();
    } catch (_) { log('保存账号或进服凭证失败'); }
    finally {
      if (alive(token) && last !== url) {
        if (attempt + 1 < maxAttempts) timer = setTimeout(() => capture(url, token, attempt + 1), retryDelay);
        else { current = ''; log('未确认游戏角色身份，已保留原账号数据；可继续使用当前登录会话'); }
      }
    }
  };
  const observe = url => {
    if (!/^https:\/\/game\.huoying\.qq\.com\/main\.html(?:\?|$)/i.test(url) || url === last || url === current) return;
    if (!gameLocation(url)) return;
    clearTimeout(timer); current = url; const token = ++generation;
    timer = setTimeout(() => capture(url, token, 0), delay);
  };
  // Subframe login redirects must not cancel the main game's capture attempt.
  guest.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) { generation++; current = ''; last = ''; clearTimeout(timer); }
  });
  for (const name of ['did-navigate', 'did-navigate-in-page', 'did-frame-navigate']) guest.on(name, (_event, url) => observe(url));
  guest.once('destroyed', () => { stopped = true; generation++; clearTimeout(timer); });
}
module.exports = { OFFICIAL, QQGAME, isGameUrl, configureRuntime, attachLoginMemory };
