'use strict';
const assets = require('./flash-assets');
const { createHash } = require('crypto');
const zlib = require('zlib');
const { decodeMovie } = require('./assist-levels-swf');
const { readSwfBody } = require('./core-frame-rate-swf');
const { tag } = require('./visibility-swf');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function readActivityCode(bytes) {
  const movie = decodeMovie(bytes);
  const body = readSwfBody(movie);
  if (!body) return null;
  const start = Math.ceil((5 + (body[0] >> 3) * 4) / 8) + 4;
  const code = [];
  const symbols = createHash('sha256');
  for (let at = start; at + 2 <= body.length;) {
    const offset = at;
    const flags = body.readUInt16LE(at);
    const type = flags >> 6;
    let size = flags & 63;
    at += 2;
    if (size === 63) {
      if (at + 4 > body.length) return null;
      size = body.readUInt32LE(at);
      at += 4;
    }
    const end = at + size;
    if (end > body.length) return null;
    const data = body.subarray(at, end);
    if (type === 82) code.push({ offset, end, data });
    if (type === 56 || type === 76) symbols.update(body.subarray(offset, end));
    at = end;
    if (type === 0 && at === body.length) return { movie, body, code, symbols: symbols.digest('hex') };
  }
  return null;
}

function patchActivityCode(bytes, features) {
  const profiles = assets.optional('activity-code-patches.json');
  if (!profiles) return null;
  const movie = readActivityCode(bytes);
  if (!movie || movie.code.length !== 1) return null;
  const [original] = movie.code;
  const profile = profiles[hash(original.data)];
  if (!profile || profile.symbols !== movie.symbols) return null;
  const variant = profile.variants[features];
  if (!variant) return null;
  const [expected, edits, helpers] = variant;
  const parts = [];
  let cursor = 0;
  for (const [offset, remove, insert] of edits) {
    parts.push(original.data.subarray(cursor, offset), Buffer.from(insert, 'base64'));
    cursor = offset + remove;
  }
  parts.push(original.data.subarray(cursor));
  const code = Buffer.concat(parts);
  if (hash(code) !== expected) throw Error('活动字节码补丁校验失败');
  const output = Buffer.concat([movie.body.subarray(0, original.offset),
    ...helpers.map(helper => tag(82, Buffer.from(helper, 'base64'))), tag(82, code),
    movie.body.subarray(original.end)]);
  const header = Buffer.from(movie.movie.subarray(0, 8));
  header.write('CWS');
  header.writeUInt32LE(output.length + 8, 4);
  return Buffer.concat([header, zlib.deflateSync(output)]);
}

// Unknown builds keep their original code. Attach the UI listener only if
// the plugin still declares the Damo controls used by the adapter.
function attachDamoControls(bytes) {
  const movie = readActivityCode(bytes);
  if (!movie || movie.code.length !== 1) return null;
  const [original] = movie.code;
  const required = ['DaMoGame', 'MovePointUI', 'mc_progressBar', 'mc_perfect',
    'mc_frist', 'btn_start', 'container_cylinder', 'mc_mouse', 'topPoint', 'bottomPoint'];
  if (!required.every(name => original.data.includes(name)) ||
      !['daMoTiaoZhan', 'yuanDanJi'].some(name => original.data.includes('plugin.operatingActivity.' + name))) return null;
  const helper = Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.damoControls\0'),
    Buffer.from(require('./damo-adapter.json').abc, 'base64')]);
  const output = Buffer.concat([movie.body.subarray(0, original.offset), tag(82, helper),
    movie.body.subarray(original.offset)]);
  const header = Buffer.from(movie.movie.subarray(0, 8));
  header.write('CWS');
  header.writeUInt32LE(output.length + 8, 4);
  return Buffer.concat([header, zlib.deflateSync(output)]);
}

module.exports = { readActivityCode, patchActivityCode, attachDamoControls };
