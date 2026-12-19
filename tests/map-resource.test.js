'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const mapResource = require('../app/src/main/map-resource');

const CLIENT = 'https://res.huoying.qq.com/NarutoBeta2.04Build302';

function makeBase(structure) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'map-beauty-'));
  for (const [rel, content] of Object.entries(structure)) {
    const file = path.join(base, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return base;
}

// 把 CDP URL pattern 转成正则，用来验证 Fetch.enable 真正使用的规则
const patternRegex = pattern => new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
const intercepted = url => mapResource.MAP_PATTERNS.some(pattern => patternRegex(pattern).test(url));

test('CDP pattern 覆盖版本目录、根路径与 PNG 地图，并与识别函数一致', () => {
  const hit = [
    CLIENT + '/assets/battle/scene/30017.jpg?v=123',
    CLIENT + '/assets/battle/enchantment/50000006.png',
    'https://cdnnarutoen-cst.oasgames.com/assets/battle/scene/0.jpg',
    'https://cdnnarutoen-gmt.oasgames.com/assets/battle/mapenchant/1.jpg'
  ];
  const miss = [
    CLIENT + '/assets/battle/effect/foo.swf',
    CLIENT + '/assets/scene/map/10007/sceneMap.jpg',
    CLIENT + '/assets/scene/map/10007/alphaMap.png'
  ];
  for (const url of hit) {
    assert.ok(intercepted(url), '应拦截 ' + url);
    assert.ok(mapResource.isMapResource(url), '应识别 ' + url);
  }
  for (const url of miss) {
    assert.equal(intercepted(url), false, '不应拦截 ' + url);
    assert.equal(mapResource.isMapResource(url), false, '不应识别 ' + url);
  }
});

test('扫描 resources/map-resources：按资源 ID 精确替换优先于随机', () => {
  const base = makeBase({
    'resources/map-resources/enchantment/50000006.png': 'exact-enchantment',
    'resources/map-resources/enchantment/50000009.png': 'other-enchantment'
  });
  const counts = mapResource.initialize(base, () => {});
  assert.equal(counts.enchantment, 2);
  const hit = mapResource.patchMapImage(Buffer.from('x'), CLIENT + '/assets/battle/enchantment/50000006.jpg', () => true);
  assert.equal(hit.toString(), 'exact-enchantment');
});

test('用户目录素材优先，跨扩展名也能覆盖随包素材', () => {
  const base = makeBase({
    'resources/map-resources/enchantment/50000015.png': 'bundled',
    'map-resources/enchantment/50000015.jpg': 'user'
  });
  mapResource.initialize(base, () => {});
  const hit = mapResource.patchMapImage(Buffer.from('x'), CLIENT + '/assets/battle/enchantment/50000015.jpg', () => true);
  assert.equal(hit.toString(), 'user');
});

test('分类池为空时回退公共池', () => {
  const base = makeBase({ 'resources/map-resources/all/a.jpg': 'public-pool' });
  mapResource.initialize(base, () => {});
  const hit = mapResource.patchMapImage(Buffer.from('x'), CLIENT + '/assets/battle/scene/30017.jpg', () => true);
  assert.equal(hit.toString(), 'public-pool');
});

test('开关关闭、无素材或非地图资源时放行原图', () => {
  const base = makeBase({ 'resources/map-resources/battle/b.jpg': 'battle-pool' });
  mapResource.initialize(base, () => {});
  const url = CLIENT + '/assets/battle/scene/30017.jpg';
  assert.equal(mapResource.patchMapImage(Buffer.from('x'), url, () => false), null);

  const emptyBase = makeBase({});
  mapResource.initialize(emptyBase, () => {});
  assert.equal(mapResource.patchMapImage(Buffer.from('x'), url, () => true), null);
  assert.equal(mapResource.patchMapImage(Buffer.from('x'), CLIENT + '/assets/battle/effect/foo.swf', () => true), null);
});

test('结界随机替换时按比例保留原图，精确素材仍优先', () => {
  const base = makeBase({
    'resources/map-resources/enchantment/a.jpg': 'enchantment-pool',
    'resources/map-resources/enchantment/50000006.png': 'exact'
  });
  mapResource.initialize(base, () => {});
  const exact = mapResource.patchMapImage(Buffer.from('x'), CLIENT + '/assets/battle/enchantment/50000006.jpg', () => true);
  assert.equal(exact.toString(), 'exact');

  const urls = Array.from({ length: 40 }, (_, i) => CLIENT + '/assets/battle/enchantment/5' + (10000000 + i) + '.jpg');
  const kept = urls.filter(u => mapResource.patchMapImage(Buffer.from('x'), u, () => true) === null).length;
  assert.ok(kept > 0 && kept < urls.length, '应同时出现保留原图与替换，实际保留 ' + kept + '/40');
});

test('同一地图每次进入都会重新随机，不再固定为同一张图', () => {
  const base = makeBase({
    'resources/map-resources/battle/a.jpg': 'a',
    'resources/map-resources/battle/b.jpg': 'b',
    'resources/map-resources/battle/c.jpg': 'c'
  });
  mapResource.initialize(base, () => {});
  const url = CLIENT + '/assets/battle/scene/30017.jpg';
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    seen.add(mapResource.patchMapImage(Buffer.from('x'), url, () => true).toString());
  }
  assert.ok(seen.size > 1, '同一 URL 多次请求应出现不同图片，实际只有 ' + seen.size + ' 种');
});

test('地图替换只依赖 URL，跳过过大的本地素材', t => {
  const base = makeBase({'map-resources/battle/1.jpg':'small'});
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  mapResource.initialize(base);
  const url = CLIENT + '/assets/battle/scene/1.jpg';
  assert.equal(mapResource.patchMapImage(null,url,()=>true).toString(),'small');
  fs.truncateSync(path.join(base,'map-resources/battle/1.jpg'),mapResource.MAP_IMAGE_MAX+1);
  assert.equal(mapResource.patchMapImage(null,url,()=>true),null);
});
