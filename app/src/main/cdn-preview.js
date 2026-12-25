'use strict';

const EventEmitter = require('events');
const fs = require('fs');
const https = require('https');
const path = require('path');
const zlib = require('zlib');
const lzma = require('lzma-purejs');
const { atomicWrite } = require('./settings');

const GAME_VERSION_URL = 'https://game.huoying.qq.com/version.js';
const CDN_ORIGIN = 'https://res.huoying.qq.com';
const CHINA_OFFSET_MS = 8 * 3600 * 1000;
const WED_PROBE_INTERVAL_MS = 8 * 60 * 1000;
const WED_LOGIN_DELAY_MS = 6000;
const WED_START_MINUTE = 8 * 60 + 30;  // 北京时间周三 08:30
const WED_END_MINUTE = 22 * 60 + 30;   // 北京时间周三 22:30
const REQUEST_TIMEOUT_MS = 15000;
const PREVIEW_MAX_AGE_MS = 30 * 3600 * 1000; // 非周三场景超过 30 小时自动视为已过周四维护窗口
const MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024;
const MAX_UNZIP_BYTES = 32 * 1024 * 1024;
const MAX_AMF_DEPTH = 24;
const MAX_AMF_ENTRIES = 200000;
const MAX_AMF_OPS = 500000;
const USER_AGENT = 'EasyLauncher-CDN-Preview';

const ELEMENT_MAP = Object.freeze({
  '1': '水',
  '2': '火',
  '3': '风',
  '4': '雷',
  '5': '土'
});

const SKILL_TYPE_MAP = Object.freeze({
  '0': '普攻',
  '1': '追打',
  '2': '奥义',
  '3': '被动',
  '4': '被动'
});

const VERSION_PATH_RE = /^\/NarutoBeta\d+\.\d+Build\d+\/(?:resource\.cfg|(?:config|assets)\/[A-Za-z0-9_./-]+)$/;
const IMAGE_PATH_RE = /^\/NarutoBeta\d+\.\d+Build\d+\/assets\/[A-Za-z0-9_./-]+\.(?:jpg|jpeg|png)$/i;

const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 6 });

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function getBeijingParts(nowMs) {
  const ts = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const d = new Date(ts + CHINA_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const second = d.getUTCSeconds();
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dow: d.getUTCDay(), // 0=Sun ... 3=Wed ... 6=Sat
    dateStr: year + '-' + pad2(month) + '-' + pad2(day),
    minuteOfDay: hour * 60 + minute
  };
}

function formatBeijingTime(unixSecOrMs, isMs) {
  const n = Number(unixSecOrMs);
  if (!Number.isFinite(n) || n <= 0) return '';
  const p = getBeijingParts(isMs ? n : n * 1000);
  return p.year + '-' + pad2(p.month) + '-' + pad2(p.day) + ' ' + pad2(p.hour) + ':' + pad2(p.minute) + ':' + pad2(p.second);
}

function formatShortBeijing(unixSec) {
  const n = Number(unixSec);
  if (!Number.isFinite(n) || n <= 0) return '';
  const p = getBeijingParts(n * 1000);
  return pad2(p.month) + '-' + pad2(p.day) + ' ' + pad2(p.hour) + ':' + pad2(p.minute);
}

function formatLastModifiedBeijing(lmHeader) {
  if (!lmHeader) return '';
  const ms = Date.parse(String(lmHeader));
  if (!Number.isFinite(ms)) return '';
  return formatBeijingTime(ms, true);
}

function isWednesdayBeijing(nowMs) {
  return getBeijingParts(nowMs).dow === 3;
}

function isWednesdayProbeWindow(nowMs) {
  const p = getBeijingParts(nowMs);
  return p.dow === 3 && p.minuteOfDay >= WED_START_MINUTE && p.minuteOfDay <= WED_END_MINUTE;
}

function parseGameVersion(verStr) {
  const m = String(verStr || '').trim().match(/^([A-Za-z]+)(\d+)\.(\d+)Build(\d+)$/);
  if (!m) return null;
  return {
    raw: m[0],
    prefix: m[1],
    major: Number(m[2]),
    minor: Number(m[3]),
    build: Number(m[4])
  };
}

function compareGameVersion(a, b) {
  const pa = parseGameVersion(a);
  const pb = parseGameVersion(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.build - pb.build;
}

function formatGameVersion(prefix, major, minor, build) {
  return String(prefix || 'NarutoBeta') + String(major) + '.' + String(minor) + 'Build' + String(build);
}

function parseVersionJs(text) {
  const src = String(text || '');
  const out = Object.create(null);
  const re = /var\s+([A-Za-z0-9_]+)\s*=\s*["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    out[m[1]] = m[2];
  }
  return out;
}

function validateAllowedUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
    if (u.pathname.includes('..')) return null;
    if (u.hostname === 'game.huoying.qq.com' && u.pathname === '/version.js') return u;
    if (u.hostname === 'res.huoying.qq.com' && VERSION_PATH_RE.test(u.pathname)) return u;
    return null;
  } catch (_) {
    return null;
  }
}

function isSafeCdnImageUrl(urlStr) {
  try {
    const u = new URL(String(urlStr || ''));
    return u.protocol === 'https:' && !u.port && !u.username && !u.password &&
      u.hostname === 'res.huoying.qq.com' && !u.pathname.includes('..') &&
      IMAGE_PATH_RE.test(u.pathname) && !u.search && !u.hash;
  } catch (_) {
    return false;
  }
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
}

function stripCdata(str) {
  return String(str || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function cleanGameRichText(str) {
  return decodeXmlEntities(stripCdata(str))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?font[^>]*>/gi, '')
    .replace(/<\/?[A-Za-z][A-Za-z0-9]*(?:\s[^>]*)?\/?>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseXmlRows(xmlText) {
  const rows = [];
  const src = String(xmlText || '');
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const fieldRe = /<([A-Za-z0-9_:-]+)(?:\s+[^>]*)?>([\s\S]*?)<\/\1>|<([A-Za-z0-9_:-]+)\s*\/>/g;
  let rm;
  while ((rm = rowRe.exec(src)) !== null) {
    const body = rm[1];
    const obj = Object.create(null);
    fieldRe.lastIndex = 0;
    let fm;
    while ((fm = fieldRe.exec(body)) !== null) {
      if (fm[3]) obj[fm[3]] = '';
      else obj[fm[1]] = decodeXmlEntities(stripCdata(fm[2])).trim();
    }
    rows.push(obj);
  }
  return rows;
}

function indexRowsByKey(rows, keyField) {
  const map = Object.create(null);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const k = String(r[keyField] || '').trim();
    if (k) map[k] = r;
  }
  return map;
}

function parseXmlAttributes(tagAttrText) {
  const attrs = Object.create(null);
  const re = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(String(tagAttrText || ''))) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
  }
  return attrs;
}

// 解析 resource.cfg 内的 AMF3 Dictionary（带边界、深度与操作预算保护）
class Amf3Reader {
  constructor(buf) {
    this.buf = buf;
    this.pos = 0;
    this.ops = 0;
    this.strRefs = [];
    this.objRefs = [];
    this.traitRefs = [];
  }

  tick() {
    if (++this.ops > MAX_AMF_OPS) throw new Error('AMF3 解析操作次数超限');
  }

  readObjRef(idx) {
    if (idx < 0 || idx >= this.objRefs.length) throw new Error('AMF3 对象引用越界');
    return this.objRefs[idx];
  }

  ensure(n) {
    if (n < 0 || this.pos + n > this.buf.length) throw new Error('AMF3 数据越界');
  }

  readU8() {
    this.ensure(1);
    return this.buf[this.pos++];
  }

  readU29() {
    let acc = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.readU8();
      if (i < 3) {
        acc = (acc << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) return acc;
      } else {
        return (acc << 8) | b;
      }
    }
    return acc;
  }

  readString() {
    this.tick();
    const ref = this.readU29();
    if ((ref & 1) === 0) {
      const idx = ref >> 1;
      if (idx < 0 || idx >= this.strRefs.length) throw new Error('AMF3 字符串引用越界');
      return this.strRefs[idx];
    }
    const len = ref >> 1;
    if (len === 0) return '';
    this.ensure(len);
    const s = this.buf.toString('utf8', this.pos, this.pos + len);
    this.pos += len;
    this.strRefs.push(s);
    return s;
  }

  readValue(depth = 0) {
    this.tick();
    if (depth > MAX_AMF_DEPTH) throw new Error('AMF3 嵌套深度超限');
    const marker = this.readU8();
    if (marker === 0x00 || marker === 0x01) return null;
    if (marker === 0x02) return false;
    if (marker === 0x03) return true;
    if (marker === 0x04) {
      const v = this.readU29();
      return v >= 0x10000000 ? v - 0x20000000 : v;
    }
    if (marker === 0x05) {
      this.ensure(8);
      const v = this.buf.readDoubleBE(this.pos);
      this.pos += 8;
      return v;
    }
    if (marker === 0x06) return this.readString();
    if (marker === 0x07 || marker === 0x0b) {
      const ref = this.readU29();
      if ((ref & 1) === 0) return this.readObjRef(ref >> 1);
      const len = ref >> 1;
      this.ensure(len);
      const s = this.buf.toString('utf8', this.pos, this.pos + len);
      this.pos += len;
      this.objRefs.push(s);
      return s;
    }
    if (marker === 0x08) {
      const ref = this.readU29();
      if ((ref & 1) === 0) return this.readObjRef(ref >> 1);
      this.ensure(8);
      const v = this.buf.readDoubleBE(this.pos);
      this.pos += 8;
      this.objRefs.push(v);
      return v;
    }
    if (marker === 0x09) {
      const ref = this.readU29();
      if ((ref & 1) === 0) return this.readObjRef(ref >> 1);
      const denseLen = ref >> 1;
      if (denseLen > MAX_AMF_ENTRIES) throw new Error('AMF3 数组元素超限');
      const arr = [];
      this.objRefs.push(arr);
      let terminated = false;
      for (let guard = 0; guard < MAX_AMF_ENTRIES; guard++) {
        const k = this.readString();
        if (!k) { terminated = true; break; }
        const val = this.readValue(depth + 1);
        if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
          Object.defineProperty(arr, k, { value: val, enumerable: true, writable: true, configurable: true });
        }
      }
      if (!terminated) throw new Error('AMF3 数组关联键超限');
      for (let i = 0; i < denseLen; i++) arr.push(this.readValue(depth + 1));
      return arr;
    }
    if (marker === 0x0a) {
      const ref = this.readU29();
      if ((ref & 1) === 0) return this.readObjRef(ref >> 1);
      let trait;
      if ((ref & 2) === 0) {
        const idx = ref >> 2;
        if (idx < 0 || idx >= this.traitRefs.length) throw new Error('AMF3 类型引用越界');
        trait = this.traitRefs[idx];
      } else {
        if ((ref & 4) !== 0) throw new Error('不支持的 AMF3 Externalizable 对象');
        const dyn = (ref & 8) !== 0;
        const count = ref >> 4;
        if (count > 256) throw new Error('AMF3 成员数超限');
        const className = this.readString();
        const members = [];
        for (let i = 0; i < count; i++) members.push(this.readString());
        trait = { className, dyn, members };
        this.traitRefs.push(trait);
      }
      const obj = Object.create(null);
      this.objRefs.push(obj);
      for (let i = 0; i < trait.members.length; i++) {
        obj[trait.members[i]] = this.readValue(depth + 1);
      }
      if (trait.dyn) {
        let terminated = false;
        for (let guard = 0; guard < MAX_AMF_ENTRIES; guard++) {
          const k = this.readString();
          if (!k) { terminated = true; break; }
          obj[k] = this.readValue(depth + 1);
        }
        if (!terminated) throw new Error('AMF3 动态对象键超限');
      }
      return obj;
    }
    if (marker === 0x0c) {
      const ref = this.readU29();
      if ((ref & 1) === 0) return this.readObjRef(ref >> 1);
      const len = ref >> 1;
      this.ensure(len);
      const slice = this.buf.subarray(this.pos, this.pos + len);
      this.pos += len;
      this.objRefs.push(slice);
      return slice;
    }
    if (marker === 0x11) {
      const ref = this.readU29();
      if ((ref & 1) === 0) return this.readObjRef(ref >> 1);
      const count = ref >> 1;
      if (count > MAX_AMF_ENTRIES) throw new Error('AMF3 字典项数超限');
      this.readU8(); // weakKeys flag
      const dict = Object.create(null);
      this.objRefs.push(dict);
      for (let i = 0; i < count; i++) {
        const k = this.readValue(depth + 1);
        const v = this.readValue(depth + 1);
        if (typeof k === 'string') dict[k] = v;
      }
      return dict;
    }
    throw new Error('不支持的 AMF3 类型标记: 0x' + marker.toString(16));
  }
}

function decompressLzmaSafe(rawBuf) {
  if (!Buffer.isBuffer(rawBuf) || rawBuf.length < 13) throw new Error('resource.cfg 头部无效');
  if (rawBuf[0] >= 225) throw new Error('resource.cfg LZMA 属性无效');
  const dictSize = rawBuf.readUInt32LE(1);
  if (dictSize > MAX_UNZIP_BYTES) throw new Error('resource.cfg LZMA 字典超出安全上限');
  const outLo = rawBuf.readUInt32LE(5);
  const outHi = rawBuf.readUInt32LE(9);
  if (outHi !== 0 || outLo <= 0 || outLo > MAX_UNZIP_BYTES) {
    throw new Error('resource.cfg 解压体积超出安全上限');
  }
  const out = Buffer.from(lzma.decompressFile(rawBuf));
  if (out.length > MAX_UNZIP_BYTES) throw new Error('resource.cfg 解压结果超出安全上限');
  return out;
}

function parseResourceCfg(rawBuf) {
  const dec = decompressLzmaSafe(rawBuf);
  if (dec.length < 8) throw new Error('resource.cfg 解压结果过短');
  const amfLen = dec.readUInt32BE(0);
  if (amfLen <= 0 || 4 + amfLen > dec.length) throw new Error('resource.cfg 清单长度越界');
  const versionMap = new Amf3Reader(dec.subarray(4, 4 + amfLen)).readValue();
  return versionMap && typeof versionMap === 'object' ? versionMap : Object.create(null);
}

function httpRequest(urlStr, options = {}) {
  const urlObj = validateAllowedUrl(urlStr);
  if (!urlObj) return Promise.reject(new Error('拒绝访问非允许域名的地址'));
  const method = options.method === 'HEAD' ? 'HEAD' : 'GET';
  const timeoutMs = Number(options.timeoutMs) || REQUEST_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      if (typeof options.onDone === 'function') options.onDone(req);
      fn(val);
    };
    const req = https.request(urlObj, {
      method,
      agent: httpsAgent,
      headers: {
        'User-Agent': USER_AGENT,
        'Cache-Control': 'no-cache'
      }
    }, res => {
      const status = res.statusCode || 0;
      if (method === 'HEAD') {
        res.resume();
        res.on('end', () => done(resolve, { statusCode: status, headers: res.headers || {}, body: Buffer.alloc(0) }));
        res.on('close', () => done(resolve, { statusCode: status, headers: res.headers || {}, body: Buffer.alloc(0) }));
        res.on('error', err => done(reject, err));
        return;
      }
      if (status !== 200) {
        const headers = res.headers || {};
        res.destroy();
        req.destroy();
        done(resolve, { statusCode: status, headers, body: Buffer.alloc(0) });
        return;
      }
      const declaredLen = Number(res.headers['content-length']);
      if (Number.isFinite(declaredLen) && declaredLen > MAX_DOWNLOAD_BYTES) {
        req.destroy();
        done(reject, new Error('响应体积超出上限'));
        return;
      }
      const chunks = [];
      let total = 0;
      res.on('data', chunk => {
        total += chunk.length;
        if (total > MAX_DOWNLOAD_BYTES) {
          req.destroy();
          done(reject, new Error('响应体积超出上限'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => done(resolve, { statusCode: status, headers: res.headers || {}, body: Buffer.concat(chunks) }));
      res.on('aborted', () => done(reject, new Error('响应连接中断')));
      res.on('close', () => {
        if (!res.complete) done(reject, new Error('响应未完整结束'));
      });
      res.on('error', err => done(reject, err));
    });
    if (typeof options.onRequest === 'function') options.onRequest(req);
    timer = setTimeout(() => {
      req.destroy();
      done(reject, new Error('请求超时'));
    }, timeoutMs);
    timer.unref();
    req.on('error', err => done(reject, err));
    req.end();
  });
}

function resolveCdnUrl(vmap, relPath, fallbackVer) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.includes('..')) return '';
  const info = vmap && vmap[norm];
  const tag = info && typeof info === 'object' && info.tag ? String(info.tag) : String(fallbackVer || '');
  if (!parseGameVersion(tag)) return '';
  const url = CDN_ORIGIN + '/' + tag + '/' + norm;
  return validateAllowedUrl(url) ? url : '';
}

function getEntryTag(vmap, relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const info = vmap && vmap[norm];
  return info && typeof info === 'object' && info.tag ? String(info.tag) : '';
}

function isZlibHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 2) return false;
  const cmf = buf[0];
  const flg = buf[1];
  return (cmf & 0x0f) === 0x08 && (cmf >> 4) <= 7 && ((cmf * 256 + flg) % 31) === 0;
}

// Electron 11.5 (Node 12.18.3) 不支持 zlib.inflateSync 的 maxOutputLength，必须流式限流解压。
function decodeMaybeZlibText(buf, maxBytes = MAX_UNZIP_BYTES) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return Promise.resolve('');
  if (!isZlibHeader(buf)) return Promise.resolve(buf.toString('utf8'));
  return new Promise((resolve, reject) => {
    const inflate = zlib.createInflate({ chunkSize: 32768 });
    const chunks = [];
    let total = 0;
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      fn(val);
    };
    inflate.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('XML 解压体积超出安全上限');
        inflate.destroy(err);
        finish(reject, err);
        return;
      }
      chunks.push(chunk);
    });
    inflate.on('end', () => finish(resolve, Buffer.concat(chunks).toString('utf8')));
    inflate.on('error', err => finish(reject, err));
    inflate.end(buf);
  });
}

function diffActivitySchedules(oldXml, newXml) {
  const oldMap = indexRowsByKey(parseXmlRows(oldXml), 'id');
  const newRows = parseXmlRows(newXml);
  const out = [];
  for (const nv of newRows) {
    const id = String(nv.id || '').trim();
    if (!id) continue;
    const ov = oldMap[id] || null;
    if (ov && ov.beginTime === nv.beginTime && ov.endTime === nv.endTime && ov.name === nv.name) continue;
    const beginSec = Number(nv.beginTime) || 0;
    const endSec = Number(nv.endTime) || 0;
    const durationDays = beginSec > 0 && endSec > beginSec
      ? Math.max(1, Math.round((endSec - beginSec + 18000) / 86400))
      : 0;
    out.push({
      id,
      name: nv.name || ('活动 #' + id),
      isNew: !ov,
      beginTime: beginSec,
      endTime: endSec,
      beginText: formatBeijingTime(beginSec, false),
      endText: formatBeijingTime(endSec, false),
      beginShort: formatShortBeijing(beginSec),
      endShort: formatShortBeijing(endSec),
      durationDays,
      prevBeginText: ov ? formatShortBeijing(ov.beginTime) : '',
      prevEndText: ov ? formatShortBeijing(ov.endTime) : ''
    });
  }
  out.sort((a, b) => {
    if (a.beginTime !== b.beginTime) return a.beginTime - b.beginTime;
    const na = Number(a.id);
    const nb = Number(b.id);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return String(a.id).localeCompare(String(b.id));
  });
  return out;
}

function parseTemplateActivityIds(xmlText) {
  const map = Object.create(null);
  const re = /<activity\b([^>]*?)\/?>/g;
  let m;
  while ((m = re.exec(String(xmlText || ''))) !== null) {
    const attrs = parseXmlAttributes(m[1]);
    if (attrs.id) {
      map[attrs.id] = {
        id: attrs.id,
        config: String(attrs.config || '').replace(/\\/g, '/'),
        asset: String(attrs.asset || '').replace(/\\/g, '/')
      };
    }
  }
  return map;
}

function parsePosterConfig(xmlText) {
  const src = String(xmlText || '');
  let imagePath = '';
  let ctaLabel = '';
  const re = /<component\b([^>]+)\/?>/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const attrs = parseXmlAttributes(m[1]);
    if (attrs.type === 'Image' && attrs.url) imagePath = String(attrs.url).replace(/\\/g, '/');
    if (attrs.label && !ctaLabel) ctaLabel = String(attrs.label);
  }
  return { imagePath, ctaLabel };
}

function normalizeSkillRow(row, vmap, ver) {
  const typeCode = String(row.displayType || row.type || '0');
  const typeLabel = SKILL_TYPE_MAP[typeCode] || SKILL_TYPE_MAP[String(row.type || '0')] || '技能';
  const iconId = String(row.iconId || '').trim();
  const iconPath = iconId ? ('assets/skill/40/' + iconId + '.png') : '';
  const rawIconUrl = iconPath && vmap && vmap[iconPath] ? resolveCdnUrl(vmap, iconPath, ver) : '';
  return {
    id: String(row.id || ''),
    name: String(row.name || '').trim(),
    typeCode,
    typeLabel,
    mp: Number(row.mp) || 0,
    cd: Number(row.cd) || 0,
    enterCd: Number(row.enterCd) || 0,
    isImmediately: String(row.isImmediately || '') === '1',
    showIcon: String(row.showIcon || '') === '1',
    iconId,
    iconUrl: isSafeCdnImageUrl(rawIconUrl) ? rawIconUrl : '',
    desc: cleanGameRichText(row.desc || '')
  };
}

function diffNewNinjasAndSkills(opts) {
  const oldNinjaMap = indexRowsByKey(parseXmlRows(opts.oldNinjaXml), 'id');
  const newNinjaRows = parseXmlRows(opts.newNinjaXml);
  const cardRows = parseXmlRows(opts.newCardXml);
  const introMap = indexRowsByKey(parseXmlRows(opts.newIntroXml), 'id');
  const ninjaSkillMap = indexRowsByKey(parseXmlRows(opts.newNinjaSkillXml), 'id');
  const oldSkillMap = indexRowsByKey(parseXmlRows(opts.oldSkillXml), 'id');
  const newSkillRows = parseXmlRows(opts.newSkillXml);
  const newSkillMap = indexRowsByKey(newSkillRows, 'id');
  const vmap = opts.newVmap;
  const ver = opts.aheadVersion;

  const cardByNinjaId = Object.create(null);
  for (const c of cardRows) {
    if (c.ninja) cardByNinjaId[String(c.ninja)] = c;
  }

  const newNinjas = [];
  const newNinjaSkillIds = Object.create(null);
  const newNinjaSkillNames = Object.create(null);

  for (const n of newNinjaRows) {
    const id = String(n.id || '').trim();
    if (!id || oldNinjaMap[id]) continue;
    const card = cardByNinjaId[id] || null;
    const intro = introMap[id] || null;
    if (String(n.type || '') !== '0' && !card && !intro) continue;

    const ns = ninjaSkillMap[id] || null;
    const directIds = [];
    if (ns) {
      for (const field of ['specials', 'normals', 'skills']) {
        for (const part of String(ns[field] || '').split(/[;,]/)) {
          const sid = part.trim();
          if (sid && sid !== '0' && !directIds.includes(sid)) directIds.push(sid);
        }
      }
    }

    const seriesPrefix = id.length >= 6 ? '210' + id.slice(3, 6) : '';
    const candidateSkills = [];
    const seenSkillIds = Object.create(null);
    const seenNameDesc = Object.create(null);

    const pushSkill = row => {
      if (!row || !row.id || seenSkillIds[row.id]) return;
      const norm = normalizeSkillRow(row, vmap, ver);
      if (!norm.name || !norm.desc || norm.desc.startsWith('技能范围用')) return;
      const dedupKey = norm.name + '|' + norm.desc;
      if (seenNameDesc[dedupKey]) return;
      seenSkillIds[row.id] = true;
      seenNameDesc[dedupKey] = true;
      newNinjaSkillIds[row.id] = true;
      newNinjaSkillNames[norm.name] = true;
      candidateSkills.push(norm);
    };

    for (const sid of directIds) pushSkill(newSkillMap[sid]);
    if (seriesPrefix) {
      for (const sr of newSkillRows) {
        const sid = String(sr.id || '');
        if (!oldSkillMap[sid] && sid.startsWith(seriesPrefix)) {
          const nm = String(sr.name || '').trim();
          if (String(sr.showIcon || '') === '1' || !candidateSkills.some(x => x.name === nm)) {
            pushSkill(sr);
          }
        }
      }
    }

    const typeOrder = { '奥义': 0, '普攻': 1, '追打': 2, '被动': 3, '技能': 4 };
    candidateSkills.sort((a, b) => {
      const oa = typeOrder[a.typeLabel] ?? 9;
      const ob = typeOrder[b.typeLabel] ?? 9;
      return oa !== ob ? oa - ob : Number(a.id) - Number(b.id);
    });

    const safeImg = rel => {
      if (!vmap || !vmap[rel]) return '';
      const u = resolveCdnUrl(vmap, rel, ver);
      return isSafeCdnImageUrl(u) ? u : '';
    };

    newNinjas.push({
      id,
      name: String(n.name || '').trim() || ('忍者 #' + id),
      title: String(n.title || '').trim(),
      starLevel: Number(n.starLevel) || 0,
      element: ELEMENT_MAP[String(n.property || '')] || '',
      fragNum: card ? (Number(card.cardFragNum) || 0) : 0,
      cardItemId: card ? String(card.id || '') : '',
      introDesc: intro && intro.desc ? intro.desc.replace(/[{}]/g, '') : '',
      words: intro ? String(intro.words || '').trim() : '',
      bigImgUrl: safeImg('assets/user/ninja/ninjaBigImg/' + id + '.png'),
      previewImgUrl: safeImg('assets/bag/ninja/preview/' + id + '.png'),
      headImgUrl: safeImg('assets/battle/role/head_110_100/' + id + '.png'),
      skills: candidateSkills
    });
  }

  // 仅筛选影响实战的技能字段改动（过滤内部展示编号噪音）
  const modifiedSkills = [];
  const seenModKey = Object.create(null);
  for (const nr of newSkillRows) {
    const sid = String(nr.id || '').trim();
    if (!sid || !oldSkillMap[sid] || newNinjaSkillIds[sid]) continue;
    const nNorm = normalizeSkillRow(nr, vmap, ver);
    const oNorm = normalizeSkillRow(oldSkillMap[sid], vmap, ver);
    const changes = [];
    if (oNorm.name !== nNorm.name) changes.push({ field: 'name', label: '技能名称', before: oNorm.name, after: nNorm.name });
    if (oNorm.desc !== nNorm.desc) changes.push({ field: 'desc', label: '技能描述', before: oNorm.desc, after: nNorm.desc });
    if (oNorm.mp !== nNorm.mp) changes.push({ field: 'mp', label: '查克拉消耗', before: String(oNorm.mp), after: String(nNorm.mp) });
    if (oNorm.cd !== nNorm.cd) changes.push({ field: 'cd', label: '冷却回合', before: String(oNorm.cd), after: String(nNorm.cd) });
    if (oNorm.enterCd !== nNorm.enterCd) changes.push({ field: 'enterCd', label: '进场冷却', before: String(oNorm.enterCd), after: String(nNorm.enterCd) });
    if (oNorm.isImmediately !== nNorm.isImmediately) {
      changes.push({ field: 'isImmediately', label: '瞬发', before: oNorm.isImmediately ? '是' : '否', after: nNorm.isImmediately ? '是' : '否' });
    }
    if (changes.length === 0) continue;
    const dedup = nNorm.name + '|' + JSON.stringify(changes);
    if (seenModKey[dedup]) continue;
    seenModKey[dedup] = true;
    modifiedSkills.push({
      id: sid,
      name: nNorm.name || ('技能 #' + sid),
      typeLabel: nNorm.typeLabel,
      changes
    });
  }

  // 按词条名（keys）对比，过滤官方插行导致的 ID 顺移噪音
  const keywordChanges = [];
  if (opts.oldKeyDescXml && opts.newKeyDescXml) {
    const oldKwRows = parseXmlRows(opts.oldKeyDescXml);
    const newKwRows = parseXmlRows(opts.newKeyDescXml);
    const oldByKey = Object.create(null);
    for (const r of oldKwRows) {
      const k = String(r.keys || '').trim();
      if (!k) continue;
      if (!oldByKey[k]) oldByKey[k] = [];
      oldByKey[k].push(cleanGameRichText(r.desc || ''));
    }
    const seenKw = Object.create(null);
    for (const row of newKwRows) {
      const key = String(row.keys || '').trim();
      const desc = cleanGameRichText(row.desc || '');
      if (!key || !desc || newNinjaSkillNames[key]) continue;
      const sig = key + '|' + desc;
      if (seenKw[sig]) continue;
      seenKw[sig] = true;
      const prevDescs = oldByKey[key] || null;
      if (!prevDescs) {
        keywordChanges.push({ key, isNew: true, before: '', after: desc });
      } else if (!prevDescs.includes(desc)) {
        keywordChanges.push({ key, isNew: false, before: prevDescs[0] || '', after: desc });
      }
    }
  }

  return {
    newNinjas,
    skillChanges: {
      modifiedSkills: modifiedSkills.slice(0, 60),
      keywordChanges: keywordChanges.slice(0, 40)
    }
  };
}

function diffItems(opts) {
  const out = [];
  const vmap = opts.newVmap;
  const ver = opts.aheadVersion;

  const iconFor = id => {
    const rel = 'assets/bag/item/' + id + '.png';
    if (!vmap || !vmap[rel]) return '';
    const u = resolveCdnUrl(vmap, rel, ver);
    return isSafeCdnImageUrl(u) ? u : '';
  };

  if (opts.oldCommonXml && opts.newCommonXml) {
    const oldMap = indexRowsByKey(parseXmlRows(opts.oldCommonXml), 'id');
    for (const nr of parseXmlRows(opts.newCommonXml)) {
      const id = String(nr.id || '').trim();
      if (!id) continue;
      const or = oldMap[id] || null;
      const oldDesc = or ? cleanGameRichText(or.desc || or.description || '') : '';
      const newDesc = cleanGameRichText(nr.desc || nr.description || '');
      if (or && String(or.expireTime || '') === String(nr.expireTime || '') &&
          String(or.name || '') === String(nr.name || '') &&
          oldDesc === newDesc) continue;
      out.push({
        id,
        kind: 'common',
        isNew: !or,
        name: String(nr.name || '').trim() || ('道具 #' + id),
        desc: newDesc,
        iconUrl: iconFor(id),
        expireText: Number(nr.expireTime) > 0 ? formatBeijingTime(nr.expireTime, false) : '',
        prevExpireText: or && Number(or.expireTime) > 0 ? formatBeijingTime(or.expireTime, false) : ''
      });
    }
  }

  if (opts.oldCardXml && opts.newCardXml) {
    const oldMap = indexRowsByKey(parseXmlRows(opts.oldCardXml), 'id');
    for (const nr of parseXmlRows(opts.newCardXml)) {
      const id = String(nr.id || '').trim();
      if (!id || oldMap[id]) continue;
      out.push({
        id,
        kind: 'card',
        isNew: true,
        name: (String(nr.name || '').trim() || ('卡牌 #' + id)) + (Number(nr.cardFragNum) > 0 ? '（忍者碎片）' : ''),
        desc: cleanGameRichText(nr.desc || ''),
        iconUrl: iconFor(id),
        expireText: '',
        prevExpireText: ''
      });
    }
  }

  return out.slice(0, 60);
}

function sanitizeReportUrls(report) {
  if (!report || typeof report !== 'object') return null;
  if (typeof report.aheadVersion !== 'string' || !parseGameVersion(report.aheadVersion)) return null;
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const media = isObj(report.media) ? report.media : { posters: [], loadingImages: [] };
  const posters = Array.isArray(media.posters)
    ? media.posters.filter(isObj).map(p => ({ ...p, imageUrl: isSafeCdnImageUrl(p.imageUrl) ? p.imageUrl : '' }))
    : [];
  const loadingImages = Array.isArray(media.loadingImages)
    ? media.loadingImages.filter(isObj).map(l => ({ ...l, imageUrl: isSafeCdnImageUrl(l.imageUrl) ? l.imageUrl : '' }))
    : [];
  const newNinjas = Array.isArray(report.newNinjas)
    ? report.newNinjas.filter(isObj).map(n => ({
      ...n,
      name: typeof n.name === 'string' ? n.name : ('忍者 #' + String(n.id || '')),
      bigImgUrl: isSafeCdnImageUrl(n.bigImgUrl) ? n.bigImgUrl : '',
      previewImgUrl: isSafeCdnImageUrl(n.previewImgUrl) ? n.previewImgUrl : '',
      headImgUrl: isSafeCdnImageUrl(n.headImgUrl) ? n.headImgUrl : '',
      skills: Array.isArray(n.skills)
        ? n.skills.filter(isObj).map(s => ({ ...s, iconUrl: isSafeCdnImageUrl(s.iconUrl) ? s.iconUrl : '' }))
        : []
    }))
    : [];
  const items = Array.isArray(report.items)
    ? report.items.filter(isObj).map(it => ({ ...it, iconUrl: isSafeCdnImageUrl(it.iconUrl) ? it.iconUrl : '' }))
    : [];
  const modifiedSkills = Array.isArray(report.skillChanges?.modifiedSkills)
    ? report.skillChanges.modifiedSkills.filter(isObj).map(s => ({
      ...s,
      changes: Array.isArray(s.changes) ? s.changes.filter(isObj) : []
    }))
    : [];
  const keywordChanges = Array.isArray(report.skillChanges?.keywordChanges)
    ? report.skillChanges.keywordChanges.filter(isObj)
    : [];
  return {
    ...report,
    activities: Array.isArray(report.activities) ? report.activities.filter(isObj) : [],
    media: { posters, loadingImages },
    newNinjas,
    skillChanges: { modifiedSkills, keywordChanges },
    items
  };
}

class CdnPreviewService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.stateFile = options.stateFile || '';
    this.request = options.request || httpRequest;
    this.now = options.now || (() => Date.now());
    this.log = typeof options.log === 'function' ? options.log : (() => {});
    this.state = {
      enabled: options.enabled !== false,
      liveVersion: '',
      checkedAt: 0,
      lastError: '',
      readVersion: '',
      notifiedVersion: '',
      lastWednesdayLoginNotifiedDate: '',
      report: null
    };
    this.checking = false;
    this._epoch = 0;
    this._activeReqs = new Set();
    this._startupTimer = null;
    this._pollTimer = null;
    this._loadState();
    if (typeof options.enabled === 'boolean') this.state.enabled = options.enabled;
  }

  _sendRequest(urlStr, options = {}) {
    if (typeof options.isCancelled === 'function' && options.isCancelled()) {
      return Promise.reject(Object.assign(new Error('检测已取消'), { cancelled: true }));
    }
    const reqOpts = {
      ...options,
      onRequest: req => this._activeReqs.add(req),
      onDone: req => this._activeReqs.delete(req)
    };
    return this.request(urlStr, reqOpts);
  }

  _loadState() {
    if (!this.stateFile) return;
    try {
      if (!fs.existsSync(this.stateFile)) return;
      const parsed = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      if (typeof parsed.liveVersion === 'string') this.state.liveVersion = parsed.liveVersion;
      if (typeof parsed.checkedAt === 'number' && Number.isFinite(parsed.checkedAt)) this.state.checkedAt = parsed.checkedAt;
      if (typeof parsed.readVersion === 'string') this.state.readVersion = parsed.readVersion;
      if (typeof parsed.notifiedVersion === 'string') this.state.notifiedVersion = parsed.notifiedVersion;
      if (typeof parsed.lastWednesdayLoginNotifiedDate === 'string') {
        this.state.lastWednesdayLoginNotifiedDate = parsed.lastWednesdayLoginNotifiedDate;
      }
      this.state.report = sanitizeReportUrls(parsed.report);
    } catch (_) {
      // Ignore corrupted local cache; next check regenerates cleanly.
    }
  }

  _saveState() {
    if (!this.stateFile) return;
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
      atomicWrite(this.stateFile, JSON.stringify({
        liveVersion: this.state.liveVersion,
        checkedAt: this.state.checkedAt,
        readVersion: this.state.readVersion,
        notifiedVersion: this.state.notifiedVersion,
        lastWednesdayLoginNotifiedDate: this.state.lastWednesdayLoginNotifiedDate,
        report: this.state.report
      }, null, 2) + '\n');
    } catch (_) {
      // Best-effort cache write.
    }
  }

  _reportKey(report) {
    if (!report || !report.aheadVersion) return '';
    return report.aheadVersion + '@' + String(report.uploadedAtRaw || '');
  }

  isAheadActive() {
    const rep = this.state.report;
    if (!rep || !rep.aheadVersion) return false;
    if (this.state.liveVersion && parseGameVersion(this.state.liveVersion)) {
      if (compareGameVersion(rep.aheadVersion, this.state.liveVersion) <= 0) return false;
    }
    const nowMs = this.now();
    if (!isWednesdayBeijing(nowMs)) {
      const uploadedMs = rep.uploadedAtRaw ? Date.parse(String(rep.uploadedAtRaw)) : NaN;
      const refMs = Math.max(
        Number.isFinite(uploadedMs) ? uploadedMs : 0,
        Number(rep.detectedAt) || 0
      );
      if (refMs > 0 && nowMs - refMs >= PREVIEW_MAX_AGE_MS) return false;
    }
    return true;
  }

  // 被动接入游戏标签实际加载到的正式服资源版本（零额外网络请求），周四开服后即时清理旧前瞻红点。
  observeLiveVersion(verStr) {
    if (!parseGameVersion(verStr)) return false;
    if (this.state.liveVersion && parseGameVersion(this.state.liveVersion) &&
        compareGameVersion(verStr, this.state.liveVersion) <= 0) {
      return false;
    }
    this.state.liveVersion = verStr;
    this._saveState();
    this.emit('state-changed', this.snapshot());
    return true;
  }

  hasUnread() {
    if (!this.isAheadActive()) return false;
    const key = this._reportKey(this.state.report);
    return !!key && this.state.readVersion !== key;
  }

  buildSummaryText(report) {
    const rep = report || this.state.report;
    if (!rep) return '暂未发现领先正式服的前瞻版本';
    const parts = [];
    const actCount = Array.isArray(rep.activities) ? rep.activities.length : 0;
    const ninjaCount = Array.isArray(rep.newNinjas) ? rep.newNinjas.length : 0;
    const mediaCount = (rep.media?.posters?.length || 0) + (rep.media?.loadingImages?.length || 0);
    const skillCount = (rep.skillChanges?.modifiedSkills?.length || 0) + (rep.skillChanges?.keywordChanges?.length || 0);
    const itemCount = Array.isArray(rep.items) ? rep.items.length : 0;

    if (actCount > 0) parts.push(actCount + ' 项活动档期');
    if (ninjaCount > 0) {
      const names = rep.newNinjas.slice(0, 2).map(n => n.name).join('、');
      parts.push(ninjaCount + ' 位新忍者（' + names + '）');
    }
    if (mediaCount > 0) parts.push(mediaCount + ' 张新海报/加载图');
    if (skillCount > 0) parts.push(skillCount + ' 项技能/词条调整');
    if (itemCount > 0) parts.push(itemCount + ' 项道具变动');
    return parts.length > 0 ? '捕获 ' + parts.join(' · ') : '捕获到新版本资源清单，点击查看详情';
  }

  snapshot() {
    const nowMs = this.now();
    const rep = this.state.report;
    return {
      enabled: this.state.enabled,
      checking: this.checking,
      isWednesday: isWednesdayBeijing(nowMs),
      liveVersion: this.state.liveVersion,
      checkedAt: this.state.checkedAt,
      checkedAtText: this.state.checkedAt ? formatBeijingTime(this.state.checkedAt, true) : '',
      lastError: this.state.lastError,
      hasAhead: this.isAheadActive(),
      unread: this.hasUnread(),
      summaryText: this.buildSummaryText(rep),
      report: rep
    };
  }

  setEnabled(enabled) {
    const next = !!enabled;
    if (this.state.enabled === next) return this.snapshot();
    this.state.enabled = next;
    if (next) this.start();
    else this.stop();
    const snap = this.snapshot();
    this.emit('state-changed', snap);
    return snap;
  }

  markRead() {
    const rep = this.state.report;
    if (rep && rep.aheadVersion) {
      const key = this._reportKey(rep);
      if (this.state.readVersion !== key) {
        this.state.readVersion = key;
        this._saveState();
        this.emit('state-changed', this.snapshot());
      }
    }
    return this.snapshot();
  }

  start() {
    this.stop();
    if (!this.state.enabled) return;
    const epoch = this._epoch;
    if (isWednesdayBeijing(this.now())) {
      this._startupTimer = setTimeout(() => {
        this._startupTimer = null;
        if (epoch !== this._epoch || !this.state.enabled || !isWednesdayBeijing(this.now())) return;
        this.checkNow({ manual: false, reason: 'wednesday-login' }).catch(() => {});
      }, WED_LOGIN_DELAY_MS);
      this._startupTimer.unref();
    }
    // 固定 8 分钟心跳；周四至周二直接空过，零网络请求。
    this._pollTimer = setInterval(() => {
      if (epoch !== this._epoch || !this.state.enabled) return;
      if (!isWednesdayProbeWindow(this.now())) return;
      this.checkNow({ manual: false, reason: 'realtime' }).catch(() => {});
    }, WED_PROBE_INTERVAL_MS);
    this._pollTimer.unref();
  }

  stop() {
    this._epoch++;
    if (this._startupTimer) {
      clearTimeout(this._startupTimer);
      this._startupTimer = null;
    }
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    for (const req of this._activeReqs) {
      try { req.destroy(); } catch (_) { /* ignore */ }
    }
    this._activeReqs.clear();
  }

  async _headBuild(verStr, isCancelled) {
    const url = CDN_ORIGIN + '/' + verStr + '/resource.cfg';
    const res = await this._sendRequest(url, { method: 'HEAD', timeoutMs: 7000, isCancelled });
    if (res && res.statusCode === 200) {
      return {
        version: verStr,
        lastModified: String(res.headers['last-modified'] || ''),
        contentLength: Number(res.headers['content-length']) || 0
      };
    }
    return null;
  }

  async _probeAheadBuild(liveVer, isCancelled) {
    const parsed = parseGameVersion(liveVer);
    if (!parsed) return null;

    // 1. 优先探测下一周小版本（如 11.42 -> 11.43Build300+），命中后动态前探直到连续缺失 3 个编号
    let found = null;
    let consecutiveMiss = 0;
    const nextMinor = parsed.minor + 1;
    let limit = 330;
    for (let b = 300; b <= limit && b <= 399; b++) {
      if (typeof isCancelled === 'function' && isCancelled()) return null;
      let hit = null;
      try {
        hit = await this._headBuild(formatGameVersion(parsed.prefix, parsed.major, nextMinor, b), isCancelled);
      } catch (err) {
        if (err && err.cancelled) throw err;
        if (found) return found;
        throw err;
      }
      if (hit) {
        found = hit;
        consecutiveMiss = 0;
        if (b + 3 > limit) limit = Math.min(399, b + 3);
      } else {
        consecutiveMiss++;
        if (consecutiveMiss >= 3) break;
      }
    }
    if (found) return found;

    // 2. 次选：探测同小版本后续修订（如 11.42Build303+）
    consecutiveMiss = 0;
    let sameLimit = parsed.build + 8;
    const maxSame = parsed.build + 30;
    for (let b = parsed.build + 1; b <= sameLimit && b <= maxSame; b++) {
      if (typeof isCancelled === 'function' && isCancelled()) return null;
      let hit = null;
      try {
        hit = await this._headBuild(formatGameVersion(parsed.prefix, parsed.major, parsed.minor, b), isCancelled);
      } catch (err) {
        if (err && err.cancelled) throw err;
        if (found) return found;
        throw err;
      }
      if (hit) {
        found = hit;
        consecutiveMiss = 0;
        if (b + 3 > sameLimit) sameLimit = Math.min(maxSame, b + 3);
      } else {
        consecutiveMiss++;
        if (consecutiveMiss >= 3) break;
      }
    }
    return found;
  }

  async _fetchResourceVmap(verStr, isCancelled) {
    const url = CDN_ORIGIN + '/' + verStr + '/resource.cfg';
    const res = await this._sendRequest(url, { method: 'GET', timeoutMs: 20000, isCancelled });
    if (!res || res.statusCode !== 200 || !res.body || res.body.length < 32) {
      throw new Error('下载 ' + verStr + '/resource.cfg 失败（HTTP ' + (res ? res.statusCode : 0) + '）');
    }
    return parseResourceCfg(res.body);
  }

  async _fetchXml(vmap, relPath, fallbackVer, opts = {}) {
    const required = !!opts.required;
    const requireInManifest = !!opts.requireInManifest;
    const minRows = Number(opts.minRows) || 0;
    const isCancelled = opts.isCancelled;
    if (typeof isCancelled === 'function' && isCancelled()) {
      throw Object.assign(new Error('检测已取消'), { cancelled: true });
    }
    const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!vmap || !vmap[norm]) {
      if (required && requireInManifest) throw new Error('资源清单缺少必需配置：' + norm);
      return '';
    }
    const url = resolveCdnUrl(vmap, norm, fallbackVer);
    if (!url) {
      if (required) throw new Error('无法解析资源地址：' + norm);
      return '';
    }
    try {
      const res = await this._sendRequest(url, { method: 'GET', timeoutMs: 15000, isCancelled });
      if (!res || res.statusCode !== 200 || !res.body || !res.body.length) {
        if (required) throw new Error('拉取对比配置失败：' + norm + '（HTTP ' + (res ? res.statusCode : 0) + '）');
        return '';
      }
      const text = await decodeMaybeZlibText(res.body);
      if (required && minRows > 0 && parseXmlRows(text).length < minRows) {
        throw new Error('对比配置内容异常或为空表：' + norm);
      }
      if (required && opts.requireActivities && Object.keys(parseTemplateActivityIds(text)).length === 0) {
        throw new Error('活动模板配置内容异常：' + norm);
      }
      return text;
    } catch (err) {
      if (err && err.cancelled) throw err;
      if (typeof isCancelled === 'function' && isCancelled()) {
        throw Object.assign(new Error('检测已取消'), { cancelled: true });
      }
      if (required) throw err;
      return '';
    }
  }

  async _buildFullReport(liveVer, aheadHit, isCancelled) {
    const [oldVmap, newVmap] = await Promise.all([
      this._fetchResourceVmap(liveVer, isCancelled),
      this._fetchResourceVmap(aheadHit.version, isCancelled)
    ]);

    const changed = relPath => getEntryTag(oldVmap, relPath) !== getEntryTag(newVmap, relPath);

    // 1. 活动档期（单边缺失或解析为空表直接中止，禁止把全服活动误报为新增）
    let activities = [];
    const actPath = 'config/operatingActivity/ActivityTimeCFG.xml';
    if (changed(actPath)) {
      const [oldActXml, newActXml] = await Promise.all([
        this._fetchXml(oldVmap, actPath, liveVer, { required: true, requireInManifest: true, minRows: 1, isCancelled }),
        this._fetchXml(newVmap, actPath, aheadHit.version, { required: true, requireInManifest: true, minRows: 1, isCancelled })
      ]);
      if (newActXml) activities = diffActivitySchedules(oldActXml, newActXml);
    }

    // 2. 新海报 & 更新海报 & 加载图
    const posters = [];
    const seenPosterUrls = Object.create(null);
    const tplResPath = 'config/operatingActivity/templateActivityResConfig.xml';
    const tplChanged = changed(tplResPath);
    const hasChangedTplRefCandidate = !tplChanged && !!newVmap[tplResPath] &&
      Object.keys(newVmap).some(k => k !== actPath && k !== tplResPath && changed(k) &&
        /^(?:config|assets)\//i.test(k));
    if (tplChanged || hasChangedTplRefCandidate) {
      let oldTpl;
      let newTpl;
      if (tplChanged) {
        const [oldTplXml, newTplXml] = await Promise.all([
          this._fetchXml(oldVmap, tplResPath, liveVer, { required: true, requireInManifest: true, requireActivities: true, isCancelled }),
          this._fetchXml(newVmap, tplResPath, aheadHit.version, { required: true, requireInManifest: true, requireActivities: true, isCancelled })
        ]);
        oldTpl = parseTemplateActivityIds(oldTplXml);
        newTpl = parseTemplateActivityIds(newTplXml);
      } else {
        const tplXml = await this._fetchXml(newVmap, tplResPath, aheadHit.version, { required: true, requireInManifest: true, requireActivities: true, isCancelled });
        oldTpl = parseTemplateActivityIds(tplXml);
        newTpl = oldTpl;
      }
      const changedIds = Object.keys(newTpl).filter(id => {
        const prev = oldTpl[id];
        const next = newTpl[id];
        if (!prev) return true;
        if (prev.config !== next.config || prev.asset !== next.asset) return true;
        if (next.config && changed(next.config)) return true;
        if (next.asset && changed(next.asset)) return true;
        return false;
      });
      for (let i = 0; i < changedIds.length && i < 12; i++) {
        if (typeof isCancelled === 'function' && isCancelled()) {
          throw Object.assign(new Error('检测已取消'), { cancelled: true });
        }
        const entry = newTpl[changedIds[i]];
        if (!entry.config) continue;
        const cfgXml = await this._fetchXml(newVmap, entry.config, aheadHit.version, { required: true, requireInManifest: false, isCancelled });
        const parsed = parsePosterConfig(cfgXml);
        if (parsed.imagePath) {
          const imgUrl = resolveCdnUrl(newVmap, parsed.imagePath, aheadHit.version);
          if (isSafeCdnImageUrl(imgUrl) && !seenPosterUrls[imgUrl]) {
            seenPosterUrls[imgUrl] = true;
            posters.push({
              activityId: entry.id,
              title: '活动海报 #' + entry.id,
              ctaLabel: parsed.ctaLabel || '',
              imageUrl: imgUrl
            });
          }
        }
      }
    }

    const loadingImages = [];
    for (const k of Object.keys(newVmap)) {
      if (!changed(k)) continue;
      if (/^assets\/operatingActivity\/poster\/.+\.(?:jpg|jpeg|png)$/i.test(k)) {
        const imgUrl = resolveCdnUrl(newVmap, k, aheadHit.version);
        if (isSafeCdnImageUrl(imgUrl) && !seenPosterUrls[imgUrl]) {
          seenPosterUrls[imgUrl] = true;
          const base = path.basename(k, path.extname(k));
          posters.push({ activityId: base, title: '活动海报 #' + base, ctaLabel: '', imageUrl: imgUrl });
        }
      } else if (/^assets\/loading\/.+\.(?:jpg|jpeg|png)$/i.test(k)) {
        const imgUrl = resolveCdnUrl(newVmap, k, aheadHit.version);
        if (isSafeCdnImageUrl(imgUrl)) {
          loadingImages.push({ name: path.basename(k), imageUrl: imgUrl });
        }
      }
    }

    // 3 & 4. 新忍者、老忍者技能与词条调整
    const ninjaPath = 'config/user/NinjaInfoCFG.xml';
    const cardPath = 'config/bag/conf/CardItemCFG.xml';
    const introPath = 'config/user/NinjaIntroduceCFG.xml';
    const nSkillPath = 'config/skill/NinjaSkillCFG.xml';
    const skillPath = 'config/skill/SkillCFG.xml';
    const keyDescPath = 'config/skill/SkillKeyDescCFG.xml';
    const commonItemPath = 'config/bag/conf/CommonItemCFG.xml';

    const ninjaChanged = changed(ninjaPath);
    const skillChanged = changed(skillPath);
    const keyDescChanged = changed(keyDescPath);
    const commonChanged = changed(commonItemPath);
    const cardChanged = changed(cardPath);
    const needNinjaOrSkill = ninjaChanged || skillChanged || keyDescChanged;
    const needItems = commonChanged || cardChanged;

    const [
      oldNinjaXml, newNinjaXml,
      oldCardXml, newCardXml,
      newIntroXml, newNinjaSkillXml,
      oldSkillXml, newSkillXml,
      oldKeyDescXml, newKeyDescXml,
      oldCommonXml, newCommonXml
    ] = await Promise.all([
      ninjaChanged ? this._fetchXml(oldVmap, ninjaPath, liveVer, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : '',
      ninjaChanged ? this._fetchXml(newVmap, ninjaPath, aheadHit.version, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : '',
      cardChanged ? this._fetchXml(oldVmap, cardPath, liveVer, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : '',
      (cardChanged || ninjaChanged) ? this._fetchXml(newVmap, cardPath, aheadHit.version, { required: true, requireInManifest: cardChanged, minRows: cardChanged ? 1 : 0, isCancelled }) : '',
      ninjaChanged ? this._fetchXml(newVmap, introPath, aheadHit.version, { required: true, requireInManifest: false, isCancelled }) : '',
      ninjaChanged ? this._fetchXml(newVmap, nSkillPath, aheadHit.version, { required: true, requireInManifest: false, isCancelled }) : '',
      skillChanged ? this._fetchXml(oldVmap, skillPath, liveVer, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : '',
      (skillChanged || ninjaChanged) ? this._fetchXml(newVmap, skillPath, aheadHit.version, { required: true, requireInManifest: skillChanged, minRows: 1, isCancelled }) : '',
      keyDescChanged ? this._fetchXml(oldVmap, keyDescPath, liveVer, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : '',
      keyDescChanged ? this._fetchXml(newVmap, keyDescPath, aheadHit.version, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : '',
      commonChanged ? this._fetchXml(oldVmap, commonItemPath, liveVer, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : '',
      commonChanged ? this._fetchXml(newVmap, commonItemPath, aheadHit.version, { required: true, requireInManifest: true, minRows: 1, isCancelled }) : ''
    ]);

    let newNinjas = [];
    let skillChanges = { modifiedSkills: [], keywordChanges: [] };
    if (needNinjaOrSkill) {
      const parsedNS = diffNewNinjasAndSkills({
        oldNinjaXml,
        newNinjaXml,
        newCardXml,
        newIntroXml,
        newNinjaSkillXml,
        oldSkillXml,
        newSkillXml,
        oldKeyDescXml,
        newKeyDescXml,
        newVmap,
        aheadVersion: aheadHit.version
      });
      newNinjas = parsedNS.newNinjas;
      skillChanges = parsedNS.skillChanges;
    }

    // 5. 新道具 / 限时道具变动
    const items = needItems ? diffItems({
      oldCommonXml,
      newCommonXml,
      oldCardXml,
      newCardXml,
      newVmap,
      aheadVersion: aheadHit.version
    }) : [];

    return {
      liveVersion: liveVer,
      aheadVersion: aheadHit.version,
      uploadedAtRaw: aheadHit.lastModified,
      uploadedAtText: formatLastModifiedBeijing(aheadHit.lastModified),
      detectedAt: this.now(),
      detectedAtText: formatBeijingTime(this.now(), true),
      activities,
      media: { posters, loadingImages },
      newNinjas,
      skillChanges,
      items
    };
  }

  async checkNow(options = {}) {
    const manual = !!options.manual;
    const reason = options.reason || (manual ? 'manual' : 'realtime');
    if (!manual && !this.state.enabled) {
      return { ok: false, disabled: true, snapshot: this.snapshot() };
    }
    if (this.checking) {
      return { ok: false, busy: true, snapshot: this.snapshot() };
    }
    const epoch = this._epoch;
    const isCancelled = () => epoch !== this._epoch;
    this.checking = true;
    this.state.lastError = '';
    this.emit('state-changed', this.snapshot());

    const finishCancelled = () => {
      this.checking = false;
      const snap = this.snapshot();
      this.emit('state-changed', snap);
      return { ok: false, cancelled: true, snapshot: snap };
    };

    try {
      const verRes = await this._sendRequest(GAME_VERSION_URL + '?t=' + this.now(), { method: 'GET', timeoutMs: 8000, isCancelled });
      if (isCancelled()) return finishCancelled();
      if (!verRes || verRes.statusCode !== 200) {
        throw new Error('无法读取游戏版本入口（HTTP ' + (verRes ? verRes.statusCode : 0) + '）');
      }
      const verInfo = parseVersionJs(verRes.body.toString('utf8'));
      const fetchedLiveVer = verInfo.version || verInfo.config || verInfo.cur_version || '';
      if (!parseGameVersion(fetchedLiveVer)) throw new Error('游戏版本入口格式无法识别');

      // 保留在途期间已通过游戏被动观测到的更高正式服版本，防止迟到的旧 version.js 把基线回退。
      const liveVer = (this.state.liveVersion && parseGameVersion(this.state.liveVersion) &&
        compareGameVersion(this.state.liveVersion, fetchedLiveVer) > 0)
        ? this.state.liveVersion
        : fetchedLiveVer;
      this.state.liveVersion = liveVer;
      this.state.checkedAt = this.now();

      const aheadHit = await this._probeAheadBuild(liveVer, isCancelled);
      if (isCancelled()) return finishCancelled();
      if (!aheadHit || (this.state.liveVersion && parseGameVersion(this.state.liveVersion) &&
          compareGameVersion(aheadHit.version, this.state.liveVersion) <= 0)) {
        this._saveState();
        this.checking = false;
        const snap = this.snapshot();
        this.emit('state-changed', snap);
        return { ok: true, found: false, snapshot: snap };
      }

      // 部分请求失败时可能只查到较早的版本，保留已确认的报告及其已读状态。
      const cachedVersion = this.state.report && this.state.report.aheadVersion;
      if (cachedVersion && parseGameVersion(cachedVersion) && compareGameVersion(aheadHit.version, cachedVersion) < 0) {
        throw new Error('本次只查到较早的前瞻版本，已保留上次报告，请稍后重试');
      }
      const incomingKey = aheadHit.version + '@' + String(aheadHit.lastModified || '');
      const existingKey = this._reportKey(this.state.report);
      let report = this.state.report;
      let freshlyParsed = false;

      if (!report || existingKey !== incomingKey || report.liveVersion !== liveVer) {
        report = await this._buildFullReport(liveVer, aheadHit, isCancelled);
        if (isCancelled()) return finishCancelled();
        if (this.state.liveVersion && parseGameVersion(this.state.liveVersion) &&
            compareGameVersion(aheadHit.version, this.state.liveVersion) <= 0) {
          this._saveState();
          this.checking = false;
          const snap = this.snapshot();
          this.emit('state-changed', snap);
          return { ok: true, found: false, snapshot: snap };
        }
        this.state.report = report;
        freshlyParsed = true;
      }

      this._saveState();
      this.checking = false;
      const snap = this.snapshot();
      this.emit('state-changed', snap);

      // 自动提醒策略：
      // 1) 周三在线巡检首次捕获新版本/修订时实时推送一次；
      // 2) 周三登录后若存在尚未阅读的新版本（且当天未已提醒同一版本），补发一次提醒。
      if (!manual && this.state.enabled && this.hasUnread()) {
        const todayStr = getBeijingParts(this.now()).dateStr;
        const shouldNotifyRealtime = reason === 'realtime' && this.state.notifiedVersion !== incomingKey;
        const shouldNotifyLogin = reason === 'wednesday-login' &&
          this.state.lastWednesdayLoginNotifiedDate !== todayStr &&
          this.state.notifiedVersion !== incomingKey;
        if (shouldNotifyRealtime || shouldNotifyLogin) {
          this.log('周三更新前瞻：捕获 ' + aheadHit.version + '（' + this.buildSummaryText(report) + '）');
          this.emit('notify', {
            reason: shouldNotifyRealtime && freshlyParsed ? 'realtime' : reason,
            aheadVersion: aheadHit.version,
            uploadedAtText: report.uploadedAtText,
            summaryText: this.buildSummaryText(report),
            snapshot: this.snapshot()
          });
          this.state.notifiedVersion = incomingKey;
          if (isWednesdayBeijing(this.now())) this.state.lastWednesdayLoginNotifiedDate = todayStr;
          this._saveState();
        }
      }

      return { ok: true, found: true, freshlyParsed, snapshot: snap };
    } catch (err) {
      if (isCancelled() || (err && err.cancelled)) return finishCancelled();
      this.state.checkedAt = this.now();
      this.state.lastError = err && err.message ? err.message : String(err);
      this._saveState();
      this.checking = false;
      const snap = this.snapshot();
      this.emit('state-changed', snap);
      return { ok: false, error: this.state.lastError, snapshot: snap };
    } finally {
      this.checking = false;
    }
  }
}

module.exports = {
  CdnPreviewService,
  parseResourceCfg,
  decodeMaybeZlibText,
  parseVersionJs,
  parseGameVersion,
  compareGameVersion,
  parseXmlRows,
  parseTemplateActivityIds,
  cleanGameRichText,
  diffActivitySchedules,
  diffNewNinjasAndSkills,
  diffItems,
  isWednesdayBeijing,
  isWednesdayProbeWindow,
  formatBeijingTime,
  getBeijingParts,
  validateAllowedUrl,
  isSafeCdnImageUrl
};
