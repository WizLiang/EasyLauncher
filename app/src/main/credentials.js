'use strict';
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
module.exports = { normalizeUin, gameLocation, isSelection, isQQGameHall };
