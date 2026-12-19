'use strict';
const {normalizeUin, validSessionTicket, loginRoute} = require('./credentials');
const {isLegacyAccountPartition,NATIVE_SESSION_FORMAT} = require('./game-partitions');

function isLegacyVault(saved) {
  return saved?.format === 4 && saved.nativeSessions === undefined &&
    Array.isArray(saved.accounts) && saved.accounts.length > 0 &&
    !!saved.qqLogins && typeof saved.qqLogins === 'object' && !Array.isArray(saved.qqLogins);
}

// Only a concrete, unique role can ask the official site to verify its own
// local browser. A QQ-level record alone is never sufficient for a binding.
function rolePartition(card) {
  const qq = normalizeUin(card?.qq), zone = String(card?.zoneId || '');
  if (!qq || !/^[1-9]\d{0,7}$/.test(zone)) return '';
  return 'persist:qq-' + qq + '-zone-' + zone;
}

function inspectUpgrade(saved, partitions, isOriginal) {
  const candidates = new Set();
  if (!isLegacyVault(saved)) {
    // Only a pending browser from a known test build can have missed the
    // original session-only representation. Never retry a declined reference.
    if (saved?.nativeSessions === NATIVE_SESSION_FORMAT && Array.isArray(saved.retained141) &&
        Array.isArray(saved.accounts)) {
      const pending = saved.accounts.filter(card => card?.legacyLogin === 'candidate' &&
        card.originalRevision === undefined && !card.browserPartition && linkedLegacyProfile(card,card.heldPartition) &&
        saved.qqLogins?.[normalizeUin(card.qq)]?.expiresAt === 0 && partitions.includes(card.heldPartition));
      if (pending.length && isOriginal(true)) {
        for (const card of pending) candidates.add(card.heldPartition);
      }
      // The first conversion can run before the original browser is present.
      // A fresh in-place update after reopening 1.4.1 may still have the
      // converted vault. Recheck only an exact, previously unlinked role.
      const disk = new Set(partitions);
      const returned = saved.accounts.filter(card => {
        const owner = normalizeUin(card?.qq);
        const profile = rolePartition(card);
        if (!profile || !disk.has(profile) || !saved.retained141.includes(owner) ||
            card.browserPartition || card.heldPartition || card.legacyLogin || card.sessionTicket ||
            card.loginRoute || card.originalRevision !== undefined || card.credentials || card.credential ||
            saved.pendingPartitions?.includes(profile) || !uniqueOriginalRole(card,saved.accounts,disk)) return false;
        const record = saved.qqLogins?.[owner];
        return !!record && !record.rejected && !record.protectedZones;
      });
      if (returned.length && isOriginal()) {
        for (const card of returned) candidates.add(rolePartition(card));
      }
    }
    return {candidates, state:saved?.nativeSessions ? 'native' : 'none'};
  }
  if (saved.partitionDeadlines !== undefined || saved.pendingClears !== undefined ||
      saved.pendingPartitions !== undefined || saved.sessionHistory !== undefined)
    return {candidates, state:'incompatible'};
  if (!isOriginal()) return {candidates, state:'notDirect'};
  // 1.4.1 did not create a persistent browser for a manual sign-in.
  // Preserving the original database is independent of finding a browser.
  if (!partitions.some(isLegacyAccountPartition)) return {candidates, preserve:true, state:'noBrowser'};
  const disk = new Set(partitions), seen = new Set();
  for (const card of saved.accounts) {
    const profile = rolePartition(card);
    if (!profile || !disk.has(profile)) continue;
    if (seen.has(profile)) {
      candidates.delete(profile);
      continue;
    }
    seen.add(profile);
    if (card.credentials || card.credential || card.browserPartition || card.heldPartition) continue;
    const qq = normalizeUin(card.qq);
    if (!Object.prototype.hasOwnProperty.call(saved.qqLogins,qq)) continue;
    const marker = saved.qqLogins[qq];
    if (marker && typeof marker === 'object' && !Array.isArray(marker) &&
        !marker.protectedZones && !marker.rejected)
      candidates.add(profile);
  }
  return {candidates, preserve:true, state:candidates.size ? 'retained' : 'noMatch'};
}

// A name is never proof of identity. A binding can only be upgraded by
// recordRole following the official game confirmation, not by directory scan.
function linkedLegacyProfile(card, partition) {
  return !!partition && (card?.legacyLogin === 'candidate' || card?.legacyLogin === 'verified') &&
    partition === rolePartition(card) && (card.heldPartition === partition ||
      (card.legacyLogin === 'verified' && card.browserPartition === partition));
}

// A 1.4.1 login is keyed by account, not role. Only an exact, one-to-one
// upgrade of an existing browser may refer to it. The reference carries
// no authority to bind a character or to open a new browser.
function uniqueOriginalRole(card, items, disk) {
  const owner = normalizeUin(card.qq);
  return !!owner && items.filter(item => normalizeUin(item.qq) === owner).length === 1 &&
    [...disk].filter(p => isLegacyAccountPartition(p) && p.startsWith('persist:qq-' + owner + '-zone-')).length === 1 &&
    disk.has(rolePartition(card));
}

// Report only fixed reason codes, including on later native startups when
// the original one-time migration result is no longer available.
function missingProfileReason(card, record, disk, pending) {
  const expected = rolePartition(card);
  if (!expected) return 'localNoZone';
  if (record?.rejected || record?.protectedZones) return 'localBlocked';
  if (pending.has(expected)) return 'localClearing';
  if (disk.has(expected)) return 'localUnlinked';
  const legacy = [...disk].filter(isLegacyAccountPartition);
  if (!legacy.length) return 'localNoBrowser';
  return legacy.some(p => p.startsWith('persist:qq-' + normalizeUin(card.qq) + '-zone-')) ?
    'localOtherZone' : 'localNoOwner';
}

function checkOriginalLogin(card, record) {
  if (!record || record.rejected || record.protectedZones || record.url ||
      typeof record.revision !== 'string' || !/^[a-f0-9]{24}$/.test(record.revision))
    return {status:'localFormat'};
  const route = loginRoute(record.entry?.source, record.entry?.useQQConnect);
  if (!route || route.source !== card.loginRoute?.source || route.connect !== card.loginRoute?.connect)
    return {status:'localRoute'};
  // 1.4.1 encoded an absent Chromium expirationDate as 0. Distinguish
  // this case from an actual elapsed deadline, without creating an expiry
  // or changing any provider cookie. Native account validation is unchanged.
  const sessionOnly = record.expiresAt === 0 && Array.isArray(record.cookies) &&
    record.cookies.some(c => c?.session === true && c.expirationDate === undefined &&
      c.name === 'skey' && c.value === record.skey);
  if (!sessionOnly && record.expiresAt !== undefined &&
      (!Number.isFinite(record.expiresAt) || record.expiresAt <= Date.now() / 1000))
    return {status:'localExpired'};
  // Accept only an already supported login for this owner. Never manufacture
  // missing identity, extend a deadline, or use a different account's profile.
  const owner = normalizeUin(card.qq);
  const session = validSessionTicket(sessionOnly ? {...record,expiresAt:undefined} : record, owner);
  if (!session) return {status:'localUnsupported'};
  const primary = c => c?.name === 'uin' || c?.name === 'p_uin';
  if (!session.cookies.some(c => primary(c) && normalizeUin(c.value) === owner) ||
      record.cookies.some(c => primary(c) && normalizeUin(c.value) !== owner)) return {status:'localIdentity'};
  return {status:sessionOnly ? 'localSession' : 'localCompatible', session};
}

module.exports = {isLegacyVault, rolePartition, inspectUpgrade, linkedLegacyProfile, uniqueOriginalRole, checkOriginalLogin, missingProfileReason};
