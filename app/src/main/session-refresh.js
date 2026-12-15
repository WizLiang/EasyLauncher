'use strict';
const { gameLocation, isQQGameHall, loginRoute } = require('./credentials');

function isReturnPage(value) {
  try {
    const url = new URL(value);
    // The landing page only identifies the site we are leaving. Never reuse its
    // path, query or fragment to construct the HTTPS game destination.
    return ['https:', 'http:'].includes(url.protocol) && url.hostname === 'huoying.qq.com' &&
      !url.port && !url.username && !url.password;
  } catch { return false; }
}

function roleEntry(role) {
  const route = loginRoute(role.route?.source, role.route?.connect);
  const url = new URL('https://game.huoying.qq.com/main.html');
  url.searchParams.set('sFrom', route?.source || 'website');
  url.searchParams.set('sServerID', role.zone);
  url.searchParams.set('zone_id', role.zone);
  if (route?.connect !== undefined) url.searchParams.set('iUseQQConnect', route.connect);
  return url.href;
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

function createRefreshHandler({ resolve, confirm, log, reentryRole, lookupCard }) {
  const busy = new WeakSet();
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
    const returning = reenter && isReturnPage(initial);
    const matches = () => {
      const card = typeof cardId === 'string' && lookupCard(cardId);
      return role && role === reentryRole(guest) && card && role.qq === card.qq && role.zone === card.zoneId &&
        ctx.qq === role.qq && zone === role.zone && /^\d{1,8}$/.test(zone) && !ctx.switchingZone &&
        (returning ? ctx.fixedRole && ctx.unverified.size === 1 && ctx.unverified.has(guest) :
          !ctx.unverified.size && (isQQGameHall(initial) || gameLocation(initial)?.zone === zone));
    };
    let changed = false;
    const navigation = (_e, _url, inPlace) => { if (!inPlace) changed = true; };
    const valid = () => !changed && !guest.isDestroyed() && !ctx.revoked && ctx.zone === zone &&
      guest.getURL() === initial && resolve(event, id)?.guest === guest && (reenter ? matches() : !authenticated || target.isReady());
    busy.add(guest);
    guest.on('did-start-navigation', navigation);
    try {
      if (returning) {
        if (!valid()) { log('角色重进：原标签或角色状态已变化，取消重进'); return 'cancel'; }
        log('角色重进：从官网请求原区服，等待官方验证');
        try { await guest.loadURL(roleEntry(role)); }
        catch { return 'uncertain'; }
        return 'outer';
      }
      if (isQQGameHall(initial)) {
        const status = (authenticated || reenter) ? await refreshHall(guest, zone, valid) : 'ask';
        log('游戏刷新：' + ({frame:'已请求刷新游戏内页',uncertain:'内页刷新结果待确认，未重试',cancel:'页面已变化',ask:'未能定位唯一游戏内页'})[status]);
        if (status !== 'ask') return status;
        if (!valid()) return 'cancel';
        if (reenter) return 'unavailable';
        if (!await confirm(target.win)) return 'declined';
      }
      if (!valid()) return 'cancel';
      log('游戏刷新：普通页面重载');
      guest.reload();
      return 'outer';
    } finally {
      guest.removeListener('did-start-navigation', navigation);
      busy.delete(guest);
    }
  };
}
module.exports = { createRefreshHandler, findGameFrame, isReturnPage };
