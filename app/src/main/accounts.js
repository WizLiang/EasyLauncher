'use strict';
const weeklyPower = require('../shared/weekly-power');
const crypto = require('crypto');
const { normalizeUin, loginRoute, validSessionTicket } = require('./credentials');
const { NATIVE_SESSION_FORMAT, isAccountPartition, isLegacyAccountPartition, isRememberedPartition } = require('./game-partitions');

const id = () => crypto.randomBytes(12).toString('hex');
const groupNameKey = name => name.normalize('NFKC').toLowerCase();

const accountKey = qq => normalizeUin(qq) || qq;

function passwordKey(passwords, qq) {
  if (Object.prototype.hasOwnProperty.call(passwords, qq)) return qq;
  const identity = accountKey(qq);
  return Object.keys(passwords).find(key => accountKey(key) === identity) || qq;
}

class Accounts {
  constructor(vault, saved = vault.read(), existingPartitions = []) {
    this.vault = vault;
    const legacy = Array.isArray(saved);
    const list = legacy ? saved : saved?.accounts;
    if (!Array.isArray(list) || (!legacy && ![2, 3, 4].includes(saved.format))) throw new Error('账号数据格式错误');
    const groups = saved.groups === undefined ? [{ id: 'default', name: '默认分组' }] : saved.groups;
    if (!Array.isArray(groups) || !groups.length || groups.some(g => !g || typeof g.id !== 'string' || !g.id ||
        typeof g.name !== 'string' || !g.name.trim()) || new Set(groups.map(g => g.id)).size !== groups.length ||
        new Set(groups.map(g => groupNameKey(g.name))).size !== groups.length) throw new Error('账号分组格式错误');
    if (saved.passwords !== undefined && (!saved.passwords || typeof saved.passwords !== 'object' ||
        Array.isArray(saved.passwords) || Object.values(saved.passwords).some(v => typeof v !== 'string'))) throw new Error('共享密码格式错误，原数据未修改');
    const passwords = { ...saved.passwords };
    this.groups = groups.map(({ id, name }) => ({ id, name }));
    const groupIds = new Set(groups.map(g => g.id));
    const disk = new Set(existingPartitions);
    const pending = new Set((saved.pendingPartitions || []).filter(isAccountPartition));
    const hasNativeSessions = saved.nativeSessions === 1 || saved.nativeSessions === NATIVE_SESSION_FORMAT;
    this.legacyMigration = !hasNativeSessions && list.length > 0;
    if (saved.nativeSessions !== NATIVE_SESSION_FORMAT) {
      for (const partition of disk) if (isLegacyAccountPartition(partition)) pending.add(partition);
    }
    const claimed = new Set();
    const items = list.flatMap(a => {
      if (!a || typeof a.qq !== 'string' || typeof a.id !== 'string' || !a.id) throw new Error('账号条目格式错误');
      if (!passwords[a.qq] && typeof a.qqPwd === 'string' && a.qqPwd) passwords[a.qq] = a.qqPwd;
      if (a.credentials !== undefined && (!a.credentials || typeof a.credentials !== 'object' || Array.isArray(a.credentials))) throw new Error('账号凭证格式错误，原数据未修改');
      const roles = a.credentials || (a.credential ? { [a.credential.zone_id || '']: a.credential } : {});
      const zones = Object.keys(roles).filter(zone => /^\d{1,8}$/.test(zone));
      const last = String(a.lastZoneId || '');
      if (last && zones.includes(last)) zones.unshift(...zones.splice(zones.indexOf(last), 1));
      const split = a.zoneId !== undefined && zones.length <= 1 ? [String(a.zoneId)] : (zones.length ? zones : [String(a.zoneId || last)]);
      return split.map((zone, index) => {
        const card = { id: index ? id() : a.id, qq: a.qq, zoneId: zone, lastZoneId: zone,
          zoneName: String(roles[zone]?.zone_name || a.zoneName || ''), windowName: String(a.windowName || ''),
          groupId: groupIds.has(a.groupId) ? a.groupId : groups[0].id, autoSaved: a.autoSaved === true };
        // A legacy directory was named before the official page confirmed the account.
        // Only a new-format, explicitly linked profile proves that this role was remembered.
        if (a.pinned === true) card.pinned = true;
        if (Number.isSafeInteger(a.lastLoginAt) && a.lastLoginAt > 0 && a.lastLoginAt <= 8640000000000000) card.lastLoginAt = a.lastLoginAt;
        const sample = weeklyPower.current(a.weeklyPower);
        if (sample && zone && zone === a.zoneId && split.length === 1) card.weeklyPower = sample;
        const partition = hasNativeSessions ? a.browserPartition : undefined;
        // A crash during a direct reopen may leave a guarded partition with
        // a previously verified ticket. Keep it isolated until the user acts.
        const profile = partition || (hasNativeSessions && a.heldPartition);
        if (isRememberedPartition(profile) && disk.has(profile) && !claimed.has(profile)) {
          const ticket = validSessionTicket(a.sessionTicket, a.qq);
          const interrupted = partition && pending.has(profile) && ticket;
          if (!pending.has(profile) || interrupted) {
            if (interrupted) pending.delete(profile);
            if (!partition || interrupted) card.heldPartition = profile;
            else card.browserPartition = profile;
            const route = loginRoute(a.loginRoute?.source, a.loginRoute?.connect);
            if (route) card.loginRoute = route;
            if (ticket) card.sessionTicket = ticket;
            claimed.add(profile);
          }
        }
        return card;
      });
    });
    this.items = items;
    this.passwords = passwords;
    this.pendingPartitions = [...pending];
    const payload = this.payload(items, passwords, this.groups, this.pendingPartitions);
    if (JSON.stringify(payload) !== JSON.stringify(saved)) {
      if (!hasNativeSessions && list.length && vault.backup) vault.backup('browser-environments');
      this.commit(items, passwords, this.groups, this.pendingPartitions);
    }
  }

  payload(items, passwords, groups, pending) {
    const owners = new Set(items.map(card => accountKey(card.qq)));
    const retained = Object.fromEntries(Object.entries(passwords).filter(([qq]) => owners.has(accountKey(qq))));
    return { format: 4, nativeSessions: NATIVE_SESSION_FORMAT, accounts: items, groups, passwords: retained,
      pendingPartitions: [...new Set(pending)] };
  }

  commit(items, passwords = this.passwords, groups = this.groups, pending = this.pendingPartitions) {
    const payload = this.payload(items, passwords, groups, pending);
    this.vault.write(payload);
    this.items = items;
    this.passwords = payload.passwords;
    this.groups = groups;
    this.pendingPartitions = payload.pendingPartitions;
  }

  view(card) {
    const { browserPartition, heldPartition, ...metadata } = card;
    if (heldPartition) metadata.loginNeedsReview = true;
    delete metadata.loginRoute;
    delete metadata.sessionTicket;
    return { ...metadata, qqPwd: this.passwords[passwordKey(this.passwords, card.qq)] || '', deviceRemembered: !!browserPartition };
  }

  all() { return this.items.map(card => this.view(card)); }
  find(key) { return this.items.find(card => card.id === key); }
  findZone(qq, zone) { return this.items.find(card => normalizeUin(card.qq) === qq && card.zoneId === zone); }

  save(data) {
    if (!data || typeof data !== 'object') throw new Error('无效账号');
    const old = data.id ? this.find(data.id) : null;
    if (data.id && !old) throw new Error('账号不存在');
    const rawQq = String(data.qq === undefined && old ? old.qq : data.qq || '').trim();
    const canonicalQq = normalizeUin(rawQq) || rawQq;
    const sameQq = old && (normalizeUin(old.qq) || old.qq) === canonicalQq;
    const qq = sameQq ? old.qq : canonicalQq;
    if (!/^(\d{5,12}|[^@\s]+@[^@\s]+\.[^@\s]+)$/.test(canonicalQq)) throw new Error('请输入有效 QQ 号或邮箱');
    const zone = String(data.zoneId === undefined ? old && old.zoneId || '' : data.zoneId).trim();
    if (zone && !/^\d{1,8}$/.test(zone)) throw new Error('区服编号应为数字');
    if (this.items.some(a => (normalizeUin(a.qq) || a.qq) === canonicalQq && a.zoneId === zone && a !== old)) throw new Error('此账号和区服已存在');
    const changedIdentity = old && (old.qq !== qq || old.zoneId !== zone);
    const account = { ...(old || { groupId: this.groups[0].id }), id: old ? old.id : id(), qq, zoneId: zone, lastZoneId: zone,
      zoneName: String(data.zoneName === undefined ? (changedIdentity ? '' : old && old.zoneName || '') : data.zoneName).slice(0, 80),
      windowName: String(data.windowName === undefined && old ? old.windowName || '' : data.windowName || '').slice(0, 80),
      autoSaved: old ? old.autoSaved : false };
    if (changedIdentity) {
      delete account.browserPartition;
      delete account.heldPartition;
      delete account.loginRoute;
      delete account.sessionTicket;
      delete account.weeklyPower;
      delete account.lastLoginAt;
    }
    const items = old ? this.items.map(a => a === old ? account : a) : [...this.items, account];
    const passwords = { ...this.passwords };
    if (data.password !== undefined) {
      const password = String(data.password || '');
      const key = passwordKey(passwords, qq);
      for (const alias of Object.keys(passwords)) {
        if (accountKey(alias) === canonicalQq) delete passwords[alias];
      }
      if (password) passwords[key] = password;
    }
    const retired = changedIdentity && (old.browserPartition || old.heldPartition);
    const pending = this.pendingPartitions.concat(retired ? [retired] : []);
    this.commit(items, passwords, this.groups, pending);
    return this.view(account);
  }

  recordPower(key, zone, value, week) {
    const card = this.find(key);
    if (!card || !zone || card.zoneId !== zone) throw new Error('账号或区服已变化，请重新打开');
    const now = Date.now();
    if (week !== weeklyPower.weekStart(now)) throw new Error('已进入新的一周，请重新打开');
    const updated = { ...card };
    if (value === null) delete updated.weeklyPower;
    else {
      const sample = weeklyPower.record(card.weeklyPower, value, now);
      if (card.weeklyPower?.week === week && card.weeklyPower.peak === sample.peak) return false;
      updated.weeklyPower = sample;
    }
    this.commit(this.items.map(item => item === card ? updated : item));
    return true;
  }

  remove(key) {
    const card = this.find(key);
    if (!card) return;
    this.commit(this.items.filter(a => a !== card), this.passwords, this.groups,
      this.pendingPartitions.concat([card.browserPartition, card.heldPartition].filter(Boolean)));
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
    } else if (action === 'pin') {
      const account = this.find(data.accountId);
      if (!account || typeof data.pinned !== 'boolean') throw new Error('账号或置顶状态无效');
      items = items.map(card => card === account ? { ...card, pinned:data.pinned } : card);
    } else if (action === 'moveMany') {
      const ids = data.ids;
      if (!group || !Array.isArray(ids) || !ids.length || ids.length > items.length ||
          new Set(ids).size !== ids.length || ids.some(key => !this.find(key))) throw new Error('账号或分组已变化，请重新选择');
      const moving = new Set(ids);
      items = items.map(card => moving.has(card.id) ? { ...card, groupId:group.id } : card);
    } else if (action === 'move') {
      const account = this.find(data.accountId);
      if (!group || !account) throw new Error('账号或分组不存在');
      if (account.groupId === group.id) return;
      items = [...items.filter(card => card !== account), { ...account, groupId: group.id }];
    } else throw new Error('无效的分组操作');
    this.commit(items, this.passwords, next);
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
    const card = this.find(key);
    return card && (!zone || String(zone) === card.zoneId) ? this.view(card) : null;
  }

  setZone(key, zone) { if (!this.pick(key, zone)) throw new Error('此卡片的区服不可切换，请选择对应卡片'); }

  queuePartition(partition) {
    if (!isAccountPartition(partition) || this.pendingPartitions.includes(partition)) return;
    this.commit(this.items, this.passwords, this.groups, [...this.pendingPartitions, partition]);
  }

  acknowledgeClear(partition) {
    if (this.pendingPartitions.includes(partition)) {
      this.commit(this.items, this.passwords, this.groups, this.pendingPartitions.filter(p => p !== partition));
    }
  }

  acknowledgeClears(partitions) {
    const cleared = new Set(partitions);
    if (this.pendingPartitions.some(p => cleared.has(p))) {
      this.commit(this.items, this.passwords, this.groups, this.pendingPartitions.filter(p => !cleared.has(p)));
    }
  }

  // Keep the browser data for manual cleanup, but never offer an unverified
  // profile to a new tab or put its partition name in a renderer payload.
  holdLogin(partition, qq, zone) {
    if (!isRememberedPartition(partition)) return false;
    const card = this.items.find(c => c.browserPartition === partition) || (qq && zone && this.findZone(qq, zone));
    if (!card || card.heldPartition || (card.browserPartition && card.browserPartition !== partition)) return false;
    const held = { ...card, heldPartition: partition };
    delete held.browserPartition;
    this.commit(this.items.map(c => c === card ? held : c), this.passwords, this.groups,
      this.pendingPartitions.filter(p => p !== partition));
    return true;
  }

  clearLogin(key, zone) {
    const card = this.find(key);
    if (!card || (zone && String(zone) !== card.zoneId)) return false;
    if (card.browserPartition || card.heldPartition || card.sessionTicket) {
      const { browserPartition, heldPartition, ...metadata } = card;
      const retired = browserPartition || heldPartition;
      delete metadata.loginRoute;
      delete metadata.sessionTicket;
      this.commit(this.items.map(c => c === card ? metadata : c), this.passwords, this.groups,
        retired ? [...this.pendingPartitions, retired] : this.pendingPartitions);
    }
    return true;
  }

  recordRole(qq, zone, zoneName, partition, route) {
    qq = normalizeUin(qq);
    if (!qq || !/^\d{1,8}$/.test(zone)) throw new Error('登录身份或区服无效');
    const old = this.findZone(qq, zone) || this.items.find(a => normalizeUin(a.qq) === qq && !a.zoneId);
    const card = { ...(old || { id: id(), qq, windowName: '', autoSaved: true, groupId: this.groups[0].id }),
      lastLoginAt: Date.now(), zoneId: zone, lastZoneId: zone, zoneName: String(zoneName || old?.zoneName || zone).slice(0, 80) };
    let pending = this.pendingPartitions;
    if (isRememberedPartition(partition) &&
        !this.items.some(a => a !== old && (a.browserPartition === partition || a.heldPartition === partition))) {
      if (old?.browserPartition && old.browserPartition !== partition) pending = [...pending, old.browserPartition];
      if (old?.browserPartition !== partition && old?.heldPartition !== partition) {
        delete card.loginRoute;
        delete card.sessionTicket;
      }
      card.browserPartition = partition;
      if (old?.heldPartition && old.heldPartition !== partition) pending = [...pending, old.heldPartition];
      delete card.heldPartition;
      // Commit confirmation and removal from the cleanup queue together.
      if (pending.includes(partition)) pending = pending.filter(p => p !== partition);
      const verified = loginRoute(route?.source, route?.connect);
      if (verified) card.loginRoute = verified;
    }
    if (old && pending === this.pendingPartitions && JSON.stringify(old) === JSON.stringify(card)) return false;
    this.commit(old ? this.items.map(a => a === old ? card : a) : [...this.items, card], this.passwords, this.groups, pending);
    return true;
  }

  saveSessionTicket(qq, zone, partition, ticket) {
    qq = normalizeUin(qq);
    zone = String(zone || '');
    if (!qq || !/^\d{1,8}$/.test(zone) || !isRememberedPartition(partition)) return false;
    const card = this.findZone(qq, zone);
    if (!card || (card.browserPartition !== partition && !(ticket === null && card.heldPartition === partition))) return false;
    const next = { ...card };
    if (ticket === null) {
      if (!next.sessionTicket) return false;
      delete next.sessionTicket;
    } else {
      const verified = validSessionTicket(ticket, qq);
      if (!verified) return false;
      if (JSON.stringify(next.sessionTicket) === JSON.stringify(verified)) return false;
      next.sessionTicket = verified;
    }
    this.commit(this.items.map(a => a === card ? next : a));
    return true;
  }
}
module.exports = { Accounts };
