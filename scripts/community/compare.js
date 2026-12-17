'use strict';

// Offline parity check. The reference executable and the user's data directory
// are never touched. Load the old JS only from the pinned v1.4.7 release.
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const asar = require('@electron/asar');
const {buildVerifiedApp} = require('../verify-asar');
const {manifest, matches} = require('../../app/src/main/runtime-files');

function entry(tag) {
  const body = Buffer.concat([Buffer.alloc(5), tag(69, Buffer.from([8,0,0,0])),
    tag(82, Buffer.concat([Buffer.alloc(4),Buffer.from('fixture\0test')])),Buffer.alloc(2)]);
  const header = Buffer.alloc(8);
  header.write('FWS');
  header.writeUInt32LE(body.length + 8,4);
  return Buffer.concat([header,body]);
}

async function compare(reference) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(reference)).digest('hex'),
    require('../../app/src/main/runtime-versions').legacyHashes['1.4.7'],
    '请使用 v1.4.7 正式补丁安装后的 resources/app.asar');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'community-parity-'));
  try {
    const resources = path.join(temp,'resources');
    const archive = path.join(resources,'app.asar');
    const oldRoot = path.join(temp,'old');
    const clean = path.join(resources,'app');
    fs.mkdirSync(path.join(resources,'swf'), {recursive:true});
    await buildVerifiedApp(archive);
    asar.extractAll(archive, clean);
    asar.extractAll(reference, oldRoot);
    const from = (root, file) => require(path.join(root,'src/main',file));
    const before = from(oldRoot,'visibility-swf');
    const after = from(clean,'visibility-swf');
    const warnings = [];
    const loader = from(clean,'flash-assets');
    loader.configure(resources, msg => warnings.push(msg));
    const files = Object.keys(manifest).filter(key => key.startsWith('swf/'));
    for (const key of files) {
      const name = key.slice(4);
      const bytes = fs.readFileSync(path.join(oldRoot, 'src/flash',name));
      assert.ok(matches(manifest[key],bytes), name);
      fs.writeFileSync(path.join(resources,key),bytes);
      assert.deepEqual(loader.read(name), name.endsWith('.json') ? JSON.parse(bytes) : bytes);
    }
    const sample = entry(before.tag);
    const original = before.injectBridge(sample);
    assert.deepEqual(after.injectBridge(sample),original);
    assert.deepEqual(warnings,[]);
    fs.unlinkSync(path.join(resources,'swf','shop.abc'));
    loader.configure(resources, msg => warnings.push(msg));
    const partial = after.injectBridge(sample);
    assert.ok(!partial.includes(Buffer.from('EasyLauncher.shop\0')));
    assert.ok(partial.includes(Buffer.from('EasyLauncher.visibility\0')));
    assert.ok(partial.includes(Buffer.from('EasyLauncher.escort\0')));
    assert.equal(warnings.length,1);
    console.log('已对照 v1.4.7 校验 %d 个资源、合成入口输出和单项缺失降级。',files.length);
  } finally {
    fs.rmSync(temp,{recursive:true, force:true});
  }
}

compare(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
