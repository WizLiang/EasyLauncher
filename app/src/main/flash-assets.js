'use strict';
const path = require('path');
const {readComponent} = require('./runtime-files');

class FlashAssetError extends Error {}

function createAssets(resources, log, legacy, records) {
  const cache = new Map(), warned = new Set();
  function read(name) {
    if (cache.has(name)) return cache.get(name);
    try {
      const bytes = readComponent(resources, 'swf/' + name, legacy, records);
      const value = name.endsWith('.json') ? JSON.parse(bytes.toString('utf8')) : bytes;
      cache.set(name, value);
      return value;
    } catch (_) {
      const error = new FlashAssetError('组件缺失或校验失败，已跳过相关增强：' + name);
      if (!warned.has(name)) { warned.add(name); log(error.message); }
      throw error;
    }
  }
  function optional(name) {
    try { return read(name); }
    catch (error) {
      if (!(error instanceof FlashAssetError)) throw error;
      return null;
    }
  }
  return {read, optional};
}

let assets = createAssets(path.resolve(__dirname, '../../resources'), () => {});
function configure(resources, log, legacy) { assets = createAssets(resources, log, legacy); }
module.exports = {
  createAssets, configure, FlashAssetError,
  read: name => assets.read(name), optional: name => assets.optional(name)
};
