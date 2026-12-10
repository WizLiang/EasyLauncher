'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { atomicWrite } = require('./settings');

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
  read() {
    if (!fs.existsSync(this.file)) return [];
    try {
      const box = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (box.format !== 1) throw new Error('format');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.getKey(), Buffer.from(box.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
      return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8'));
    } catch (_) { throw new Error('无法读取账号数据。请使用原 Windows 用户，或恢复完整 data 备份；原文件未被覆盖。'); }
  }
  write(accounts) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.getKey(), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(accounts), 'utf8'), cipher.final()]);
    atomicWrite(this.file, JSON.stringify({ format: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }));
  }
  backup(label = 'account-split') {
    if (!/^[a-z-]+$/.test(label)) throw new Error('无效备份名称');
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.before-' + label + '-' + crypto.randomBytes(4).toString('hex') + '.bak', fs.constants.COPYFILE_EXCL);
  }
}
module.exports = { Vault, protectWindows };
