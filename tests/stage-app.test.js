'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Writable } = require('node:stream');
const { setImmediate } = require('node:timers/promises');
const asar = require('@electron/asar');
const { writeArchive } = require('../scripts/stage-app');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-stage-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  return dir;
}

for (const failure of [false,true]) test('archive waits for its last write, failure='+failure, async t => {
  const dir = tempDir(t);
  const archive = path.join(dir,'test.asar');
  fs.writeFileSync(archive,'previous');
  let complete;
  const output = new Writable({ write(_chunk,_encoding,callback) { complete=callback; } });
  t.mock.method(asar,'createPackage',async (_directory,target) => {
    fs.writeFileSync(target, failure ? 'partial' : 'complete');
    return output.end('final entry');
  });
  const invalidate = t.mock.method(asar,'uncache',() => {});
  let settled=false;
  const pending=writeArchive('staged',archive).finally(()=>{ settled=true; });
  await setImmediate();
  assert.equal(settled,false);
  assert.equal(fs.readFileSync(archive,'utf8'),'previous');
  assert.equal(invalidate.mock.callCount(),0);
  if (failure) {
    complete(Error('final write failed'));
    await assert.rejects(pending,/final write failed/);
  } else {
    complete();
    await pending;
    assert.equal(output.writableFinished,true);
  }
  assert.deepEqual(invalidate.mock.calls[0].arguments,[archive]);
  assert.equal(fs.readFileSync(archive,'utf8'),failure ? 'previous' : 'complete');
  assert.deepEqual(fs.readdirSync(dir),['test.asar']);
});

test('a late release build failure leaves the previous artifacts and checksums intact', t => {
  const dir = tempDir(t);
  const version = require('../app/package.json').version;
  const base = 'EasyLauncher-app-v'+version;
  const files = [base+'.zip',base+'.asar','SHA256SUMS.txt'];
  for (const file of files) fs.writeFileSync(path.join(dir,file),'old '+file);
  const script = path.resolve(__dirname,'../scripts/build-release.js');
  const result = spawnSync(process.execPath,[script,'--out-dir',dir,'--base-zip',path.join(dir,'missing.zip')],{
    env:{...process.env,RELEASE_TAG:''}, encoding:'utf8'
  });
  assert.equal(result.status,1);
  assert.match(result.stderr,/指定的基础运行包不存在/);
  assert.deepEqual(fs.readdirSync(dir).sort(),files.sort());
  for (const file of files) assert.equal(fs.readFileSync(path.join(dir,file),'utf8'),'old '+file);
});
