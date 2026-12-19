'use strict';
const fs = require('fs').promises;
const path = require('path');
const NATIVE_SESSION_FORMAT = 2;

function isTemporaryGamePartition(name) {
  return typeof name === 'string' && /^game-\d+-\d+-tab-\d{13}-\d+$/.test(name);
}

function isAccountPartition(partition) {
  return isRememberedPartition(partition) || isLegacyAccountPartition(partition);
}

function isLegacyAccountPartition(partition) {
  return typeof partition === 'string' && /^persist:qq-\d{5,12}-zone-(?:\d{1,8}|default)$/.test(partition);
}

function isRememberedPartition(partition) {
  return typeof partition === 'string' && /^persist:official-[0-9a-f]{32}$/.test(partition);
}

async function inspectAccountPartitions(profile) {
  try {
    const directory = path.join(profile, 'Partitions');
    if (!(await fs.lstat(directory)).isDirectory()) throw new Error('游戏分区路径不是普通目录');
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const partitions = entries.filter(entry => entry.isDirectory()).map(entry => 'persist:' + entry.name).filter(isAccountPartition);
    const layout = partitions.some(isLegacyAccountPartition) ? 'legacy' : entries.some(entry => entry.isDirectory()) ? 'other' : 'empty';
    return {partitions,layout};
  } catch (error) {
    if (error.code === 'ENOENT') return {partitions:[],layout:'absent'};
    throw error;
  }
}

async function listAccountPartitions(profile) {
  return (await inspectAccountPartitions(profile)).partitions;
}

function isPersistentGamePartition(partition) {
  if (isAccountPartition(partition)) return true;
  return typeof partition === 'string' && /^persist:(?:game-\d+-\d+(?:-[\w-]+)?|qq-\d{5,12}-zone-(?:\d+|default))$/.test(partition);
}

async function clearGameSessionStorage(ses, profile, partition) {
  if (!ses || typeof ses.clearStorageData !== 'function') throw new Error('浏览器会话不支持清理存储');
  await ses.clearStorageData();
  if (ses.cookies && typeof ses.cookies.flushStore === 'function') {
    await ses.cookies.flushStore();
  }
  if (profile && isPersistentGamePartition(partition)) {
    // Electron 11 can resolve clearStorageData even when an IndexedDB file is locked.
    const directory = path.join(profile, 'Partitions', partition.slice('persist:'.length), 'IndexedDB');
    try {
      if (!(await fs.lstat(directory)).isDirectory() || (await fs.readdir(directory)).length) {
        throw new Error('游戏分区仍有 IndexedDB 数据，请关闭占用后重试');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

async function clearRestoredGameSessions(profile, fromPartition) {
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
    await clearGameSessionStorage(fromPartition(partition), profile, partition);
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

async function clearPartitionCaches(profile, clearCache, mode='all') {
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
      if(mode==='legacy'||!isPersistentGamePartition('persist:'+entry.name))continue;
      const bytes = await clearCache(entry.name);
      report.cacheSessions++;
      if (bytes === null) report.unmeasured++;
      else report.cacheBytes += bytes;
      continue;
    }
    if(mode==='web')continue;
    const target = path.join(directory, entry.name);
    const bytes = await folderBytes(target).catch(() => null);
    report.removed++;
    if (bytes === null) report.unmeasured++;
    else report.removedBytes += bytes;
    if(mode==='inspect')continue;
    // Only remove legacy names generated for manually opened tabs.
    if (fs.rm) await fs.rm(target, { recursive: true, force: true });
    else await fs.rmdir(target, { recursive: true });
  }
  return report;
}

module.exports = { NATIVE_SESSION_FORMAT, isAccountPartition, isLegacyAccountPartition, isRememberedPartition, inspectAccountPartitions, listAccountPartitions, isTemporaryGamePartition, isPersistentGamePartition, clearGameSessionStorage, clearRestoredGameSessions, clearPartitionCaches, clearSessionCache };
