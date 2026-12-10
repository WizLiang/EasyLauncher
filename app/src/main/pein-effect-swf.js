'use strict';
const zlib = require('zlib');
const { createHash } = require('crypto');
const { tag, MAX_MOVIE } = require('./visibility-swf');

const asset = '/NarutoBeta10.43Build301/assets/battle/effect/PenenPBWS_Shenfaliutianwu_texie.swf';
const peinEffectPattern = '*://res.huoying.qq.com' + asset + '*';
const original = '4523bd1ebce99757f92bfc644ce3d86bf4a5cd2a58680be6e8bb5fe71378be69';
const glowBitmap = 205;
const glowSprite = 208;

function isPeinEffectResource(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password && url.pathname === asset;
  } catch (_) { return false; }
}

function* readTags(bytes, start) {
  while (start < bytes.length) {
    const header = bytes.readUInt16LE(start);
    const code = header >> 6;
    const long = (header & 63) === 63;
    const offset = start + (long ? 6 : 2);
    const end = offset + (long ? bytes.readUInt32LE(start + 2) : header & 63);
    if (end > bytes.length) throw new Error('Invalid effect SWF tag');
    yield { code, payload: bytes.subarray(offset, end), raw: bytes.subarray(start, end) };
    start = end;
  }
}

function bakeGlow(bitmap, sprite) {
  if (bitmap[2] !== 3 || sprite.readUInt16LE(2) !== 1) return null;
  const [placement, frame, end, extra] = readTags(sprite, 4);
  if (placement?.code !== 70 || frame?.code !== 1 || end?.code !== 0 || extra) return null;
  const place = placement.payload;
  const filterLength = 82; // filter count, filter ID, and twenty float coefficients
  const filter = place.subarray(place.length - filterLength);
  if (place[0] !== 6 || place[1] !== 1 || place.readUInt16LE(4) !== 207 ||
      filter[0] !== 1 || filter[1] !== 6) return null;
  const matrix = Array.from({ length: 20 }, (_, i) => filter.readFloatLE(2 + i * 4));
  if ([3, 4, 8, 9, 13, 14, 15, 16, 17, 19].some(i => matrix[i] !== 0) || matrix[18] !== 1) return null;

  // The verified movie uses this indexed bitmap only for the filtered glow.
  // Apply its fixed RGB matrix to the premultiplied palette once, retaining
  // alpha and indices. The parent still blends the glow with the live scene.
  const width = bitmap.readUInt16LE(3);
  const height = bitmap.readUInt16LE(5);
  const paletteLength = (bitmap[7] + 1) * 4;
  const length = paletteLength + Math.ceil(width / 4) * 4 * height;
  const pixels = zlib.inflateSync(bitmap.subarray(8), { maxOutputLength: length });
  if (pixels.length !== length) return null;
  for (let offset = 0; offset < paletteLength; offset += 4) {
    const [red, green, blue, alpha] = pixels.subarray(offset, offset + 4);
    for (let channel = 0; channel < 3; channel++) {
      const i = channel * 5;
      const value = Math.round(red * matrix[i] + green * matrix[i + 1] + blue * matrix[i + 2]);
      pixels[offset + channel] = Math.max(0, Math.min(alpha, value));
    }
  }

  const unfiltered = Buffer.from(place.subarray(0, place.length - filterLength));
  unfiltered[1] = 0;
  return [
    tag(36, Buffer.concat([bitmap.subarray(0, 8), zlib.deflateSync(pixels)])),
    tag(39, Buffer.concat([sprite.subarray(0, 4), tag(70, unfiltered), frame.raw, end.raw]))
  ];
}

function patchPeinEffect(bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== original) return null;
  const body = zlib.inflateSync(bytes.subarray(8), { maxOutputLength: MAX_MOVIE });
  const firstTag = Math.ceil((5 + (body[0] >> 3) * 4) / 8) + 4;
  const movie = [...readTags(body, firstTag)];
  const bitmap = movie.find(entry => entry.code === 36 && entry.payload.readUInt16LE(0) === glowBitmap);
  const sprite = movie.find(entry => entry.code === 39 && entry.payload.readUInt16LE(0) === glowSprite);
  if (!bitmap || !sprite) return null;
  const replacements = bakeGlow(bitmap.payload, sprite.payload);
  if (!replacements) return null;

  const output = [body.subarray(0, firstTag)];
  for (const entry of movie) {
    if (entry === bitmap) output.push(replacements[0]);
    else if (entry === sprite) output.push(replacements[1]);
    else output.push(entry.raw);
  }
  const adapted = Buffer.concat(output);
  const header = Buffer.from(bytes.subarray(0, 8));
  header.writeUInt32LE(adapted.length + 8, 4);
  return Buffer.concat([header, zlib.deflateSync(adapted, { level: 1 })]);
}

module.exports = { isPeinEffectResource, peinEffectPattern, patchPeinEffect };
