'use strict';
const fs = require('fs');
const path = require('path');
const {manifest, matches, readComponent, readVerified, requiredFiles} = require('./runtime-files');

function checkDirectory(dir, allowMissing = false) {
  try {
    if (!fs.lstatSync(dir).isDirectory()) throw Error('组件目录不能是链接或普通文件');
  } catch (error) {
    if (error.code !== 'ENOENT' || !allowMissing) throw error;
  }
}

function installed(resources, key) {
  try {
    checkDirectory(path.dirname(path.join(resources,key)), true);
    readComponent(resources, key);
    return true;
  } catch (_) { return false; }
}

function inspectRuntime(resources, choice) {
  const missing = requiredFiles(choice).filter(key => !installed(resources,key));
  const disabled = new Set();
  for (const name of ['easy-audio-volume.exe','easy-clockctl.exe','easy-clock.dll']) {
    const key = 'native/' + name;
    if (!installed(resources,key)) disabled.add(key);
  }
  return {missing, disabled};
}

function importPlan(files, required, has, records = manifest) {
  const accepted = new Map();
  for (const [key, record] of Object.entries(records)) {
    if (matches(record,files.get(key))) accepted.set(key,files.get(key));
  }
  const missing = required.filter(key => !accepted.has(key) && !has(key));
  if (missing.length) throw Error('缺少或无法校验 ' + missing.join('、') + '。请选择包含配套文件的完整安装目录或安装包。');
  if (!accepted.size) throw Error('没有找到可识别的运行组件。请选择完整安装目录或安装包。');
  for (const key of accepted.keys()) if (has(key)) accepted.delete(key);
  return accepted;
}

// Only the fixed manifest determines destination paths. Stage on the same
// volume and verify all writes before replacing anything in resources/.
function commitFiles(resources, plan, verify, records = manifest) {
  const {removeTree} = require('./runtime-source');
  checkDirectory(resources);
  const stage = fs.mkdtempSync(path.join(resources,'.import-'));
  const changes = [];
  let keepStage = false;
  try {
    for (const [key, bytes] of plan) {
      if (!Object.prototype.hasOwnProperty.call(records,key)) throw Error('未知运行组件');
      const target = path.join(resources,key);
      checkDirectory(path.dirname(target),true);
      const temp = path.join(stage,'new-' + changes.length);
      fs.writeFileSync(temp,bytes,{flag:'wx'});
      readVerified(temp,records[key]);
      changes.push({target,temp,key});
    }
    for (const item of changes) {
      const dir = path.dirname(item.target);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir);
      checkDirectory(dir);
      let old;
      try { old = fs.lstatSync(item.target); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (old) {
        if (!old.isFile()) throw Error('目标组件不是普通文件');
        const backup = item.temp + '.old';
        // Keep the original in place until the atomic rename succeeds, even
        // if the process is interrupted between preparing and replacing it.
        fs.copyFileSync(item.target,backup,fs.constants.COPYFILE_EXCL);
        item.backup = backup;
      }
      fs.renameSync(item.temp,item.target);
      item.written = true;
      readVerified(item.target,records[item.key]);
    }
    verify();
    return changes.length;
  } catch (error) {
    for (const item of changes.reverse()) {
      try {
        if (!item.written) continue;
        if (item.backup) fs.renameSync(item.backup,item.target);
        else fs.unlinkSync(item.target);
      } catch (_) { keepStage = true; }
    }
    if (keepStage) throw Error('部分文件被占用，请保留 resources/' + path.basename(stage) + ' 并检查备份');
    throw error;
  } finally {
    if (!keepStage) removeTree(stage);
  }
}

async function importRuntime(source, resources, choice) {
  const files = await require('./runtime-source').readSource(source);
  const plan = importPlan(files,requiredFiles(choice),key => installed(resources,key));
  return commitFiles(resources,plan,() => {
    if (inspectRuntime(resources,choice).missing.length) throw Error('导入后复检失败');
  });
}

module.exports = {inspectRuntime, importRuntime, importPlan, commitFiles};
