'use strict';
const fs = require('fs').promises;
const path = require('path');

function isTemporaryGamePartition(name) {
  return typeof name === 'string' && /^game-\d+-\d+-tab-\d{13}-\d+$/.test(name);
}

function isPersistentGamePartition(partition) {
  return typeof partition === 'string' && /^persist:(?:game-\d+-\d+(?:-[\w-]+)?|qq-\d{5,12}-zone-(?:\d+|default))$/.test(partition);
}

async function listQqPartitions(profile, qq, knownZones = []) {
  if (typeof qq !== 'string' || !/^\d{5,12}$/.test(qq)) return [];
  const partitions = new Set();
  for (const zone of knownZones) {
    if (/^\d{1,8}$/.test(String(zone || ''))) {
      partitions.add(`persist:qq-${qq}-zone-${zone}`);
    }
  }
  const directory = path.join(profile, 'Partitions');
  const pattern = new RegExp(`^qq-${qq}-zone-\\d{1,8}$`);
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && pattern.test(entry.name)) {
        partitions.add('persist:' + entry.name);
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return [...partitions];
}

async function clearSessionAuthCookies(ses) {
  if (!ses || typeof ses.clearStorageData !== 'function') throw new Error('浏览器会话不支持清理 Cookie');
  await ses.clearStorageData({ storages: ['cookies'] });
  if (ses.cookies && typeof ses.cookies.flushStore === 'function') {
    await ses.cookies.flushStore();
  }
}

async function clearRestoredGameCookies(profile, fromPartition) {
  const directory = path.join(profile, 'Partitions');
  let entries;
  try {
    if (!(await fs.lstat(directory)).isDirectory()) throw new Error('游戏分区路径不是普通目录');
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const entry of entries) {
    const partition = 'persist:' + entry.name;
    if (!isPersistentGamePartition(partition)) continue;
    if (!entry.isDirectory()) throw new Error('游戏分区不是普通目录');
    await clearSessionAuthCookies(fromPartition(partition));
  }
}

async function folderBytes(directory) {
  let bytes = 0;
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) bytes += await folderBytes(target);
    else if (entry.isFile()) bytes += (await fs.lstat(target)).size;
  }
  return bytes;
}

async function clearSessionCache(session) {
  const readSize = async () => {
    try { return await session.getCacheSize(); }
    catch (_) { return -1; }
  };
  const before = await readSize();
  await session.clearCache();
  const after = await readSize();
  return Number.isFinite(before) && Number.isFinite(after) && before >= 0 && after >= 0 ? Math.max(0, before - after) : null;
}

async function clearPartitionCaches(profile, clearCache) {
  const report = { removed: 0, removedBytes: 0, cacheSessions: 0, cacheBytes: 0, unmeasured: 0 };
  const directory = path.join(profile, 'Partitions');
  let entries;
  try {
    if (!(await fs.lstat(directory)).isDirectory()) return report;
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return report;
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!isTemporaryGamePartition(entry.name)) {
      const bytes = await clearCache(entry.name);
      report.cacheSessions++;
      if (bytes === null) report.unmeasured++;
      else report.cacheBytes += bytes;
      continue;
    }
    const target = path.join(directory, entry.name);
    const bytes = await folderBytes(target).catch(() => null);
    // Only remove legacy names generated for manually opened tabs.
    if (fs.rm) await fs.rm(target, { recursive: true, force: true });
    else await fs.rmdir(target, { recursive: true });
    report.removed++;
    if (bytes === null) report.unmeasured++;
    else report.removedBytes += bytes;
  }
  return report;
}

module.exports = { isTemporaryGamePartition, isPersistentGamePartition, listQqPartitions, clearSessionAuthCookies, clearRestoredGameCookies, clearPartitionCaches, clearSessionCache };
