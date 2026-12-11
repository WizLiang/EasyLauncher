'use strict';
const crypto = require('crypto');
const {
  normalizeUin,
  sharedTicket,
  ticketDeadline,
  isTicketExpired,
  loginSessionFingerprint
} = require('./credentials');

const id = () => crypto.randomBytes(12).toString('hex');
const groupNameKey = name => name.normalize('NFKC').toLowerCase();


class Accounts {
  constructor(vault, loginStatus = () => false, options = {}) {
    this.vault = vault;
    this.loginStatus = loginStatus;
    this.now = options.now || (() => Date.now() / 1000);
    this.onPurge = typeof options.onPurge === 'function' ? options.onPurge : null;
    this.onLoginSaved = typeof options.onLoginSaved === 'function' ? options.onLoginSaved : null;

    this.initialPurgedQQs = [];
    const saved = vault.read();
    this.sessionHistory = new Map(Object.entries(saved.sessionHistory || {}).map(([qq, entries]) => [qq, new Map(Object.entries(entries))]));
    this.partitionDeadlines = { ...saved.partitionDeadlines };
    const current = !Array.isArray(saved) && saved && [2, 3, 4].includes(saved.format);
    const list = current ? saved.accounts : saved;
    if (!Array.isArray(list)) throw new Error('账号数据格式错误');
    const groups = current && saved.groups !== undefined ? saved.groups : [{ id: 'default', name: '默认分组' }];
    if (!Array.isArray(groups) || !groups.length || groups.some(group => !group || typeof group.id !== 'string' || !group.id ||
        typeof group.name !== 'string' || !group.name.trim()) || new Set(groups.map(group => group.id)).size !== groups.length ||
        new Set(groups.map(group => groupNameKey(group.name))).size !== groups.length) throw new Error('账号分组格式错误');
    this.groups = groups;
    const groupIds = new Set(groups.map(group => group.id));
    if (current && saved.passwords !== undefined && (!saved.passwords || typeof saved.passwords !== 'object' || Array.isArray(saved.passwords) || Object.values(saved.passwords).some(value => typeof value !== 'string'))) throw new Error('共享密码格式错误，原数据未修改');
    const passwords = current ? { ...(saved.passwords || {}) } : {};
    const rawLogins = saved.format === 4 ? { ...saved.qqLogins } : {};
    const rawPending = current && Array.isArray(saved.pendingClears) ? saved.pendingClears : [];
    const pendingSet = new Set(rawPending.map(normalizeUin).filter(Boolean));
    const now = this.now();
    const stampedNow = Math.floor(now);
    const qqLogins = {};
    let loginChanged = current && saved.pendingClears !== undefined &&
      JSON.stringify(rawPending) !== JSON.stringify([...pendingSet]);
    for (const [qq, entry] of Object.entries(rawLogins)) {
      if (!entry || typeof entry !== 'object') { loginChanged = true; continue; }
      const normalized = Number.isFinite(entry.savedAt) && entry.savedAt > 0 ? entry : { ...entry, savedAt: stampedNow };
      if (normalized !== entry) loginChanged = true;
      if (isTicketExpired(normalized, now)) {
        loginChanged = true;
        this.recordSession(this.sessionHistory, qq, normalized, true);
        this.initialPurgedQQs.push(qq);
        pendingSet.add(qq);
      } else {
        qqLogins[qq] = normalized;
        this.recordSession(this.sessionHistory, qq, normalized, false);
      }
    }
    const migratedZones = new Map();
    const migrated = list.flatMap(a => {
      if (!a || typeof a.qq !== 'string' || !a.id) throw new Error('账号条目格式错误');
      // Old cards have no password-change timestamps. Keep the first nonempty
      // value in list order; the encrypted migration backup retains card metadata, not secrets.
      if (!passwords[a.qq] && typeof a.qqPwd === 'string' && a.qqPwd) passwords[a.qq] = a.qqPwd;
      if (a.credentials !== undefined && (!a.credentials || typeof a.credentials !== 'object' || Array.isArray(a.credentials))) throw new Error('账号凭证格式错误，原数据未修改');
      const credentials = a.credentials || (a.credential ? { [a.credential.zone_id || '']: a.credential } : {});
      const zones = Object.keys(credentials);
      if (a.lastZoneId && zones.includes(String(a.lastZoneId))) zones.splice(0, 0, ...zones.splice(zones.indexOf(String(a.lastZoneId)), 1));
      const split = a.zoneId !== undefined && zones.length <= 1 ? [String(a.zoneId)] : (zones.length ? zones : [String(a.zoneId || a.lastZoneId || '')]);
      return split.map((zone, index) => {
        const next = { ...a, id: index ? id() : a.id, zoneId: zone, lastZoneId: zone, zoneName: credentials[zone] && credentials[zone].zone_name || a.zoneName || '' };
        if (!groupIds.has(next.groupId)) next.groupId = groups[0].id;
        const qq = normalizeUin(a.qq);
        const rawTicket = saved.format === 3 && qq && sharedTicket(a.directLogin, zone);
        const ticket = rawTicket ? { ...rawTicket, savedAt: Number.isFinite(rawTicket.savedAt) && rawTicket.savedAt > 0 ? rawTicket.savedAt : stampedNow } : null;
        if (ticket) {
          const expired = isTicketExpired(ticket, now);
          this.recordSession(this.sessionHistory, qq, ticket, expired);
          if (expired) {
            pendingSet.add(qq);
          } else {
            this.partitionDeadlines[`persist:qq-${qq}-zone-${zone}`] = ticketDeadline(ticket);
            if (!qqLogins[qq]) qqLogins[qq] = { ...ticket, revision: id() };
            if (!migratedZones.has(qq)) migratedZones.set(qq, new Set());
            migratedZones.get(qq).add(zone);
          }
        }
        delete next.credentials; delete next.credential; delete next.qqPwd; delete next.directLogin;
        return next;
      });
    });
    for (const [qq, zones] of migratedZones) {
      if (pendingSet.has(qq)) qqLogins[qq].protectedZones = [...zones];
    }
    this.items = list;
    this.passwords = passwords;
    this.qqLogins = qqLogins;
    this.pendingClears = [...pendingSet];
    if (!current || saved.format !== 4 || saved.passwords === undefined || saved.logins !== undefined || loginChanged || JSON.stringify(list) !== JSON.stringify(migrated)) {
      if (!current || saved.format !== 4 || saved.passwords === undefined || saved.logins !== undefined) {
        if (vault.backup) vault.backup(saved.format === 3 ? 'shared-qq-logins' : 'browser-environments');
      }
      this.commit(migrated, passwords, qqLogins, groups, this.pendingClears);
    }
  }

  recordSession(history, qq, ticket, revoked) {
    const fp = loginSessionFingerprint(ticket);
    if (!qq || !fp) return;
    const map = new Map(history.get(qq));
    const previous = map.get(fp);
    map.set(fp, { savedAt: Math.min(previous?.savedAt || ticket.savedAt, ticket.savedAt), revoked: Boolean(revoked || previous?.revoked) });
    history.set(qq, map);
  }

  revokePartitionDeadlines(qq) {
    const deadlines = { ...this.partitionDeadlines };
    for (const partition of Object.keys(deadlines)) {
      if (partition.startsWith('persist:qq-' + qq + '-zone-')) deadlines[partition] = 0;
    }
    return deadlines;
  }

  get pendingPartitionOwners() {
    const owners = new Set(this.pendingClears);
    for (const [partition, deadline] of Object.entries(this.partitionDeadlines)) {
      if (deadline === 0) owners.add(partition.split('-')[1]);
    }
    return [...owners];
  }

  shouldClearPartition(qq, partition) {
    if (this.partitionDeadlines[partition] === 0) return true;
    if (this.partitionDeadlines[partition] > this.now() || !this.pendingClears.includes(qq)) return false;
    return !(this.qqLogins[qq]?.protectedZones || []).some(zone => partition === 'persist:qq-' + qq + '-zone-' + zone);
  }

  withPendingClears(added = [], removed = []) {
    const set = new Set(this.pendingClears);
    for (const qq of added) {
      const normalized = normalizeUin(qq);
      if (normalized) set.add(normalized);
    }
    for (const qq of removed) {
      const normalized = normalizeUin(qq);
      if (normalized) set.delete(normalized);
    }
    return [...set];
  }

  acknowledgeClear(qq) {
    const normalized = normalizeUin(qq);
    if (!normalized || !this.pendingPartitionOwners.includes(normalized)) return false;
    const deadlines = { ...this.partitionDeadlines };
    for (const partition of Object.keys(deadlines)) {
      if (partition.startsWith('persist:qq-' + normalized + '-zone-') && this.shouldClearPartition(normalized, partition)) {
        delete deadlines[partition];
      }
    }
    this.commit(this.items, this.passwords, this.qqLogins, this.groups, this.withPendingClears([], [normalized]), this.sessionHistory, deadlines);
    return true;
  }

  purgeExpiredLogins(now = this.now()) {
    const purgedEntries = [];
    const nextLogins = {};
    for (const [qq, ticket] of Object.entries(this.qqLogins)) {
      if (isTicketExpired(ticket, now)) {
        purgedEntries.push([qq, ticket]);
      } else {
        nextLogins[qq] = ticket;
      }
    }
    const purgedQQs = purgedEntries.map(([qq]) => qq);
    const affected = new Set(purgedQQs);
    const deadlines = { ...this.partitionDeadlines };
    for (const [partition, deadline] of Object.entries(deadlines)) {
      if (deadline > 0 && deadline <= now) {
        deadlines[partition] = 0;
        affected.add(partition.split('-')[1]);
      }
    }
    if (!affected.size) return [];
    this.commit(this.items, this.passwords, nextLogins, this.groups, this.withPendingClears(purgedQQs), this.sessionHistory, deadlines);
    const owners = [...affected];
    if (this.onPurge) this.onPurge(owners);
    return owners;
  }

  nextLoginExpiry(now = this.now()) {
    this.purgeExpiredLogins(now);
    const deadlines = Object.values(this.qqLogins).map(ticket => ticketDeadline(ticket)).filter(d => d > now);
    for (const deadline of Object.values(this.partitionDeadlines)) {
      if (deadline > now) deadlines.push(deadline);
    }
    return deadlines.length ? Math.min(...deadlines) : 0;
  }

  view(a, now = this.now()) {
    const ticket = this.qqLogins[normalizeUin(a.qq)];
    const validTicket = ticket && !isTicketExpired(ticket, now) ? ticket : null;
    const loginSaved = !!validTicket || !!this.loginStatus(a.qq);
    const loginExpiresAt = validTicket ? ticketDeadline(validTicket) : 0;
    return { ...a, qqPwd: this.passwords[a.qq] || '', loginSaved, loginExpiresAt,
      loginStatus: loginSaved ? 'saved' : 'missing' };
  }

  all() {
    const now = this.now();
    this.purgeExpiredLogins(now);
    return this.items.map(a => this.view(a, now));
  }

  find(key) { return this.items.find(a => a.id === key); }
  findZone(qq, zone) { return this.items.find(a => normalizeUin(a.qq) === qq && a.zoneId === zone); }

  loginFor(qq) {
    this.purgeExpiredLogins();
    return this.qqLogins[normalizeUin(qq)];
  }

  commit(items, passwords = this.passwords, qqLogins = this.qqLogins, groups = this.groups, pendingClears = this.pendingClears, sessionHistory = this.sessionHistory, partitionDeadlines = this.partitionDeadlines) {
    const owners = new Set(items.map(card => card.qq));
    const loginOwners = new Set([...owners].map(normalizeUin));
    const retainedPasswords = Object.fromEntries(Object.entries(passwords).filter(([qq]) => owners.has(qq)));
    const retainedLogins = Object.fromEntries(Object.entries(qqLogins).filter(([qq]) => loginOwners.has(qq)));
    const normalizedPending = [...new Set((pendingClears || []).map(normalizeUin).filter(Boolean))];
    const payload = { format: 4, accounts: items, passwords: retainedPasswords, qqLogins: retainedLogins, groups };
    if (normalizedPending.length) payload.pendingClears = normalizedPending;
    const history = new Map(sessionHistory);
    for (const [qq, ticket] of Object.entries(this.qqLogins)) {
      if (!retainedLogins[qq]) this.recordSession(history, qq, ticket, true);
    }
    for (const [qq, ticket] of Object.entries(retainedLogins)) {
      if (this.qqLogins[qq] !== ticket) this.recordSession(history, qq, ticket, false);
    }
    if (history.size) payload.sessionHistory = Object.fromEntries([...history].map(([qq, entries]) => [qq, Object.fromEntries(entries)]));
    if (Object.keys(partitionDeadlines).length) payload.partitionDeadlines = partitionDeadlines;
    this.vault.write(payload);
    this.partitionDeadlines = partitionDeadlines;
    this.sessionHistory = history;
    this.items = items;
    this.passwords = retainedPasswords;
    this.qqLogins = retainedLogins;
    this.groups = groups;
    this.pendingClears = normalizedPending;
  }

  save(data) {
    if (!data || typeof data !== 'object') throw new Error('无效账号');
    const old = data.id ? this.find(data.id) : null;
    if (data.id && !old) throw new Error('账号不存在');
    const rawQq = String(data.qq === undefined && old ? old.qq : data.qq || '').trim();
    const qq = normalizeUin(rawQq) || rawQq;
    if (!/^(\d{5,12}|[^@\s]+@[^@\s]+\.[^@\s]+)$/.test(qq)) throw new Error('请输入有效 QQ 号或邮箱');
    const zone = String(data.zoneId === undefined ? old && old.zoneId || '' : data.zoneId).trim();
    if (zone && !/^\d{1,8}$/.test(zone)) throw new Error('区服编号应为数字');
    if (this.items.some(a => a.qq === qq && a.zoneId === zone && a !== old)) throw new Error('此账号和区服已存在');
    const changedIdentity = old && (old.qq !== qq || old.zoneId !== zone);
    const account = { ...(old || { groupId: this.groups[0].id }), id: old ? old.id : id(), qq, zoneId: zone, lastZoneId: zone,
      zoneName: String(data.zoneName === undefined ? (changedIdentity ? '' : old && old.zoneName || '') : data.zoneName).slice(0, 80),
      windowName: String(data.windowName === undefined && old ? old.windowName || '' : data.windowName || '').slice(0, 80),
      autoSaved: old ? old.autoSaved : false };
    const items = old ? this.items.map(a => a === old ? account : a) : [...this.items, account];
    const passwords = { ...this.passwords };
    if (data.password !== undefined) {
      const password = String(data.password || '');
      if (password) passwords[qq] = password;
      else delete passwords[qq];
    }
    this.commit(items, passwords); return this.view(account);
  }

  remove(key) {
    const target = this.find(key);
    const remaining = this.items.filter(a => a.id !== key);
    const qq = target ? normalizeUin(target.qq) : '';
    const isOrphanedQq = Boolean(qq && !remaining.some(a => normalizeUin(a.qq) === qq));
    const nextPending = isOrphanedQq ? this.withPendingClears([qq]) : this.pendingClears;
    this.commit(remaining, this.passwords, this.qqLogins, this.groups, nextPending,
      isOrphanedQq ? this.revokeKnownSessions(qq) : this.sessionHistory,
      isOrphanedQq ? this.revokePartitionDeadlines(qq) : this.partitionDeadlines);
    return isOrphanedQq ? qq : '';
  }

  reorder(ids) {
    if (!Array.isArray(ids) || ids.length !== this.items.length || new Set(ids).size !== ids.length || ids.some(key => !this.find(key))) throw new Error('账号列表已变化，请刷新后重新排序');
    this.commit(ids.map(key => this.find(key)));
  }

  updateGroup(action, data = {}) {
    if (!data || typeof data !== 'object') throw new Error('无效的分组操作');
    const groups = this.groups;
    const group = groups.find(entry => entry.id === data.groupId);
    let next = groups;
    let items = this.items;
    if (action === 'create' || action === 'rename') {
      if (action === 'rename' && !group) throw new Error('分组不存在');
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      if (!name || name.length > 40 || /[\x00-\x1f\x7f]/.test(name)) throw new Error('分组名称须为 1 至 40 个字符');
      if (groups.some(entry => (action === 'create' || entry !== group) && groupNameKey(entry.name) === groupNameKey(name))) throw new Error('分组名称已存在');
      next = action === 'create' ? [...groups, { id: id(), name }] : groups.map(entry => entry === group ? { ...entry, name } : entry);
    } else if (action === 'reorder') {
      const ids = data.ids;
      if (!Array.isArray(ids) || ids.length !== groups.length || new Set(ids).size !== groups.length ||
          ids.some(key => !groups.some(entry => entry.id === key))) throw new Error('分组列表已变化，请重试');
      next = ids.map(key => groups.find(entry => entry.id === key));
    } else if (action === 'delete') {
      if (!group) throw new Error('分组不存在');
      if (items.some(card => card.groupId === group.id)) throw new Error('分组内还有角色，无法删除');
      if (groups.length === 1) throw new Error('请至少保留一个分组');
      next = groups.filter(entry => entry !== group);
    } else if (action === 'move') {
      const account = this.find(data.accountId);
      if (!group || !account) throw new Error('账号或分组不存在');
      if (account.groupId === group.id) return;
      items = [...items.filter(card => card !== account), { ...account, groupId: group.id }];
    } else throw new Error('无效的分组操作');
    this.commit(items, this.passwords, this.qqLogins, next);
  }

  reorderGroupCards(groupId, ids) {
    if (!this.groups.some(group => group.id === groupId)) throw new Error('分组不存在');
    const cards = this.items.filter(card => card.groupId === groupId);
    const byId = new Map(cards.map(card => [card.id, card]));
    if (!Array.isArray(ids) || ids.length !== cards.length || new Set(ids).size !== cards.length ||
        ids.some(key => !byId.has(key))) throw new Error('组内角色列表已变化，请重试');
    let index = 0;
    this.commit(this.items.map(card => card.groupId === groupId ? byId.get(ids[index++]) : card));
  }

  pick(key, zone) {
    const now = this.now();
    this.purgeExpiredLogins(now);
    const a = this.find(key); if (!a || (zone && String(zone) !== a.zoneId)) return null;
    return this.view(a, now);
  }

  setZone(key, zone) { if (!this.pick(key, zone)) throw new Error('此卡片的区服不可切换，请选择对应卡片'); }

  revokeKnownSessions(qq) {
    const sessions = this.sessionHistory.get(qq);
    if (!sessions || ![...sessions.values()].some(entry => !entry.revoked)) return this.sessionHistory;
    const revoked = new Map();
    for (const [fingerprint, entry] of sessions) {
      revoked.set(fingerprint, { ...entry, revoked: true });
    }
    return new Map(this.sessionHistory).set(qq, revoked);
  }

  clearLogin(key, zone) {
    const account = this.find(key);
    if (!account || (zone && account.zoneId !== String(zone))) return false;
    const qq = normalizeUin(account.qq);
    if (!qq) return true;
    const history = this.revokeKnownSessions(qq);
    if (history !== this.sessionHistory || this.qqLogins[qq] || !this.pendingClears.includes(qq)) {
      const qqLogins = { ...this.qqLogins };
      delete qqLogins[qq];
      this.commit(this.items, this.passwords, qqLogins, this.groups, this.withPendingClears([qq]), history, this.revokePartitionDeadlines(qq));
    }
    return qq;
  }

  rejectLogin(key, revision) {
    const account = this.find(key);
    const qq = account && normalizeUin(account.qq);
    const ticket = qq && this.qqLogins[qq];
    if (!ticket || ticket.revision !== revision) return false;
    const qqLogins = { ...this.qqLogins };
    delete qqLogins[qq];
    this.commit(this.items, this.passwords, qqLogins, this.groups, this.withPendingClears([qq]), this.sessionHistory, this.revokePartitionDeadlines(qq));
    return qq;
  }

  rememberLogin(qq, zone, zoneName, ticket, partition = '') {
    qq = normalizeUin(qq); zone = String(zone);
    if (!qq || !/^\d{1,8}$/.test(zone)) throw new Error('登录身份或区服无效');
    const now = Math.floor(this.now());
    this.purgeExpiredLogins(now);
    const refreshed = sharedTicket(ticket, zone);
    const existing = this.findZone(qq, zone);
    const fp = loginSessionFingerprint(refreshed);
    const historyEntry = fp ? this.sessionHistory.get(qq)?.get(fp) : null;
    if (historyEntry?.revoked) return false;
    const savedAt = historyEntry ? historyEntry.savedAt : now;
    const candidate = refreshed ? { ...refreshed, savedAt, revision: id() } : null;
    const validTicket = candidate && !isTicketExpired(candidate, now) ? candidate : null;
    if (existing && !validTicket) return false;
    const previous = existing || this.items.find(a => normalizeUin(a.qq) === qq && !a.zoneId);
    const next = { ...(previous || { id: id(), qq, windowName: '', autoSaved: true, groupId: this.groups[0].id }),
      zoneId: zone, lastZoneId: zone, zoneName: String(zoneName || (previous && previous.zoneName) || zone).slice(0, 80) };
    const items = previous ? this.items.map(card => card === previous ? next : card) : [...this.items, next];
    const qqLogins = validTicket ? { ...this.qqLogins, [qq]: validTicket } : this.qqLogins;
    if (validTicket && this.pendingClears.includes(qq)) {
      const protectedZones = new Set(this.qqLogins[qq]?.protectedZones);
      const prefix = 'persist:qq-' + qq + '-zone-';
      if (partition.startsWith(prefix) && /^\d{1,8}$/.test(partition.slice(prefix.length))) protectedZones.add(partition.slice(prefix.length));
      validTicket.protectedZones = [...protectedZones];
    }
    let deadlines = this.partitionDeadlines;
    const prefix = 'persist:qq-' + qq + '-zone-';
    if (validTicket && partition.startsWith(prefix) && /^\d{1,8}$/.test(partition.slice(prefix.length))) {
      deadlines = { ...deadlines, [partition]: ticketDeadline(validTicket) };
    }
    this.commit(items, this.passwords, qqLogins, this.groups, this.pendingClears, this.sessionHistory, deadlines);
    if (validTicket) {
      if (this.onLoginSaved) this.onLoginSaved(qq);
    }
    return true;
  }
}

module.exports = { Accounts };
