'use strict';

const fs = require('fs');
const { createHmac, randomBytes } = require('crypto');
const { atomicWrite } = require('./settings');
const { protectWindows } = require('./vault');

const id = /^[a-f0-9]{64}$/;
function invalid() { throw Error('黑市购买记录无法核对，已暂停自动购买'); }

// Only a key protected for this Windows user can associate a saved setting
// with a role. No access to the account vault, and no new key until opt-in.
function copperPreferences(file, protect = protectWindows) {
  let records, key, protectedKey;
  function index(role) {
    return createHmac('sha256', key).update(role).digest('hex');
  }
  function save(next) {
    atomicWrite(file, JSON.stringify({ version: 1, protectedKey, roles: Object.fromEntries(next) }));
    records = next;
  }
  function load() {
    if (records) return;
    let data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      records = new Map();
      return;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) invalid();
    if (data.version === undefined) {
      // Local alpha builds stored only consent flags, indexed by a role digest.
      const legacy = Object.entries(data);
      if (!legacy.length || legacy.some(([k,v]) => !id.test(k) || typeof v !== 'boolean')) invalid();
      createKey();
      save(new Map(legacy.map(([k,enabled]) => [index(k), { enabled, until: 0 }])));
      return;
    }
    if (data.version !== 1 || typeof data.protectedKey !== 'string' || !data.protectedKey ||
        !data.roles || typeof data.roles !== 'object' || Array.isArray(data.roles)) invalid();
    const entries = Object.entries(data.roles);
    for (const [k,v] of entries) {
      if (!id.test(k) || typeof v?.enabled !== 'boolean' || !Number.isSafeInteger(v.until) || v.until < 0) invalid();
    }
    protectedKey = data.protectedKey;
    key = protect(Buffer.from(protectedKey, 'base64'), true);
    if (!Buffer.isBuffer(key) || key.length !== 32) invalid();
    records = new Map(entries);
  }
  function createKey() {
    const bytes = randomBytes(32);
    const wrapped = protect(bytes);
    if (!Buffer.isBuffer(wrapped) || !wrapped.length) invalid();
    protectedKey = wrapped.toString('base64');
    key = bytes;
  }
  function read(role) {
    load();
    return (key && records.get(index(role))) || { enabled: false, until: 0 };
  }
  function update(role, patch) {
    const old = read(role);
    if (!key) createKey();
    save(new Map(records).set(index(role), { ...old, ...patch }));
  }
  return {
    get: role => read(role).enabled,
    set(role, enabled) {
      if (typeof enabled !== 'boolean') invalid();
      update(role, { enabled });
    },
    until: role => read(role).until,
    hold(role, until) {
      if (!Number.isSafeInteger(until) || until < 0) invalid();
      update(role, { until });
    }
  };
}

module.exports = { copperPreferences };
