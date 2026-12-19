'use strict';
// A selected archive is data. In Electron use the raw filesystem for ASAR
// files, never require/import code or follow archive links.
const io = process.versions.electron && !process.noAsar ? require('original-fs') : require('fs');
const path = require('path');
const {promisify} = require('util');
const {manifest, matches} = require('./runtime-files');
const {createHash} = require('crypto');
const {legacyVersion} = require('./runtime-versions');

const maxAsar = 40 * 1024 * 1024;
const known = key => Object.prototype.hasOwnProperty.call(manifest, key);
const swfKeys = Object.keys(manifest).filter(key => key.startsWith('swf/'));

function asarIndex(bytes) {
  if (bytes.length < 16 || bytes.length > maxAsar || bytes.readUInt32LE(0) !== 4) throw Error('应用包格式不符');
  const start = 8 + bytes.readUInt32LE(4);
  const length = bytes.readUInt32LE(12);
  if (length > 2*1024*1024 || length + 16 > start || start > bytes.length) throw Error('应用包目录异常');
  const root = JSON.parse(bytes.toString('utf8', 16, 16 + length));
  return {start, files:root.files};
}

function readAsar(bytes, files) {
  const {start,files:tree} = asarIndex(bytes);
  const flash = tree?.src?.files?.flash?.files;
  for (const key of swfKeys) {
    if (matches(manifest[key], files.get(key))) continue;
    const info = flash && flash[key.slice(4)];
    if (!info || info.link || info.unpacked || info.size !== manifest[key].size ||
        typeof info.offset !== 'string' || !/^\d{1,9}$/.test(info.offset)) continue;
    const pos = start + Number(info.offset);
    if (pos + info.size <= bytes.length) files.set(key, bytes.subarray(pos,pos + info.size));
  }
}

function readLegacy(bytes, files, required = true) {
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (!legacyVersion(hash)) {
    // An external Community layout may also have its own, unrelated app.asar.
    // Do not parse it. Only a pinned legacy archive can supply missing files.
    if (!required) return;
    throw Error('仅支持原版 1.4.1 或正式补丁 1.4.6、1.4.7 的应用包。请检查来源版本。');
  }
  readAsar(bytes, files);
}

function stat(file) {
  try { return io.lstatSync(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function readFile(file, limit) {
  const info = stat(file);
  if (!info || !info.isFile() || info.size > limit) throw Error('来源文件类型或大小异常');
  return io.readFileSync(file);
}

function fromDirectory(root, archive) {
  const files = new Map();
  if (!stat(root)?.isDirectory()) throw Error('请选择启动器目录或其中的 resources 文件夹');
  for (const [key, record] of Object.entries(manifest)) {
    const [dir,name] = key.split('/');
    const directory = path.join(root,dir);
    if (!stat(directory)?.isDirectory()) continue;
    const file = path.join(directory,name);
    const info = stat(file);
    if (!info?.isFile() || info.size !== record.size) continue;
    const bytes = readFile(file,record.size);
    if (matches(record,bytes)) files.set(key,bytes);
  }
  const required = Boolean(archive) || !files.has('swf/visibility.abc');
  if (required || swfKeys.some(key => !files.has(key))) {
    const file = archive || path.join(root,'app.asar');
    if (stat(file)?.isFile()) readLegacy(readFile(file,maxAsar),files,required);
  }
  return files;
}

async function fromZip(file) {
  const {open} = require('yauzl');
  const zip = await promisify(open)(file, {lazyEntries:true,autoClose:false});
  const files = new Map();
  try {
    if (zip.entryCount > 4096) throw Error('压缩包目录过大');
    let archive, prefix;
    await new Promise((resolve, reject) => {
      let finished = false;
      function fail(error) { finished = true; reject(error); }
      function next() { if (!finished) zip.readEntry(); }
      zip.on('error', fail);
      zip.once('end', resolve);
      zip.on('entry', entry => {
        // Only accept a flat release or one enclosing directory. Never write
        // a path taken from a ZIP to disk or open unrelated entries.
        const match = /^((?:[^/]+\/)?resources\/)(.+)$/.exec(entry.fileName);
        if (!match || /^data\//i.test(match[1])) return next();
        const key = match[2];
        if (key !== 'app.asar' && !known(key)) return next();
        if ((prefix && prefix !== match[1]) || files.has(key) || (key === 'app.asar' && archive)) {
          return fail(Error('压缩包中有重复组件或多个安装目录'));
        }
        prefix = match[1];
        const limit = key === 'app.asar' ? maxAsar : manifest[key].size;
        if (entry.uncompressedSize > limit || entry.isEncrypted() ||
            ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000) {
          return fail(Error('压缩包中的组件类型或大小不符'));
        }
        zip.openReadStream(entry,(error,stream) => {
          if (error) return fail(error);
          let total = 0;
          const chunks = [];
          stream.on('error',fail);
          stream.on('data', chunk => {
            total += chunk.length;
            if (total > limit) { stream.destroy(); fail(Error('组件解压超出大小限制')); }
            else chunks.push(chunk);
          });
          stream.on('end',() => {
            if (key === 'app.asar') archive = Buffer.concat(chunks);
            else files.set(key,Buffer.concat(chunks));
            next();
          });
        });
      });
      next();
    });
    if (!archive) throw Error('没有找到可识别的应用包，请选择完整的 1.4.1 ZIP');
    readLegacy(archive,files);
    return files;
  } finally { zip.close(); }
}

function removeTree(dir) {
  if (io.rmSync) io.rmSync(dir, {recursive:true, force:true});
  else io.rmdirSync(dir, {recursive:true}); // Node 12 in Electron 11
}

async function readSource(source) {
  const info = stat(source);
  if (info?.isDirectory()) {
    const nested = path.join(source,'resources');
    return fromDirectory(stat(nested) ? nested : source);
  }
  if (!info?.isFile()) throw Error('请选择普通文件或目录');
  if (/\.asar(?:\.before-pr6)?$/i.test(source)) return fromDirectory(path.dirname(source),source);
  if (/\.zip$/i.test(source)) return fromZip(source);
  throw Error('请选择 1.4.1 ZIP、app.asar 或已安装目录');
}

function isOriginalInstall(root) {
  try {
    const resources = path.join(root,'resources');
    if (!stat(root)?.isDirectory() || !stat(resources)?.isDirectory()) return false;
    const bytes = readFile(path.join(resources,'app.asar'),maxAsar);
    return legacyVersion(createHash('sha256').update(bytes).digest('hex')) === '1.4.1';
  } catch (_) { return false; }
}

// A user may have quit at the previous build's first-run prompt, leaving
// 1.4.1 data completely untouched. Follow only the exact test packages that
// could have shown that prompt, never a loose backup or a version string.
const earlyLocalTests = new Set([
  'b9c96cfb2c1122f34d9e2b4be7551bce998187ddfa3e9085c898e5c7ec748ad7',
  '9d7dbb1f7b16891ad56b0a378aaa880c6bb455baf480617f07040ac805a50a0b'
]);
const pendingUpdates = new Set([
  '255cfe254ba8f3dc1844487e1418d5f2f9078099be5a50fc64e3b320ceba5438',
  'f0015e044cded9492419d727bb108b1fe858c7c1940e7e58fd01bdf94b1884dc',
  '6176c7b4b2b30c52c9c1f11038d3a5f6c6c2af8d967a1e29b05c6025da4efb90',
  '2b5ef7983fd11f646d470ede73c151e93bd4f857cdc980457b82c022703a2e50',
  ...earlyLocalTests
]);

function upgradedFromOriginal(resources, pendingLocal = false) {
  try {
    const backups = path.join(resources,'community-backups');
    if (!stat(backups)?.isDirectory()) return false;
    const current = readFile(path.join(resources,'app.asar'),maxAsar);
    let digest = createHash('sha256').update(current).digest('hex');
    const seen = new Set([digest]);
    while (seen.size <= pendingUpdates.size + 1) {
      const previous = readFile(path.join(backups,digest + '.previous'),64).toString();
      if (pendingLocal && seen.size === 1 && !earlyLocalTests.has(previous)) return false;
      const original = legacyVersion(previous) === '1.4.1';
      if (seen.has(previous) || (!original && !pendingUpdates.has(previous))) return false;
      const saved = readFile(path.join(backups,previous + '.bak'),maxAsar);
      if (createHash('sha256').update(saved).digest('hex') !== previous) return false;
      if (original) return true;
      seen.add(previous);
      digest = previous;
    }
    return false;
  } catch (_) { return false; }
}

module.exports = {isOriginalInstall, upgradedFromOriginal, readSource, readAsar, asarIndex, removeTree};
