'use strict';

// Maintainer-only inventory of the *local* reference distribution. Never learn
// acceptable hashes at runtime from the folder selected by a user.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const asar = require('@electron/asar');

const {legacyHashes} = require('../../app/src/main/runtime-versions');
const support = {
  'flash/pepflashplayer64_34_0_0_376.dll': 'flash34',
  'flash/pepflashplayer64_32_0_0_344.dll': 'flash32',
  'native/easy-dpapi.exe': 'core',
  'native/easy-audio-volume.exe': 'optional',
  'native/easy-clock.dll': 'optional',
  'native/easy-clockctl.exe': 'optional',
  'native/MinHook-LICENSE.txt': 'optional',
  'videos/manifest.json': 'optional'
};
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function inventory(directory) {
  const records = {};
  const root = path.resolve(directory, 'resources');
  const archive = path.join(root, 'app.asar');
  if (digest(fs.readFileSync(archive)) !== legacyHashes['1.4.1']) throw Error('需要原版 1.4.1 应用包');
  function add(key, role, bytes) {
    records[key] = {role, size: bytes.length, sha256: digest(bytes)};
  }
  const files = asar.listPackage(archive).map(file => file.replace(/\\/g, '/'))
    .filter(file => /^\/src\/flash\/[\w.-]+\.(swf|abc|json)$/.test(file)).sort();
  if (files.length !== 60) throw Error('原包 Flash 资源数目已变');
  for (const file of files) {
    const name = path.posix.basename(file);
    add('swf/' + name, name === 'visibility.abc' ? 'core' : 'optional',
      asar.extractFile(archive, file.slice(1)));
  }
  for (const [key, role] of Object.entries(support)) {
    add(key, role, fs.readFileSync(path.join(root, key)));
  }
  return records;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw Error('用法：node scripts/community/inventory.js <1.4.1目录>');
  const rows = Object.entries(inventory(args[0])).map(([file, record]) =>
    '  ' + JSON.stringify(file) + ': ' + JSON.stringify(record));
  process.stdout.write('{\n' + rows.join(',\n') + '\n}\n');
}
