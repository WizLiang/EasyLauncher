'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {Accounts} = require('./accounts');
const {normalizeUin} = require('./credentials');
const {migrationBackup,MAX_BACKUP_SIZE} = require('./vault');

function list(vault, dailyOnly=false, warnings=new Set()) {
  const prefix = path.basename(vault.file)+'.before-';
  const entries = [];
  for (const file of fs.readdirSync(path.dirname(vault.file))) {
    if (!file.startsWith(prefix)) continue;
    const name = file.slice(prefix.length);
    if (!/^(manual|daily|browser-environments|shared-qq-logins|account-split)-[a-f0-9]{8}\.bak$/.test(name)) continue;
    if (dailyOnly && !name.startsWith('daily-')) continue;
    try {
      const file = vault.file+'.before-'+name;
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.nlink !== 1) continue;
      if (stat.size > MAX_BACKUP_SIZE) {
        warnings.add('存在超过 16 MiB 的备份，无法在此恢复。请保留原文件。');
        continue;
      }
      const raw = vault.readEncrypted(file);
      if (/^(daily|manual)-/.test(name) && raw?.format!=='account-migration-backup') continue;
      new Accounts({write(){}},migrationBackup(raw).data);
      entries.push({name,time:stat.mtimeMs});
    } catch { warnings.add('有备份无法读取，已保留原文件。'); continue; }
  }
  return entries.sort((a,b)=>b.time-a.time);
}

function create(accounts) {
  if (!accounts.items.length) throw Error('还没有账号卡');
  if (!accounts.vault.backup('manual')) throw Error('账号文件不存在，未创建备份');
}

function daily({vault,items}) {
  if (!items.length) return;
  const recent = list(vault,true);
  const today = recent.some(row=>new Date(row.time).toDateString()===new Date().toDateString());
  if (!today && !vault.backup('daily')) throw Error('账号文件不存在');
  let failed = false;
  for (const row of recent.slice(today?7:6)) {
    const file = vault.file+'.before-'+row.name;
    // Leave unrecognized or unreadable files alone.
    try {
      if (vault.readEncrypted(file)?.format==='account-migration-backup') fs.unlinkSync(file);
    } catch { failed = true; }
  }
  if (failed) throw Error('部分旧备份无法清理');
}

function restore(accounts,name) {
  const {vault} = accounts;
  if (!list(vault).some(row=>row.name===name)) throw Error('找不到本机备份');
  const raw = vault.readEncrypted(vault.file+'.before-'+name);
  const saved = new Accounts({write(){}},migrationBackup(raw).data);
  const groups = accounts.groups.slice(), cards = accounts.items.slice();
  const identity = card=>JSON.stringify([normalizeUin(card.qq)||card.qq,card.zoneId]);
  const keys = new Set(cards.map(identity));
  const key = value=>value.normalize('NFKC').toLowerCase();
  const id = ()=>crypto.randomBytes(12).toString('hex');
  for (const card of saved.items) {
    if (keys.has(identity(card))) continue;
    keys.add(identity(card));
    const source = saved.groups.find(group=>group.id===card.groupId);
    let group = groups.find(group=>key(group.name)===key(source.name));
    if (!group) {
      group = {name:source.name,id:id()};
      groups.push(group);
    }
    cards.push({...card,id:id(),groupId:group.id});
  }
  const added = cards.length-accounts.items.length;
  if (added) accounts.commit(cards,accounts.passwords,groups);
  return added;
}

async function checkOriginal(resources) {
  const file = path.join(resources,'app.asar.before-pr6');
  if (!fs.existsSync(file)) return '未找到原版备份 resources/app.asar.before-pr6';
  if (!fs.lstatSync(file).isFile()) throw Error('原版备份文件异常');
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex')==='8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a'
    ? '原版 1.4.1 备份校验通过' : '备份与指定原版不符，请勿用于回退';
}
module.exports = {list,create,daily,restore,checkOriginal};
