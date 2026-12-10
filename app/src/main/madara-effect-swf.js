'use strict';
const { createHash } = require('crypto');
const { promisify } = require('util');
const zlib = require('zlib');
const { tag } = require('./visibility-swf');

const inflate = promisify(zlib.inflate);
const deflate = promisify(zlib.deflate);
const folder = '/assets/battle/effect/';
const closeupHash = '8f8ffdafbec93e3d74966d02be684278ff2f9b58a6a5bda9d757cc582bdb1488';
const fireCloseupHash = '949987468e9ef0a562e1953452e27b192fc406831b29085056c6f3951a23b1f3';
const assets = new Map([
  ['/NarutoBeta7.15Build301' + folder + 'Banzhongyanzhizhan_pugong2.swf', '83ec5bc29988cf56a9a1c2fef7db37a1f9614feb351810a7b97244912a128464'],
  ['/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Haohuomieshi.swf', '5c8cc1743316387a7c10609e704cd414326609c321de22c7a32d3b38d62179cb'],
  ['/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Haohuomieshi_bao.swf', '6751d5cc45244c10d271bff2da85911ac8edec2c3a1953dfdd28881c860ee4f5'],
  ['/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Haohuomieshi_texie.swf', fireCloseupHash],
  ['/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Weizhuangxuzuo.swf', 'ba5f904e1c5e073af2e880685037455c69e31f8176d9c4bd4a21400c57c593e6'],
  ['/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Weizhuangxuzuo_bao.swf', '72103379b34aded327ba3402281c45163cfbfe3d7783b0ee6ffca6667b881656'],
  ['/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Weizhuangxuzuo_texie.swf', closeupHash]
]);
const madaraEffectPatterns = [...assets.keys()].map(path => '*://res.huoying.qq.com' + path + '*');
const MADARA_EFFECT_MAX = 32 * 1024 * 1024;
const weizhuangxuzuoHashes = new Set([
  closeupHash,
  assets.get('/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Weizhuangxuzuo.swf'),
  assets.get('/NarutoBeta10.07Build301' + folder + 'YuzhibobanZhongyanzhizhan_Weizhuangxuzuo_bao.swf')
]);

// These are dictionary bitmap IDs and DefineShape fill references from the
// two hash-checked close-ups. The offsets are relative to the fill style count.
const closeupBitmaps = new Map([
  [closeupHash, [
    { shape: 619, offset: 11, duplicate: 618, original: 611 },
    { shape: 654, offset: 11, duplicate: 653, original: 628 },
    { shape: 670, offset: 11, duplicate: 669, original: 661 },
    { shape: 676, offset: 11, duplicate: 675, original: 661 },
    { shape: 692, offset: 11, duplicate: 691, original: 518 },
    { shape: 694, offset: 11, duplicate: 693, original: 687 }
  ]],
  [fireCloseupHash, [
    { shape: 246, offset: 105, duplicate: 243, original: 222 },
    { shape: 246, offset: 11, duplicate: 245, original: 224 }
  ]]
]);

function expectedHash(value) {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && url.hostname === 'res.huoying.qq.com' && !url.port && !url.username && !url.password) {
      return assets.get(url.pathname);
    }
  } catch (_) {}
  return undefined;
}

function filterOffset(bytes) {
  const flags = bytes[0], extended = bytes[1];
  let offset = 4;
  const skipString = () => {
    offset = bytes.indexOf(0, offset) + 1;
    if (!offset) throw new Error('Unterminated placement string');
  };
  if ((extended & 8) || ((extended & 16) && (flags & 2))) skipString();
  if (flags & 2) offset += 2;
  let bit = offset * 8;
  const read = count => {
    let value = 0;
    while (count--) {
      value = value * 2 + ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1);
      bit++;
    }
    return value;
  };
  const skipPair = () => {
    const size = read(5);
    bit += size * 2;
  };
  if (flags & 4) {
    if (read(1)) skipPair();
    if (read(1)) skipPair();
    skipPair();
    bit = Math.ceil(bit / 8) * 8;
  }
  if (flags & 8) {
    const add = read(1), multiply = read(1), size = read(4);
    bit += (add + multiply) * size * 4;
  }
  offset = Math.ceil(bit / 8) + (flags & 16 ? 2 : 0);
  if (flags & 32) skipString();
  return offset + (flags & 64 ? 2 : 0);
}

function* readTags(body, start) {
  while (start < body.length) {
    const header = body.readUInt16LE(start);
    const long = (header & 63) === 63;
    const offset = start + (long ? 6 : 2);
    const end = offset + (long ? body.readUInt32LE(start + 2) : header & 63);
    if (end > body.length) throw new Error('Truncated motion tag');
    yield { code: header >> 6, data: body.subarray(offset, end), raw: body.subarray(start, end) };
    start = end;
  }
}

function shareCloseupBitmaps(body, start, aliases) {
  const definitions = new Map(), shapes = new Map(), replacements = new Map();
  for (const { code, data } of readTags(body, start)) {
    if (code === 35 || code === 36) definitions.set(data.readUInt16LE(0), { code, data });
    if (code === 2 || code === 22) shapes.set(data.readUInt16LE(0), data);
  }
  for (const { shape, offset, duplicate, original } of aliases) {
    const bitmap = definitions.get(duplicate), source = definitions.get(original);
    const data = shapes.get(shape);
    if (!bitmap || !source || bitmap.code !== source.code ||
        !bitmap.data.subarray(2).equals(source.data.subarray(2)) || !data) return null;
    const styles = 2 + Math.ceil((5 + (data[2] >> 3) * 4) / 8);
    const fill = styles + offset;
    if (data[fill] < 0x40 || data[fill] > 0x43 || data.readUInt16LE(fill + 1) !== duplicate) return null;
    const rewritten = replacements.get(shape) || Buffer.from(data);
    rewritten.writeUInt16LE(original, fill + 1);
    replacements.set(shape, rewritten);
    replacements.set(duplicate, null);
  }
  return replacements;
}

function keepsAlpha(filter) {
  // A filter list's count and ID precede the matrix. Its fourth row maps alpha.
  return filter.readFloatLE(62) === 0 && filter.readFloatLE(66) === 0 &&
    filter.readFloatLE(70) === 0 && filter.readFloatLE(74) === 1 && filter.readFloatLE(78) === 0;
}

function rewriteTimeline(body, start, bitmaps, simplifyColor) {
  const parts = [body.subarray(0, start)];
  const filters = new Map();
  let changed = false;
  for (const { code, data, raw } of readTags(body, start)) {
    let replacement;
    if (bitmaps && (code === 2 || code === 22 || code === 35 || code === 36)) {
      replacement = bitmaps.get(data.readUInt16LE(0));
      if (replacement === null) {
        changed = true;
        continue;
      }
    }
    if (code === 39) replacement = rewriteTimeline(data, 4, null, simplifyColor);
    if (code === 4 || code === 5) filters.delete(data.readUInt16LE(2));
    if (code === 28) filters.delete(data.readUInt16LE(0));
    if (code === 26 && (data[0] & (simplifyColor ? 1 : 3)) !== 1) filters.delete(data.readUInt16LE(1));
    if (code === 70 || code === 94) {
      const depth = data.readUInt16LE(2);
      const move = Boolean(data[0] & 1);
      const sameInstance = move && !(data[0] & 2);
      const previous = filters.get(depth);
      if (!(simplifyColor ? move : sameInstance)) filters.delete(depth);
      if (data[1] & 1) {
        const position = filterOffset(data);
        const current = data.subarray(position, position + 82);
        if (current.length === 82 && current[0] === 1 && current[1] === 6) {
          if (simplifyColor && keepsAlpha(current)) {
            // A move can inherit a filter already on the object. Write an
            // empty filter list if an earlier, retained filter could be active.
            const reset = move && filters.has(depth) && previous !== false;
            const filterList = reset ? Buffer.from([0]) : Buffer.alloc(0);
            replacement = Buffer.concat([data.subarray(0, position), filterList, data.subarray(position + 82)]);
            if (!reset) replacement[1] &= ~1;
            filters.set(depth, false);
          } else {
            if (sameInstance && Buffer.isBuffer(previous) && current.equals(previous)) {
              replacement = Buffer.concat([data.subarray(0, position), data.subarray(position + 82)]);
              replacement[1] &= ~1;
            }
            filters.set(depth, current);
          }
        } else {
          filters.set(depth, null);
        }
      }
    }
    parts.push(replacement ? tag(code, replacement) : raw);
    if (replacement) changed = true;
  }
  return changed ? Buffer.concat(parts) : null;
}

async function patchMadaraEffect(bytes, url) {
  const hash = expectedHash(url);
  if (!hash || bytes.length > MADARA_EFFECT_MAX || createHash('sha256').update(bytes).digest('hex') !== hash) return null;
  const body = await inflate(bytes.subarray(8), { maxOutputLength: MADARA_EFFECT_MAX });
  const start = Math.ceil((5 + (body[0] >> 3) * 4) / 8) + 4;
  const aliases = closeupBitmaps.get(hash);
  const bitmaps = aliases && shareCloseupBitmaps(body, start, aliases);
  const patched = rewriteTimeline(body, start, bitmaps, weizhuangxuzuoHashes.has(hash));
  if (!patched) return null;
  const header = Buffer.from(bytes.subarray(0, 8));
  header.writeUInt32LE(patched.length + 8, 4);
  // The large close-up already contains compressed bitmap data. Once the
  // duplicates are removed, stored blocks keep the local response small
  // enough and avoid recompressing ~30 MiB on the first load.
  const level = hash === closeupHash && bitmaps ? 0 : 1;
  return Buffer.concat([header, await deflate(patched, { level })]);
}

module.exports = { isMadaraEffectResource: value => !!expectedHash(value), madaraEffectPatterns, MADARA_EFFECT_MAX, patchMadaraEffect };
