'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Settings } = require('../app/src/main/settings');
const { VideoCache } = require('../app/src/main/video-cache');
const { RequestRouter } = require('../app/src/main/request-router');

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimal-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  return dir;
}

test('minimal mode preserves display preferences across restarts', t => {
  const file = path.join(temp(t), 'settings.json');
  const settings = new Settings(file);
  assert.equal(settings.get('minimalBattle'), false);
  settings.set('flashQuality', 'high');
  settings.set('gameFrameRate', 60);
  settings.set('minimalBattle', true);
  const next = new Settings(file);
  assert.equal(next.display('flashQuality'), 'low');
  assert.equal(next.display('gameFrameRate'), 0);
  next.set('minimalBattle', false);
  assert.equal(next.display('flashQuality'), 'high');
  assert.equal(next.display('gameFrameRate'), 60);
});

test('only battle FLV requests use the short local stream even without a cache', async t => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'manifest.json'), '[]');
  const cache = new VideoCache({ directory: path.join(dir,'cache'), resources: dir });
  t.after(() => cache.stop());
  cache.enabled = false;
  cache.minimal = true;
  let handler;
  new RequestRouter(cache).attach({ webRequest:{ onBeforeRequest(_, fn) { handler = fn; } } });
  const route = url => { let result; handler({url}, r => { result = r; }); return result; };
  const url = 'https://res.huoying.qq.com/NarutoBeta1/assets/battle/video/foo.flv?v=2';
  assert.deepEqual(route(url), {});
  await cache.start();
  for (const other of [url.replace('res.', 'other.'), url.replace('video','effect'), url.replace('flv','swf')]) {
    assert.deepEqual(route(other), {});
  }
  const target = route(url).redirectURL;
  assert.match(target, /^http:\/\/127\.0\.0\.1:/);
  const full = await fetch(target);
  const clip = Buffer.from(await full.arrayBuffer());
  assert.equal(clip.toString('ascii', 0, 3), 'FLV');
  assert.equal(clip.length, Number(full.headers.get('content-length')));
  const part = await fetch(target, {headers:{ Range:'bytes=0-8' }});
  assert.equal(part.status, 206);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), clip.subarray(0,9));
  assert.equal((await fetch(target,{method:'HEAD'})).status,200);
  assert.equal((await fetch(target,{headers:{Range:'bytes=9999-'}})).status,416);
  cache.minimal = false;
  assert.deepEqual(route(url), {});
  cache.register({source:url}, 'fixture');
  cache.enabled = true;
  assert.match(route(url).redirectURL, /\/video\//);
  cache.minimal = true;
  assert.equal(route(url).redirectURL, target);
});

test('disk failure does not block the clip or revive disabled clip requests', async t => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'manifest.json'), '[]');
  const directory = path.join(dir,'blocked');
  fs.writeFileSync(directory,'not a directory');
  const cache = new VideoCache({directory, resources:dir});
  t.after(() => cache.stop());
  const url = 'https://res.huoying.qq.com/NarutoBeta1/assets/battle/video/foo.flv';
  await cache.start();
  assert.equal(cache.match(url),null);
  cache.minimal = true;
  await cache.start();
  const target = cache.match(url);
  assert.match(target,/^http:\/\/127\.0\.0\.1:/);
  await cache.start();
  assert.equal(cache.match(url),target);
  assert.equal((await fetch(target,{method:'HEAD'})).status,200);
  cache.minimal = false;
  assert.equal(cache.match(url),null);
  assert.equal((await fetch(target,{method:'HEAD'})).status,404);
  assert.equal((await fetch(target,{headers:{Range:'bytes=0-8'}})).status,404);
  assert.equal(fs.readFileSync(directory,'utf8'),'not a directory');
});
