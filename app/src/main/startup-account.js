'use strict';
const { createHash } = require('crypto');
const { normalizeUin } = require('./credentials');

// Older imports may use a non-random card id. Keep both the id and the full
// account number out of settings, and never fall back to a different zone.
function candidates(items) {
  const duplicates = new Set(), seen = new Set();
  const rows = [];
  for (const card of items) {
    const qq = normalizeUin(card.qq);
    const role = qq + '/' + card.zoneId;
    for (const field of ['id:' + card.id, 'role:' + role]) {
      if (seen.has(field)) duplicates.add(field);
      seen.add(field);
    }
    if (qq && card.id && /^[1-9]\d{0,7}$/.test(card.zoneId)) rows.push({ card, qq, role });
  }
  return rows.filter(({card, role}) => !duplicates.has('id:' + card.id) && !duplicates.has('role:' + role))
    .map(({card, qq, role}) => ({
      card, qq, value: createHash('sha256').update(JSON.stringify([card.id, role])).digest('hex')
    }));
}

function choices(items) {
  return candidates(items).map(({ card, qq, value }) => {
    const zone = card.zoneId + '区';
    const alias = card.windowName?.trim() || card.zoneName?.trim() || '';
    const title = alias.startsWith(zone) ? alias : alias ? zone + ' · ' + alias : zone;
    return { value, label: title + ' · 尾号' + qq.slice(-4) };
  });
}

function selected(items, value) {
  return value && candidates(items).find(row => row.value === value)?.card || null;
}

// Repeated clicks can arrive before an official login page has even attached.
// Only focus the exact existing tab. This path must never start another login.
function findOpen(card, guests, contexts, sessions) {
  const qq = normalizeUin(card.qq);
  const matches = ctx => ctx && !ctx.revoked && !ctx.switchingZone && ctx.qq === qq && ctx.zone === card.zoneId;
  for (const [win, pages] of guests) {
    if (win.isDestroyed()) continue;
    for (const guest of pages) {
      if (!guest.isDestroyed() && matches(contexts.get(guest))) return { win, target: { guestId: guest.id } };
    }
    for (const [tabId, plan] of sessions.plans.get(win) || []) {
      if (matches(plan.ctx)) return { win, target: { tabId } };
    }
    for (const [tabId, choice] of sessions.choices.get(win) || []) {
      if (choice.id === card.id && matches(choice)) return { win, target: { tabId } };
    }
  }
  return null;
}

function createLaunch({settings, accounts, guests, loginContexts, officialSessions, createGame}) {
  const opening = new Map();
  // did-finish-load only sends game-info. Keep the window until prepare-account
  // has registered the tab (or failed) so a second click cannot open another.
  function release(win, accountId) {
    for (const [key, entry] of opening) {
      if (entry.win === win && (accountId === undefined || entry.id === accountId)) opening.delete(key);
    }
  }
  function launch(key) {
    const card = key === settings.get('startupAccount') && selected(accounts.items, key);
    if (!card) return createGame();
    const existing = findOpen(card, guests, loginContexts, officialSessions);
    const win = existing?.win || opening.get(key)?.win;
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      if (existing) win.webContents.send('focus-account-tab', existing.target);
      return;
    }
    const next = createGame(key);
    opening.set(key, { win:next, id:card.id });
    const clear = () => release(next);
    next.once('closed', clear);
    next.webContents.once('render-process-gone', clear);
    next.webContents.once('did-fail-load', clear);
  }
  return { launch, release };
}

module.exports = { choices, selected, findOpen, createLaunch };
