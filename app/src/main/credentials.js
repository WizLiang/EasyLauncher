'use strict';
const crypto = require('crypto');
const SELECT = 'https://huoying.qq.com/server/website/';
const MAX_CREDENTIAL_TTL = 5 * 24 * 60 * 60;
const IDENTITY = new Set(['uin', 'p_uin', 'pt2gguin', 'luin', 'ptui_loginuin', 'fake_id']);
const TICKET_NAMES = new Set(['skey', 'uin', 'p_uin', 'p_skey', 'pt2gguin', 'luin', 'ptui_loginuin',
  'openid', 'access_token', 'openkey', 'pf', 'pfkey']);
const EXPIRY_COOKIE_NAMES = new Set(['openid', 'access_token', 'uin', 'skey', 'p_skey']);
function gameAuthCookie(cookie) {
  return cookie && /^\.?(?:(?:game\.)?huoying\.)?qq\.com$/i.test(cookie.domain || '');
}
function normalizeUin(value) {
  const raw = String(value === undefined ? '' : value).trim().replace(/^o/i, '');
  if (!/^\d+$/.test(raw)) return '';
  const qq = raw.replace(/^0+/, ''); return /^\d{5,12}$/.test(qq) ? qq : '';
}
function gameLocation(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'game.huoying.qq.com' || url.port || url.username || url.password || url.pathname !== '/main.html') return null;
    const zone = url.searchParams.get('sServerID') || url.searchParams.get('zone_id');
    return /^\d{1,8}$/.test(zone || '') ? { url, zone } : null;
  } catch (_) { return null; }
}
function isSelection(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'huoying.qq.com' && !u.port && !u.username && !u.password && /^\/(?:server\/website|webgame_login\/qqgame)\/(?:index\.s?html?)?$/.test(u.pathname); } catch (_) { return false; }
}
// Only this game's hall wrapper may host a selection page in a child frame.
function isQQGameHall(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'minigame.qq.com' && !u.port && !u.username && !u.password && u.pathname === '/plat/social_hall/app_frame/' && u.searchParams.get('appid') === '10190'; } catch (_) { return false; }
}
function ticketCookie(cookie, qq) {
  if (!cookie || !TICKET_NAMES.has(cookie.name) || typeof cookie.value !== 'string' || !cookie.value) return false;
  if (!/^\.?(?:[a-z0-9-]+\.)*qq\.com$/i.test(cookie.domain || '')) return false;
  return !IDENTITY.has(cookie.name) || normalizeUin(cookie.value) === qq;
}

function captureTicket(url, qq, cookies) {
  const game = gameLocation(url);
  if (!game) return null;
  const kept = cookies.filter(cookie => ticketCookie(cookie, qq));
  const skey = kept.find(cookie => cookie.name === 'skey' && /^\.?game\.huoying\.qq\.com$/i.test(cookie.domain)) ||
    kept.find(cookie => cookie.name === 'skey' && /^\.?(?:huoying\.)?qq\.com$/i.test(cookie.domain));
  if (!skey) return null;
  return { url: game.url.href, skey: skey.value, expiresAt: skey.expirationDate || 0,
    cookies: kept.filter(cookie => cookie.name !== 'skey' || cookie.value === skey.value) };
}

function sharedTicket(ticket, zone) {
  const game = ticket && gameLocation(ticket.url);
  if (!game || game.zone !== zone || !ticket.skey || !Array.isArray(ticket.cookies)) return null;
  const { url, ...credentials } = ticket;
  return { ...credentials, entry: {
    source: game.url.searchParams.get('sFrom'),
    useQQConnect: game.url.searchParams.get('iUseQQConnect')
  } };
}

function ticketDeadline(ticket) {
  if (!ticket || ticket.rejected || !Number.isFinite(ticket.savedAt) || ticket.savedAt <= 0) return 0;
  const deadlines = [ticket.savedAt + MAX_CREDENTIAL_TTL];
  if (Number.isFinite(ticket.expiresAt) && ticket.expiresAt > 0) deadlines.push(ticket.expiresAt);
  for (const cookie of ticket.cookies || []) {
    if (gameAuthCookie(cookie) && EXPIRY_COOKIE_NAMES.has(cookie.name) && Number.isFinite(cookie.expirationDate) && cookie.expirationDate > 0) {
      deadlines.push(cookie.expirationDate);
    }
  }
  return Math.min(...deadlines);
}

function isTicketExpired(ticket, now = Date.now() / 1000) {
  const deadline = ticketDeadline(ticket);
  return !deadline || deadline <= now;
}

function loginSessionFingerprint(ticket) {
  if (!ticket) return '';
  const token = (Array.isArray(ticket.cookies) && ticket.cookies.find(c => gameAuthCookie(c) && c.name === 'access_token' && c.value)?.value) || '';
  const raw = token ? 'qc:' + token : (ticket.skey ? 'qq:' + ticket.skey : '');
  return raw ? crypto.createHash('sha256').update(raw).digest('hex') : '';
}

function sameLoginSession(previous, incoming) {
  const prevFp = loginSessionFingerprint(previous);
  return Boolean(prevFp && prevFp === loginSessionFingerprint(incoming));
}

async function applyTicket(session, ticket, qq, now = Date.now() / 1000) {
  if (!ticket || ticket.rejected || isTicketExpired(ticket, now) || !ticket.skey) return false;
  const hardCap = ticketDeadline(ticket);
  const cookies = ticket.cookies.filter(cookie => ticketCookie(cookie, qq));
  const padded = qq.padStart(10, '0');
  const defaults = [
    ['.huoying.qq.com', 'skey', ticket.skey], ['.huoying.qq.com', 'uin', 'o0' + padded],
    ['.ptlogin2.qq.com', 'pt2gguin', 'o' + padded], ['.qq.com', 'uin', 'o0' + padded],
    ['.qq.com', 'p_uin', 'o' + padded], ['.qq.com', 'pt2gguin', 'o' + padded], ['.qq.com', 'skey', ticket.skey]
  ];
  const pSkey = cookies.find(cookie => gameAuthCookie(cookie) && cookie.name === 'p_skey');
  if (pSkey) defaults.push(['.qq.com', 'p_skey', pSkey.value]);
  for (const [domain, name, value] of defaults) {
    if (!cookies.some(cookie => cookie.name === name && cookie.domain.replace(/^\./, '') === domain.slice(1))) {
      cookies.push({ domain, name, value });
    }
  }
  let applied = false;
  for (const cookie of cookies) {
    if (cookie.name === 'skey' && cookie.value !== ticket.skey) continue;
    const path = cookie.path || '/';
    const host = cookie.domain.replace(/^\./, '');
    const url = new URL('https://' + host);
    url.pathname = path;
    const details = { url: url.href, name: cookie.name, value: cookie.value, path,
      secure: !!cookie.secure, httpOnly: !!cookie.httpOnly };
    if (cookie.domain.startsWith('.')) details.domain = cookie.domain;
    const rawExpiry = cookie.expirationDate || ticket.expiresAt;
    const expiry = rawExpiry > 0 ? Math.min(rawExpiry, hardCap) : 0;
    if (expiry && expiry <= now) continue;
    if (expiry > now) details.expirationDate = expiry;
    try {
      await session.cookies.set(details);
      if (cookie.name === 'skey' && /^(?:game\.)?huoying\.qq\.com$/.test(host)) applied = true;
    } catch (_) { /* Other domains may still accept their cookies. */ }
  }
  return applied;
}

async function prepareTicket(session, account, ticket, fallback, inUse) {
  const qq = normalizeUin(account && account.qq);
  const preferredSource = isQQGameHall(fallback) ? 'qqgame' : 'website';
  if (!qq || !/^\d{1,8}$/.test(account.zoneId) || ticket?.entry?.source !== preferredSource) {
    return { url: fallback };
  }
  const url = new URL('https://game.huoying.qq.com/main.html');
  url.searchParams.set('sFrom', preferredSource);
  url.searchParams.set('zone_id', account.zoneId);
  if (account.zoneName) url.searchParams.set('sServerName', account.zoneName);
  url.searchParams.set('sServerID', account.zoneId);
  if (ticket.entry.useQQConnect !== null) url.searchParams.set('iUseQQConnect', ticket.entry.useQQConnect);
  const applied = !inUse && await applyTicket(session, ticket, qq);
  return { url: url.href, revision: applied ? ticket.revision : null };
}

module.exports = {
  SELECT,
  MAX_CREDENTIAL_TTL,
  IDENTITY,
  normalizeUin,
  gameLocation,
  isSelection,
  isQQGameHall,
  captureTicket,
  sharedTicket,
  ticketDeadline,
  isTicketExpired,
  loginSessionFingerprint,
  sameLoginSession,
  applyTicket,
  prepareTicket
};
