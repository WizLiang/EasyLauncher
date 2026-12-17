'use strict';
// A selected archive is data. In Electron use the raw filesystem for ASAR
// files, never require/import code or follow archive links.
const io = process.versions.electron && !process.noAsar ? require('original-fs') : require('fs');
const path = require('path');
const {promisify} = require('util');
const {manifest, matches} = require('./runtime-files');
const {createHash} = require('crypto');
const {originalHash, legacyHash} = require('./runtime-versions');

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
  if (hash !== originalHash && hash !== legacyHash) {
    // An external Community layout may also have its own, unrelated app.asar.
    // Do not parse it. Only a pinned legacy archive can supply missing files.
    if (!required) return;
    throw Error('仅支持原版 1.4.1 或社区版 v1.4.7 的应用包。请检查来源版本。');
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

module.exports = {readSource, readAsar, asarIndex, removeTree};
