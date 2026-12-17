'use strict';

// Original Community mark. Build sizes from one design, without borrowing
// artwork from an installation or relying on system fonts and desktop tools.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function uint32(number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(number);
  return bytes;
}

function chunk(name, bytes) {
  const data = Buffer.concat([Buffer.from(name), bytes]);
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return Buffer.concat([uint32(bytes.length), data, uint32((~crc) >>> 0)]);
}

function color(x, y, dark) {
  const dx = Math.max(0, Math.abs(x - 32) - 17);
  const dy = Math.max(0, Math.abs(y - 32) - 17);
  if (dx * dx + dy * dy > 14 * 14) return null;
  const u = x + (y - 32) * 0.23;
  const arm = (y >= 15 && y < 22) || (y >= 42 && y < 49);
  if (arm && u >= 17 && u < 43) return dark ? [9, 37, 61] : [255, 255, 255];
  if (u >= 17 && u < 33 && y >= 28.5 && y < 35.5) return dark ? [9, 37, 61] : [255, 255, 255];
  if (u >= 39 && u <= 54 - 1.55 * Math.abs(y - 32)) return dark ? [6, 87, 100] : [92, 246, 212];
  const t = (x + y * 1.7) / 173;
  return dark ? [166 - 76*t, 250 - 47*t, 237 + 15*t] : [35 - 23*t, 118 - 76*t, 197 - 114*t];
}

function png(size, dark) {
  const data = Buffer.alloc(size * (1 + size * 4));
  let offset = 0;
  for (let y = 0; y < size; y++) {
    offset++; // PNG filter None
    for (let x = 0; x < size; x++) {
      let n = 0, r = 0, g = 0, b = 0;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const rgb = color((4*x+i+0.5)*16/size, (4*y+j+0.5)*16/size, dark);
        if (rgb) { n++; r += rgb[0]; g += rgb[1]; b += rgb[2]; }
      }
      if (n) {
        data[offset] = Math.round(r/n);
        data[offset+1] = Math.round(g/n);
        data[offset+2] = Math.round(b/n);
        data[offset+3] = Math.round(n*255/16);
      }
      offset += 4;
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint32(size), uint32(size), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', zlib.deflateSync(data)), chunk('IEND', Buffer.alloc(0))
  ]);
}

function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({size, bytes}, index) => {
    const pos = 6 + 16 * index;
    header[pos] = header[pos + 1] = size % 256;
    header.writeUInt16LE(1, pos + 4);
    header.writeUInt16LE(32, pos + 6);
    header.writeUInt32LE(bytes.length, pos + 8);
    header.writeUInt32LE(offset, pos + 12);
    offset += bytes.length;
  });
  return Buffer.concat([header, ...images.map(image => image.bytes)]);
}

function writeIcons(directory) {
  fs.mkdirSync(directory, {recursive:true});
  const write = (name, data) => fs.writeFileSync(path.join(directory, name), data);
  for (const dark of [false, true]) {
    const suffix = dark ? '-dark' : '';
    const images = [16,24,32,48,64,128,256].map(size => ({size, bytes:png(size, dark)}));
    const icon = ico(images);
    write('EasyLauncher' + suffix + '.ico', icon);
    if (!dark) write('EasyLauncher-app.ico', icon);
    write('EasyLauncher' + suffix + '.png', images[6].bytes);
    write('Tray' + suffix + '.png', images[2].bytes);
  }
}

module.exports = {writeIcons};
