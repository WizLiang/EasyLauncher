'use strict';
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream');
const { promisify } = require('util');
const yauzl = require('yauzl');

const copyStream = promisify(pipeline);
const openZip = promisify(yauzl.open);

async function stageVideoArchive(archive, manifest, directory, valid) {
  let zip;
  try {
    zip = await openZip(archive, { lazyEntries: true, autoClose: false, strictFileNames: true });
  } catch (_) {
    throw new Error('无法读取 ZIP，请选择奥义视频压缩包');
  }
  const expected = new Map(manifest.map(item => [item.file, item]));
  const staged = [];
  try {
    if (!zip.entryCount || zip.entryCount > expected.size) throw new Error('压缩包文件数量不符合奥义视频清单');
    await new Promise((resolve, reject) => {
      zip.once('error', reject);
      zip.once('end', resolve);
      zip.on('entry', entry => {
        async function stage() {
          const item = expected.get(entry.fileName);
          if (!item || entry.uncompressedSize !== item.bytes)
            throw new Error('压缩包含有重复、未知或大小不符的视频');
          expected.delete(item.file);
          const target = path.join(directory, item.file);
          const source = await promisify(zip.openReadStream.bind(zip))(entry);
          await copyStream(source, fs.createWriteStream(target, { flags: 'wx' }));
          if (!await valid(target, item)) throw new Error('视频校验失败：' + item.file);
          staged.push(item);
          zip.readEntry();
        }
        stage().catch(reject);
      });
      zip.readEntry();
    });
    return staged;
  } finally {
    zip.close();
  }
}

module.exports = { stageVideoArchive };
