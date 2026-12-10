'use strict';
const SELECT = 'https://huoying.qq.com/server/website/';
const IDENTITY = new Set(['uin', 'p_uin', 'pt2gguin', 'luin', 'ptui_loginuin', 'fake_id']);
const TICKET_NAMES = new Set(['skey', 'uin', 'p_uin', 'p_skey', 'pt2gguin', 'luin', 'ptui_loginuin',
  'openid', 'access_token', 'openkey', 'pf', 'pfkey']);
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

async function applyTicket(session, ticket, qq, now = Date.now() / 1000) {
  if (!ticket || ticket.rejected || (ticket.expiresAt && ticket.expiresAt <= now) || !ticket.skey) return false;
  const cookies = ticket.cookies.filter(cookie => ticketCookie(cookie, qq));
  const padded = qq.padStart(10, '0');
  const defaults = [
    ['.huoying.qq.com', 'skey', ticket.skey], ['.huoying.qq.com', 'uin', 'o0' + padded],
    ['.ptlogin2.qq.com', 'pt2gguin', 'o' + padded], ['.qq.com', 'uin', 'o0' + padded],
    ['.qq.com', 'p_uin', 'o' + padded], ['.qq.com', 'pt2gguin', 'o' + padded], ['.qq.com', 'skey', ticket.skey]
  ];
  const pSkey = cookies.find(cookie => cookie.name === 'p_skey');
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
    const expiry = cookie.expirationDate || ticket.expiresAt;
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

module.exports = { SELECT, IDENTITY, normalizeUin, gameLocation, isSelection, isQQGameHall, captureTicket, sharedTicket, prepareTicket };
