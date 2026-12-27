'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');
const { setImmediate } = require('node:timers/promises');
const asar = require('@electron/asar');
const { writeArchive } = require('../scripts/stage-app');

for (const failure of [false,true]) test('archive waits for its last write, failure='+failure, async t => {
  let complete;
  const output = new Writable({ write(_chunk,_encoding,callback) { complete=callback; } });
  t.mock.method(asar,'createPackage',async () => output.end('final entry'));
  const invalidate = t.mock.method(asar,'uncache',() => {});
  let settled=false;
  const pending=writeArchive('staged','test.asar').finally(()=>{ settled=true; });
  await setImmediate();
  assert.equal(settled,false);
  assert.equal(invalidate.mock.callCount(),0);
  if (failure) {
    complete(Error('final write failed'));
    await assert.rejects(pending,/final write failed/);
    assert.equal(invalidate.mock.callCount(),0);
  } else {
    complete();
    await pending;
    assert.equal(output.writableFinished,true);
    assert.deepEqual(invalidate.mock.calls[0].arguments,['test.asar']);
  }
});
