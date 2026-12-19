'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { atomicWrite } = require('./settings');
const { NATIVE_SESSION_FORMAT } = require('./game-partitions');
const MAX_BACKUP_SIZE = 16*1024*1024;
const MIGRATION_BACKUP = 'account-migration-backup';
const PRIVATE_ROLE_FIELDS = ['sessionTicket', 'loginRoute', 'browserPartition', 'heldPartition', 'legacyLogin', 'originalRevision'];

// Electron 11 predates safeStorage. DPAPI protects the AES key for the current Windows user.
// Secrets travel through stdin, never command arguments, environment variables or plaintext files.
function protectWindows(input, decrypt = false, executable = path.join(__dirname, '../../resources/native/easy-dpapi.exe')) {
  if (process.platform !== 'win32') throw new Error('账号加密需要 Windows');
  const output = execFileSync(executable, [], {
    input: Buffer.concat([Buffer.from([decrypt ? 1 : 0]), input]),
    windowsHide: true, timeout: 15000, maxBuffer: 4096,
    stdio: ['pipe', 'pipe', 'pipe']
  });
  if (!output.length) throw new Error('Windows 账号保护不可用');
  return output;
}
// Keep only recovery metadata. Legacy credential maps also carry zone names,
// so retain that metadata without copying tickets, cookies or passwords.
function backupMetadata(saved) {
  function cardMetadata(card) {
    if (!card || typeof card !== 'object' || Array.isArray(card)) throw new Error('账号备份格式错误');
    const result = {};
    for (const key of ['id', 'qq', 'zoneId', 'lastZoneId', 'zoneName', 'windowName', 'groupId']) {
      if (typeof card[key] === 'string') result[key] = card[key];
      else if (['zoneId', 'lastZoneId'].includes(key) && Number.isSafeInteger(card[key]) && card[key] >= 0) result[key] = String(card[key]);
    }
    if (card.pinned === true) result.pinned = true;
    if (Number.isSafeInteger(card.lastLoginAt) && card.lastLoginAt > 0 && card.lastLoginAt <= 8640000000000000) result.lastLoginAt = card.lastLoginAt;
    if (typeof card.autoSaved === 'boolean') result.autoSaved = card.autoSaved;
    function zoneMetadata(entry) {
      const result = {};
      for (const key of ['zone_id', 'zone_name']) {
        if (typeof entry?.[key] === 'string') result[key] = entry[key];
        else if (key === 'zone_id' && Number.isSafeInteger(entry?.[key]) && entry[key] >= 0) result[key] = String(entry[key]);
      }
      return result;
    }
    if (card.credentials && typeof card.credentials === 'object' && !Array.isArray(card.credentials)) {
      result.credentials = Object.fromEntries(Object.entries(card.credentials)
        .filter(([zone]) => /^\d{1,8}$/.test(zone))
        .map(([zone, entry]) => [zone, zoneMetadata(entry)]));
    }
    if (card.credential && typeof card.credential === 'object') result.credential = zoneMetadata(card.credential);
    return result;
  }
  if (Array.isArray(saved)) return saved.map(cardMetadata);
  if (!saved || ![2, 3, 4].includes(saved.format) || !Array.isArray(saved.accounts)) throw new Error('账号备份格式错误');
  const result = { format: saved.format, accounts: saved.accounts.map(cardMetadata) };
  if (Array.isArray(saved.groups)) {
    result.groups = saved.groups.map(group => {
      if (!group || typeof group.id !== 'string' || typeof group.name !== 'string') throw new Error('账号备份分组格式错误');
      return { id: group.id, name: group.name };
    });
  }
  if (saved.format === 4) {
    result.passwords = {};
  }
  return result;
}

function migrationBackup(saved) {
  const data = saved?.format === MIGRATION_BACKUP ? saved.data : saved;
  return { format: MIGRATION_BACKUP, data: backupMetadata(data) };
}

class Vault {
  constructor(file, protect = protectWindows) { this.file = file; this.keyFile = file + '.key'; this.protect = protect; this.key = null; }
  getKey() {
    if (this.key) return this.key;
    if (fs.existsSync(this.keyFile)) this.key = this.protect(Buffer.from(fs.readFileSync(this.keyFile, 'utf8'), 'base64'), true);
    else {
      if (fs.existsSync(this.file)) throw new Error('账号加密密钥丢失，请恢复 data 文件夹的备份');
      const key = crypto.randomBytes(32);
      atomicWrite(this.keyFile, this.protect(key).toString('base64'));
      this.key = key;
    }
    if (this.key.length !== 32) throw new Error('账号加密密钥无效');
    return this.key;
  }
  readEncrypted(file) {
    try {
      const box = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (box.format !== 1) throw new Error('format');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.getKey(), Buffer.from(box.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
      return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8'));
    } catch (_) { throw new Error('无法读取账号数据。请使用原 Windows 用户，或恢复完整 data 备份；原文件未被覆盖。'); }
  }
  read() {
    if (!fs.existsSync(this.file)) return [];
    const saved = this.readEncrypted(this.file);
    // The old application spreads account card fields into renderer messages.
    // Confidential native state is therefore stored outside its card array.
    if (saved?.nativeSessions === NATIVE_SESSION_FORMAT && saved.privateRoles !== undefined) {
      if (!Array.isArray(saved.privateRoles) || !Array.isArray(saved.accounts) ||
          saved.privateRoles.length !== saved.accounts.length || !Array.isArray(saved.retained141))
        throw new Error('账号与本机登录记录不匹配，原数据未修改');
      saved.accounts = saved.accounts.map((card,index) => {
        const role = saved.privateRoles[index];
        if (role === null) return card;
        if (!role || role.id !== card.id || role.qq !== card.qq || role.zoneId !== card.zoneId)
          throw new Error('账号与本机登录记录不匹配，原数据未修改');
        for (const key of PRIVATE_ROLE_FIELDS) {
          if (role[key] !== undefined) card[key] = role[key];
        }
        return card;
      });
      delete saved.privateRoles;
    }
    return saved;
  }
  async readForStartup(clearGameSessions) {
    const saved = this.read();
    if (saved?.format !== MIGRATION_BACKUP) return saved;
    const metadata = backupMetadata(saved.data);
    // Restored backups contain role metadata only. Never adopt a leftover disk profile as remembered.
    const data = { ...(Array.isArray(metadata) ? { format: 4, accounts: metadata } : metadata), nativeSessions: NATIVE_SESSION_FORMAT };
    try { await clearGameSessions(); }
    catch (_) { throw new Error('账号备份恢复中止，无法清理旧游戏会话。请检查 data/profile/Partitions 后重新启动。'); }
    // Keep the backup marker on disk until every game profile has been cleared.
    this.write(data);
    return data;
  }
  encrypt(accounts) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.getKey(), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(accounts), 'utf8'), cipher.final()]);
    return JSON.stringify({ format: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
  }
  // 1.4.1 stores a QQ-wide record, with no trustworthy per-role binding.
  // Keep one encrypted value in its original field. A qualifying local
  // profile stores only the revision, never a second copy of that value.
  compatibleData(accounts) {
    const data = {...accounts};
    delete data.qqLogins;
    delete data.privateRoles;
    if (accounts.retained141.length) {
      const previous = this.readEncrypted(this.file);
      const entries = previous?.qqLogins;
      const allowed = previous?.nativeSessions === undefined ? null : new Set(previous.retained141 || []);
      if (previous?.format !== 4 || !entries || typeof entries !== 'object' || Array.isArray(entries) ||
          accounts.retained141.some(qq => typeof qq !== 'string' || !/^\d{5,12}$/.test(qq) ||
            !Object.prototype.hasOwnProperty.call(entries,qq) || (allowed && !allowed.has(qq))))
        throw new Error('旧登录记录已变化，原数据未修改');
      data.qqLogins = Object.fromEntries(accounts.retained141.map(qq => [qq,entries[qq]]));
    }
    const roles = [];
    data.accounts = accounts.accounts.map(card => {
      const visible = {...card};
      const fields = PRIVATE_ROLE_FIELDS.filter(key => card[key] !== undefined);
      const role = fields.length ? {id:card.id,qq:card.qq,zoneId:card.zoneId} : null;
      for (const key of fields) {
        role[key] = card[key];
        delete visible[key];
      }
      roles.push(role);
      return visible;
    });
    if (roles.some(Boolean)) data.privateRoles = roles;
    return data;
  }
  write(accounts) {
    const compatible = accounts?.nativeSessions === NATIVE_SESSION_FORMAT && Array.isArray(accounts.retained141);
    atomicWrite(this.file, this.encrypt(compatible ? this.compatibleData(accounts) : accounts));
  }
  backup(label = 'account-split') {
    if (!/^[a-z-]+$/.test(label)) throw new Error('无效备份名称');
    if (!fs.existsSync(this.file)) return;
    const target = this.file + '.before-' + label + '-' + crypto.randomBytes(4).toString('hex') + '.bak';
    // Never write the original secret-bearing payload to a backup, even temporarily.
    const limit = ['manual','daily'].includes(label) ? MAX_BACKUP_SIZE : Infinity;
    this.writeBackup(target, migrationBackup(this.read()), false, limit);
    return true;
  }
  writeBackup(target, metadata, replace, limit = Infinity) {
    const temporary = target + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      try {
        const encrypted = this.encrypt(metadata);
        if (Buffer.byteLength(encrypted)>limit) throw Error('账号备份超过 16 MiB');
        fs.writeFileSync(fd, encrypted); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      if (replace) fs.renameSync(temporary, target);
      else fs.copyFileSync(temporary, target, fs.constants.COPYFILE_EXCL);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }
  sanitizeMigrationBackups() {
    const result = { sanitized: 0, failed: 0 };
    const directory = path.dirname(this.file);
    const prefix = path.basename(this.file) + '.before-';
    for (const name of fs.readdirSync(directory)) {
      if (!name.startsWith(prefix) ||
          !/^(?:account-split|shared-qq-logins|browser-environments)-[0-9a-f]{8}\.bak$/.test(name.slice(prefix.length))) continue;
      const target = path.join(directory, name);
      try {
        const stat = fs.lstatSync(target);
        // Do not follow links or modify user-created hard-link targets.
        if (!stat.isFile() || stat.nlink !== 1) { result.failed++; continue; }
        const original = this.readEncrypted(target);
        const metadata = migrationBackup(original);
        if (JSON.stringify(original) === JSON.stringify(metadata)) continue;
        this.writeBackup(target, metadata, true);
        result.sanitized++;
      } catch (_) { result.failed++; }
    }
    return result;
  }
}
module.exports = { Vault, protectWindows, migrationBackup, MAX_BACKUP_SIZE };
