'use strict';
const fs = require('fs');
const path = require('path');

// 地图美化：复用 visibility-resource 的 CDP Fetch Response 拦截通道，
// 在 Response 阶段把地图图片响应体替换为本地图。URL 不变 → 无混合内容 → 不黑屏。
// 本模块只负责：识别地图 URL、扫描本地素材、返回替换图；不自行调用 Fetch.enable。

// 地图图片响应上限：单独设置，避免大图被 SWF 的 MAX_MOVIE 上限挡住而不替换。
const MAP_IMAGE_MAX = 8 * 1024 * 1024;

// 结界保留官方原图的概率（%）：随机替换的同时，仍有一部分沿用原有忍者结界
const ENCHANTMENT_KEEP_PERCENT = 30;

const IMG_EXT_RE = /\.(jpg|jpeg|png)$/i;

// 与 visibility-resource 共用一次 Fetch.enable 的 URL patterns。
// *:// 兼容 http/https；每个资源同时给出「带版本目录」和「根路径」两种形式，
// 末尾 * 允许 ?v=xxx 版本参数。
const MAP_PATTERNS = [];
for (const host of ['res.huoying.qq.com', '*.oasgames.com']) {
  for (const dir of ['assets/battle/scene/', 'assets/battle/enchantment/', 'assets/battle/mapenchant/']) {
    for (const ext of ['jpg', 'png']) {
      MAP_PATTERNS.push(`*://${host}/*/${dir}*.${ext}*`, `*://${host}/${dir}*.${ext}*`);
    }
  }
}

// 每个池：{ files:[路径], byId:Map<文件名去扩展名, 路径> }
const pools = {
  battle: { files: [], byId: new Map() },
  enchantment: { files: [], byId: new Map() },
  all: { files: [], byId: new Map() }, // 公共池：分类池为空时回退
};
let scanned = false;
let logger = null;
const seen = new Set(); // 日志去重，避免刷屏
const SEEN_MAX = 200; // 上限，避免唯一 URL 无限增长

function logOnce(key, msg) {
  if (seen.has(key)) return;
  if (seen.size >= SEEN_MAX) seen.clear();
  seen.add(key);
  if (logger) logger(msg);
}

// 用 pathname 匹配，自动忽略 ?v=xxx 等查询参数（与现有 swf 资源判断一致）。
// 返回 { category, id }：category 为 battle/enchantment，id 为资源标识。
function mapInfo(url) {
  try {
    const p = new URL(url).pathname;
    let m;
    if ((m = p.match(/\/assets\/battle\/scene\/([^/]+)\.(?:jpg|png)$/i))) return { category: 'battle', id: m[1] };
    if ((m = p.match(/\/assets\/battle\/(?:enchantment|mapenchant)\/([^/]+)\.(?:jpg|png)$/i))) return { category: 'enchantment', id: m[1] };
  } catch (_) {}
  return null;
}

function isMapResource(url) {
  return !!mapInfo(url);
}

// 扫描多个目录并合并：dirs 按优先级从低到高排列（靠后的目录覆盖靠前的）。
// 同名文件直接覆盖；同一资源 ID 的不同扩展名文件，也由高优先级目录胜出。
function scanPools(dirs) {
  const byName = new Map(); // 文件名 → { file, rank }
  dirs.forEach((dir, rank) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const entry of entries) {
      if (!entry.isFile() || !IMG_EXT_RE.test(entry.name)) continue;
      byName.set(entry.name, { file: path.join(dir, entry.name), rank });
    }
  });
  const picked = [...byName.values()];
  const byIdRank = new Map(); // 资源 ID → { file, rank }
  for (const item of picked) {
    const id = path.basename(item.file, path.extname(item.file));
    const prev = byIdRank.get(id);
    if (!prev || item.rank > prev.rank) byIdRank.set(id, item);
  }
  return {
    files: picked.map(item => item.file),
    byId: new Map([...byIdRank].map(([id, item]) => [id, item.file])),
  };
}

// app 启动时调用一次：baseDir 为程序目录（与 data 目录同级）。
// 扫描两个位置：随包素材（resources/map-resources）+ 用户自定义（根 map-resources，优先）。
function initialize(baseDir, log) {
  logger = log || null;
  const userDir = path.join(baseDir, 'map-resources');
  const defaultDir = path.join(baseDir, 'resources', 'map-resources');
  const dirsFor = (cat) => [path.join(defaultDir, cat), path.join(userDir, cat)];
  pools.battle = scanPools(dirsFor('battle'));
  pools.enchantment = scanPools(dirsFor('enchantment'));
  pools.all = scanPools(dirsFor('all'));
  scanned = true;
  return {
    battle: pools.battle.files.length,
    enchantment: pools.enchantment.files.length,
    all: pools.all.files.length,
    userDir,
    defaultDir,
  };
}

// 每次请求随机选图：同一张地图每次进入战斗都可能不同（对齐辉夜版「全地图随机」）。
function randomIndex(mod) {
  return Math.floor(Math.random() * mod);
}

function readFile(file) {
  try {
    if (fs.statSync(file).size > MAP_IMAGE_MAX) return null;
    const buf = fs.readFileSync(file);
    return buf && buf.length && buf.length <= MAP_IMAGE_MAX ? buf : null;
  } catch (_) { return null; }
}

// 供 visibility-resource.patchResource 调用：
//   开关关闭 / 无素材 → 返回 null（放行原图）
//   命中 → 返回本地图 Buffer
// 优先级：精确匹配（{分类池}/{id}）→ 分类池随机 → 公共池(all)随机
function patchMapImage(bytes, url, enabled) {
  if (!enabled || !enabled('mapBeauty')) return null;
  if (!scanned) return null;
  const info = mapInfo(url);
  if (!info) return null;
  let pathname = url;
  try { pathname = new URL(url).pathname; } catch (_) {}

  // 1. 精确匹配：分类池里名为 {id} 的文件
  const exact = pools[info.category]?.byId.get(info.id);
  if (exact) {
    const buf = readFile(exact);
    if (buf) {
      logOnce('exact:' + pathname, '地图美化：精确替换 ' + pathname + ' → ' + path.basename(exact));
      return buf;
    }
  }

  // 2. 结界：按比例保留官方原图，随机时也能出现原有忍者结界
  if (info.category === 'enchantment' && Math.random() * 100 < ENCHANTMENT_KEEP_PERCENT) {
    logOnce('keep:' + pathname, '地图美化：结界保留原图 ' + pathname);
    return null;
  }

  // 3. 分类池随机
  const catFiles = pools[info.category]?.files;
  if (catFiles && catFiles.length) {
    const file = catFiles[randomIndex(catFiles.length)];
    const buf = readFile(file);
    if (buf) {
      logOnce('cat:' + info.category + ':' + pathname, '地图美化：已替换 ' + pathname + ' → ' + path.basename(file) + '（' + info.category + '）');
      return buf;
    }
  }

  // 4. 公共池随机（all）
  if (pools.all.files.length) {
    const file = pools.all.files[randomIndex(pools.all.files.length)];
    const buf = readFile(file);
    if (buf) {
      logOnce('all:' + pathname, '地图美化：已替换 ' + pathname + ' → ' + path.basename(file) + '（公共池）');
      return buf;
    }
  }

  logOnce('empty:' + info.category, '地图美化：' + info.category + ' 无可用素材（公共池也为空），保留原图 ' + pathname);
  return null;
}

module.exports = { MAP_PATTERNS, MAP_IMAGE_MAX, isMapResource, patchMapImage, initialize };
