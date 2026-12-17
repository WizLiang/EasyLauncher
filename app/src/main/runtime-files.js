'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const manifest = require('./runtime-manifest.json');

// Only regular files of a known size can supply a runtime component. No
// directory search, filenames from metadata, or executable config files.
function matches(record, bytes) {
  if (!record || !Buffer.isBuffer(bytes) || bytes.length !== record.size) return false;
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  return hash === record.sha256;
}

function readVerified(file, record, io = fs) {
  const stat = io.lstatSync(file);
  if (!record || !stat.isFile() || stat.size !== record.size) throw Error('组件类型或大小不符');
  const bytes = io.readFileSync(file);
  if (!matches(record, bytes)) throw Error('组件校验失败');
  return bytes;
}

function requiredFiles(flashChoice) {
  const selected = flashChoice === 'bundled' ? 'flash32' : 'flash34';
  return Object.keys(manifest).filter(key => ['core', selected].includes(manifest[key].role));
}

const legacyDir = path.resolve(__dirname, '../flash');

function readComponent(resources, key, legacy = legacyDir, records = manifest) {
  if (!Object.prototype.hasOwnProperty.call(records, key)) throw Error('未知组件');
  try {
    return readVerified(path.join(resources, key), records[key]);
  } catch (error) {
    // An invalid external override must never silently select a different file.
    if (error.code !== 'ENOENT' || !key.startsWith('swf/') || !legacy) throw error;
    return readVerified(path.join(legacy, key.slice(4)), records[key]);
  }
}

module.exports = {manifest, matches, readVerified, requiredFiles, readComponent, legacyDir};
