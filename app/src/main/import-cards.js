'use strict';
const fs = require('fs');
const path = require('path');
const {Accounts} = require('./accounts');
const {Vault, migrationBackup, protectWindows, MAX_BACKUP_SIZE} = require('./vault');
const {manifest, readVerified} = require('./runtime-files');
const {isOriginalInstall} = require('./runtime-source');

function regular(file, limit) {
  const stat = fs.lstatSync(file);
  return stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= limit;
}

function available(source, target) {
  try {
    if (!fs.lstatSync(path.dirname(source)).isDirectory() ||
        !fs.lstatSync(path.dirname(target)).isDirectory() ||
        !regular(source, MAX_BACKUP_SIZE) || !regular(source + '.key', 8192)) return false;
    for (const file of [target, target + '.key']) {
      try { fs.lstatSync(file); return false; }
      catch (error) { if (error.code !== 'ENOENT') return false; }
    }
    return true;
  } catch (_) { return false; }
}

function importCards(source, target, protect) {
  if (!available(source,target)) throw Error('账号目录不可用');
  // A disappearing source key must never trigger key creation in the old directory.
  const old = new Vault(source, (bytes, decrypt) => {
    if (!decrypt) throw Error('原账号库只读');
    return protect(bytes,true);
  });
  const metadata = migrationBackup(old.readEncrypted(source)).data;
  if (metadata.format !== 4 || !metadata.accounts.length) throw Error('旧账号库为空或不兼容');
  // Normalize split roles in memory. Never construct Accounts with the source vault.
  const cards = new Accounts({write() {}},metadata);
  const clean = cards.payload(cards.items,{},cards.groups,[]);
  if (!available(source,target)) throw Error('账号目录已变化');
  const next = new Vault(target,protect);
  next.writeBackup(target,clean,false,MAX_BACKUP_SIZE);
  return clean.accounts.length;
}

function offerCards(root, resources, win, dialog) {
  const source = path.join(root,'data','accounts.enc');
  const target = path.join(path.dirname(resources),'data','accounts.enc');
  if (!available(source,target) || !isOriginalInstall(root)) return;
  const choice = dialog.showMessageBoxSync(win,{
    type:'question', title:'原版 1.4.1 账号卡',
    message:'同时导入本机原版的账号卡和分组？',
    detail:'仅在自己的电脑上操作。原目录保持不变。社区版不复制密码和登录状态，进入游戏时需要重新登录。',
    buttons:['仅导入运行组件','同时导入账号卡'], defaultId:0, cancelId:0, noLink:true
  });
  if (choice !== 1) return;
  let message;
  try {
    const key = 'native/easy-dpapi.exe';
    const helper = path.join(resources,key);
    readVerified(helper,manifest[key]);
    const count = importCards(source,target,(bytes,decrypt) => protectWindows(bytes,decrypt,helper));
    message = '已导入 ' + count + ' 张账号卡。请在社区版中重新登录。';
  } catch (_) {
    message = '运行组件已就绪，账号卡导入失败。请确认使用原 Windows 用户、旧版已退出，且社区版目录为新解压的副本。原版数据未修改。';
  }
  dialog.showMessageBoxSync(win,{title:'导入结果',message,buttons:['重启社区版']});
}

module.exports = {offerCards,importCards};
