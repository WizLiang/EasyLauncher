'use strict';
const { gameLocation, isQQGameHall, normalizeUin } = require('./credentials');

function isReturnPage(value) {
  try {
    const url = new URL(value);
    // The landing page only identifies the site we are leaving. Never reuse its
    // path, query or fragment to construct the HTTPS game destination.
    return ['https:', 'http:'].includes(url.protocol) && url.hostname === 'huoying.qq.com' &&
      !url.port && !url.username && !url.password;
  } catch { return false; }
}

function findGameFrame(tree, zone) {
  if (!isQQGameHall(tree?.frame?.url)) return null;
  const frames = [...(tree.childFrames || [])], matches = [];
  for (const node of frames) {
    if (gameLocation(node.frame.url)) matches.push(node.frame);
    frames.push(...(node.childFrames || []));
  }
  return matches.length === 1 && gameLocation(matches[0].url).zone === zone ? matches[0] : null;
}

// Keep the hall alive. Never send frame URLs (which may contain login data) over IPC.
async function refreshHall(guest, zone, valid) {
  const command = (method, params = {}) => guest.debugger.sendCommand(method, params);
  let frame, contextId;
  try {
    if (!valid()) return 'cancel';
    const { frameTree } = await command('Page.getFrameTree');
    if (!valid()) return 'cancel';
    frame = findGameFrame(frameTree, zone);
    if (!frame) return 'ask';
    const world = await command('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'easy-refresh' });
    contextId = world.executionContextId;
    if (!Number.isInteger(contextId)) return 'ask';
  } catch { return 'ask'; }
  if (!valid()) return 'cancel';
  // A reload can destroy its own execution context. Never retry a dispatched request as a hall reload.
  try {
    const result = await command('Runtime.evaluate', {
      contextId, returnByValue: true,
      expression: '(()=>{if(window===top||location.href!==' + JSON.stringify(frame.url) +
        ')return false;location.reload();return true;})()'
    });
    return result.result?.value === true ? 'frame' : 'uncertain';
  } catch { return 'uncertain'; }
}

function createRefreshHandler({ resolve, confirm, log, reentryRole, lookupCard, now = () => require("perf_hooks").performance.now() }) {
  const busy = new WeakSet();
  const lastReload = new WeakMap();
  const tracked = new WeakSet();
  return async (event, id, cardId) => {
    const target = resolve(event, id);
    if (!target) return 'cancel';
    if (busy.has(target.guest)) return 'busy';
    const { guest, ctx, authenticated } = target;
    const zone = ctx.zone, initial = guest.getURL();
    // A previous confirmation permits only a user-requested return in the original guest.
    // It never makes a player authenticated or enables automation.
    const reenter = cardId !== undefined;
    const role = reenter && reentryRole(guest);
    const matches = () => {
      const card = typeof cardId === 'string' && lookupCard(cardId);
      return role && role === reentryRole(guest) && card && role.qq === normalizeUin(card.qq) && role.zone === card.zoneId &&
        ctx.qq === role.qq && zone === role.zone && /^\d{1,8}$/.test(zone) && !ctx.switchingZone &&
        !ctx.unverified.size && (isQQGameHall(initial) || gameLocation(initial)?.zone === zone);
    };
    let changed = false;
    const navigation = (_e, _url, inPlace) => { if (!inPlace) changed = true; };
    const valid = () => !changed && !guest.isDestroyed() && !ctx.revoked && ctx.zone === zone &&
      guest.getURL() === initial && resolve(event, id)?.guest === guest && (reenter ? matches() : !authenticated || target.isReady());
    busy.add(guest);
    guest.on('did-start-navigation', navigation);
    try {
      if (isQQGameHall(initial)) {
        const status = (authenticated || reenter) ? await refreshHall(guest, zone, valid) : 'ask';
        log('游戏刷新：' + ({frame:'已请求刷新游戏内页',uncertain:'内页刷新结果待确认，未重试',cancel:'页面已变化',ask:'未能定位唯一游戏内页'})[status]);
        if (status !== 'ask') return status;
        if (!valid()) return 'cancel';
        if (reenter) return 'unavailable';
        if (!await confirm(target.win)) return 'declined';
      }
      if (!valid()) return 'cancel';
      // A completed navigation need not mean Flash has finished loading.
      // Only guard repeated manual refreshes of the same direct game page.
      const pageZone = gameLocation(initial)?.zone;
      const direct = !!pageZone && (!zone || pageZone === zone);
      if (direct && !tracked.has(guest)) {
        tracked.add(guest);
        guest.on('did-start-navigation', (_event, url, inPlace, mainFrame) => {
          if (mainFrame && !inPlace && gameLocation(url)?.zone !== lastReload.get(guest)?.zone)
            lastReload.delete(guest);
        });
      }
      const previous = lastReload.get(guest);
      if (direct && !authenticated && previous?.zone === pageZone && now() - previous.at < 10000) {
        log('游戏刷新：角色加载中，已忽略连续刷新');
        return 'loading';
      }
      if (direct && typeof guest.reloadIgnoringCache === 'function') {
        log('游戏刷新：游戏页跳过缓存重载');
        guest.reloadIgnoringCache();
      } else {
        log('游戏刷新：普通页面重载');
        guest.reload();
      }
      if (direct) lastReload.set(guest, { zone: pageZone, at: now() });
      else lastReload.delete(guest);
      return 'outer';
    } finally {
      guest.removeListener('did-start-navigation', navigation);
      busy.delete(guest);
    }
  };
}
module.exports = { createRefreshHandler, findGameFrame, isReturnPage };
