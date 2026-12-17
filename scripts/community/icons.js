'use strict';

// Use the same Community artwork for the launcher, system windows and tray.
// The small sizes are pre-rendered so packaging needs no graphics tools.
const fs = require('fs');
const path = require('path');

function png(size) {
  const file = size === 256 ? '../../app/src/renderer/app-icon.png' : 'icons/' + size + '.png';
  const bytes = fs.readFileSync(path.join(__dirname, file));
  if (bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      bytes.readUInt32BE(16) !== size || bytes.readUInt32BE(20) !== size) {
    throw Error('Invalid Community icon size ' + size);
  }
  return {size, bytes};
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
  const images = [16,24,32,48,64,128,256].map(png);
  const icon = ico(images);
  write('EasyLauncher-app.ico', icon);
  for (const suffix of ['', '-dark']) {
    write('EasyLauncher' + suffix + '.ico', icon);
    write('EasyLauncher' + suffix + '.png', images[6].bytes);
    write('Tray' + suffix + '.png', images[2].bytes);
  }
}

module.exports = {writeIcons};
