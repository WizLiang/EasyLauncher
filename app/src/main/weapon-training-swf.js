'use strict';
const assets = require('./flash-assets');
const { createHash } = require('crypto');
const zlib = require('zlib');
const { decodeMovie } = require('./assist-levels-swf');
const { readSwfBody } = require('./core-frame-rate-swf');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function patchWeaponTraining(bytes) {
  const manifest = assets.optional('weapon-training-patch.json');
  if (!manifest || hash(bytes) !== manifest.response) return null;
  const movie = decodeMovie(bytes);
  const body = readSwfBody(movie);
  if (!body || hash(body) !== manifest.original) return null;

  const parts = [];
  let cursor = 0;
  for (const [offset, remove, insert] of manifest.edits) {
    parts.push(body.subarray(cursor, offset), Buffer.from(insert, 'base64'));
    cursor = offset + remove;
  }
  parts.push(body.subarray(cursor));
  const patched = Buffer.concat(parts);
  if (hash(patched) !== manifest.patched) throw Error('忍术特训补丁校验失败');
  const header = Buffer.from(movie.subarray(0, 8));
  header.write('CWS');
  header.writeUInt32LE(patched.length + 8, 4);
  return Buffer.concat([header, zlib.deflateSync(patched)]);
}

module.exports = { patchWeaponTraining };
