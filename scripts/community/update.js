'use strict';
// Runs via the installed launcher in Node mode, with the game and tray closed.
// Never require the installed ASAR or read anything in data/.
if (require.main === module) process.noAsar = true;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const shared = require.main === module ? './lib/' : '../../app/src/main/';
const {asarIndex,readAsar} = require(shared + 'runtime-source');
const {manifest,readVerified} = require(shared + 'runtime-files');
const {importPlan,commitFiles,inspectRuntime} = require(shared + 'runtime-install');
const {legacyHashes,legacyVersion} = require(shared + 'runtime-versions');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const versionPattern = /^(\d{1,8})\.(\d{1,8})\.(\d{1,8})(?:-(alpha|beta|rc)\.(\d{1,8}))?$/;

function versionOrder(version) {
  const [,major,minor,patch,stage,number] = versionPattern.exec(version);
  return [Number(major), Number(minor), Number(patch),
    ['alpha','beta','rc','stable'].indexOf(stage || 'stable'), Number(number || 0)];
}

function read(file, max = 40*1024*1024) {
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.size > max) throw Error('文件类型或大小异常');
  return fs.readFileSync(file);
}

function identify(bytes) {
  return legacyVersion(hash(bytes)) || communityVersion(bytes);
}

function communityVersion(bytes) {
  const {files,start} = asarIndex(bytes);
  const meta = files['package.json'];
  if (!meta || meta.unpacked || meta.link || !/^\d{1,9}$/.test(meta.offset) ||
      !Number.isInteger(meta.size) || meta.size < 1 || meta.size > 65536) throw Error('无法识别应用包');
  const pos = start + Number(meta.offset);
  const pkg = JSON.parse(bytes.toString('utf8',pos,pos+meta.size));
  if (pkg.name !== 'easylauncher' || pkg.communityLayout !== 1 || pkg.main !== 'main.js' ||
      typeof pkg.version !== 'string' || !versionPattern.test(pkg.version) || legacyHashes[pkg.version]) {
    throw Error('仅支持原版 1.4.1、正式补丁 1.4.6、1.4.7 或兼容社区版。其他版本请在新目录解压便携包');
  }
  return pkg.version;
}

function replace(target, bytes) {
  const temp = target + '.new-' + crypto.randomBytes(8).toString('hex');
  try {
    fs.writeFileSync(temp,bytes,{flag:'wx'});
    if (!read(temp).equals(bytes)) throw Error('写入校验失败，已停止替换');
    fs.renameSync(temp,target);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

function externalize(resources, current) {
  const files = new Map();
  readAsar(current,files);
  const keys = Object.keys(manifest).filter(key => key.startsWith('swf/'));
  const has = key => {
    try { readVerified(path.join(resources,key),manifest[key]); return true; }
    catch (_) { return false; }
  };
  const plan = importPlan(files,keys,has);
  commitFiles(resources,plan,() => {
    if (!keys.every(has)) throw Error('外置组件复检失败');
    // Validate both Flash choices without reading the user's settings.
    // Failed verification must also roll back staged resource changes.
    for (const choice of ['bundled','system']) {
      const {missing} = inspectRuntime(resources,choice);
      if (missing.length) throw Error('缺少或无法校验 ' + missing.join('、') + '。请补齐原运行组件或改用独立便携包');
    }
  });
}

function update(root, bundle, rollback = false) {
  const resources = path.join(root,'resources');
  if (!fs.lstatSync(resources).isDirectory()) throw Error('安装目录异常');
  // Both entry points must acquire the same exclusive directory before
  // reading the current application or its backups. Never break a live lock.
  const lock = path.join(resources,'.community-updating');
  try { fs.mkdirSync(lock); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw Error('已有更新或回退正在运行。若上次操作异常中断，请完全退出启动器和更新工具，删除 resources/.community-updating 空目录后重试。');
  }
  try { return install(resources,bundle,rollback); }
  finally { fs.rmdirSync(lock); }
}

// New names let older ASARs keep their original artwork after rollback.
// The generated Update.cmd checks both files against the packaged hashes.
function installWithIcons(resources, bundle, installApp) {
  const dir = path.join(resources,'icons');
  if (fs.existsSync(dir) && !fs.lstatSync(dir).isDirectory()) throw Error('图标目录异常');
  const pending = new Map(), records = {};
  for (const name of ['CommunityStar.ico','CommunityStar-Tray.png']) {
    const bytes = read(path.join(bundle,name),256*1024);
    const file = path.join(dir,name);
    if (fs.existsSync(file)) {
      if (!read(file,256*1024).equals(bytes)) throw Error('已有同名图标，已保留原文件，请在新目录解压便携包');
      continue;
    }
    const key = 'icons/' + name;
    pending.set(key,bytes);
    records[key] = {size:bytes.length,sha256:hash(bytes)};
  }
  if (!pending.size) { installApp(); return 0; }
  return commitFiles(resources,pending,installApp,records);
}

function install(resources, bundle, rollback) {
  const target = path.join(resources,'app.asar');
  const current = read(target);
  const from = hash(current);
  const legacy = legacyVersion(from);
  const installed = legacy || communityVersion(current);
  const backup = path.join(resources,'community-backups');
  if (fs.existsSync(backup) && !fs.lstatSync(backup).isDirectory()) throw Error('备份目录异常');

  if (rollback) {
    if (!fs.existsSync(path.join(backup,from + '.previous'))) throw Error('本版本还没有可回退的升级记录');
    const previous = read(path.join(backup,from + '.previous'),64).toString();
    if (!/^[0-9a-f]{64}$/.test(previous)) throw Error('回退记录无效');
    const bytes = read(path.join(backup,previous + '.bak'));
    if (hash(bytes) !== previous) throw Error('备份损坏，未回退');
    const version = identify(bytes);
    replace(target,bytes);
    return '已回退到 v' + version + '，运行组件和用户数据未改动。';
  }

  const next = read(path.join(bundle,'application.bin'));
  const to = hash(next);
  if (to !== read(path.join(bundle,'application.sha256'),128).toString().trim()) throw Error('升级包校验失败');
  if (legacyVersion(to)) throw Error('请使用回退功能恢复旧版');
  const version = communityVersion(next);
  if (to === from) {
    const added = installWithIcons(resources,bundle,()=>{});
    return added ? '当前已是该版本，已补齐社区图标。' : '当前已是该版本，无需重复安装。';
  }
  const incoming = versionOrder(version), active = versionOrder(installed);
  const change = incoming.findIndex((part,i) => part !== active[i]);
  if (change >= 0 && incoming[change] < active[change]) {
    throw Error('升级包早于已安装版本，请下载新版本或使用 Rollback.cmd 回退。');
  }

  // Write a content-addressed recovery point before changing the application.
  // If interrupted before the final rename, the old application remains intact.
  if (!fs.existsSync(backup)) fs.mkdirSync(backup);
  const saved = path.join(backup,from + '.bak');
  if (!fs.existsSync(saved)) replace(saved,current);
  if (hash(read(saved)) !== from) throw Error('已有备份无法校验，已停止更新');
  installWithIcons(resources,bundle,()=>{
    if (legacy) externalize(resources,current);
    replace(path.join(backup,to + '.previous'),Buffer.from(from));
    replace(target,next);
  });
  return '已更新到 v' + version + '。请保留 CommunityUpdate 文件夹，以便回退。';
}

if (require.main === module) {
  try { console.log(update(path.dirname(__dirname),__dirname,process.argv[2] === '--rollback')); }
  catch (error) { console.error('操作未完成：' + error.message); process.exitCode = 1; }
}
module.exports = {update, identify};
