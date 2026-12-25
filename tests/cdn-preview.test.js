'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const lzma = require(require.resolve('lzma-purejs', { paths: [path.join(__dirname, '..', 'app')] }));

const {
  CdnPreviewService,
  parseResourceCfg,
  decodeMaybeZlibText,
  parseVersionJs,
  parseGameVersion,
  compareGameVersion,
  parseTemplateActivityIds,
  cleanGameRichText,
  diffActivitySchedules,
  diffNewNinjasAndSkills,
  diffItems,
  isWednesdayBeijing,
  isWednesdayProbeWindow,
  validateAllowedUrl,
  isSafeCdnImageUrl
} = require('../app/src/main/cdn-preview');
const { Settings, defaults } = require('../app/src/main/settings');
const { reloadSettings } = require('../app/src/main/game-page-settings');

function encodeU29(value) {
  if (value < 0x80) return Buffer.from([value]);
  if (value < 0x4000) return Buffer.from([((value >> 7) & 0x7f) | 0x80, value & 0x7f]);
  throw new Error('test helper supports small u29 only');
}

function encodeAmf3String(str) {
  const bytes = Buffer.from(str, 'utf8');
  return Buffer.concat([encodeU29((bytes.length << 1) | 1), bytes]);
}

// Build a valid LZMA-compressed resource.cfg containing an AMF3 Dictionary of { path: { tag } }.
function buildTestResourceCfg(entries) {
  const keys = Object.keys(entries);
  const parts = [Buffer.from([0x11]), encodeU29((keys.length << 1) | 1), Buffer.from([0x00])];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const tag = entries[k];
    // key: string
    parts.push(Buffer.from([0x06]), encodeAmf3String(k));
    // value: dynamic object { tag } (trait: inline, dynamic, 0 sealed members -> (0 << 4) | 0x0b = 0x0b)
    parts.push(Buffer.from([0x0a]));
    if (i === 0) {
      parts.push(encodeU29(0x0b), encodeAmf3String(''));
    } else {
      // reuse trait ref 0 -> (0 << 2) | 0x01 = 0x01
      parts.push(encodeU29(0x01));
    }
    parts.push(encodeAmf3String('tag'), Buffer.from([0x06]), encodeAmf3String(tag), encodeAmf3String(''));
  }
  const amf = Buffer.concat(parts);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(amf.length, 0);
  const payload = Buffer.concat([header, amf, Buffer.from([0x00])]);
  return Buffer.from(lzma.compressFile(payload));
}

test('URL allowlist and image validator enforce strict HTTPS QQ CDN boundaries', () => {
  assert.ok(validateAllowedUrl('https://game.huoying.qq.com/version.js?t=123'));
  assert.ok(validateAllowedUrl('https://res.huoying.qq.com/NarutoBeta11.43Build300/resource.cfg'));
  assert.ok(validateAllowedUrl('https://res.huoying.qq.com/NarutoBeta11.43Build300/config/operatingActivity/ActivityTimeCFG.xml'));
  assert.equal(validateAllowedUrl('http://res.huoying.qq.com/NarutoBeta11.43Build300/resource.cfg'), null);
  assert.equal(validateAllowedUrl('https://evil.example/NarutoBeta11.43Build300/resource.cfg'), null);
  assert.equal(validateAllowedUrl('https://res.huoying.qq.com:8443/NarutoBeta11.43Build300/resource.cfg'), null);
  assert.equal(validateAllowedUrl('https://user:pass@res.huoying.qq.com/NarutoBeta11.43Build300/resource.cfg'), null);
  assert.equal(validateAllowedUrl('https://res.huoying.qq.com/NarutoBeta11.43Build300/../secret'), null);

  assert.equal(isSafeCdnImageUrl('https://res.huoying.qq.com/NarutoBeta11.43Build300/assets/operatingActivity/poster/800382.jpg'), true);
  assert.equal(isSafeCdnImageUrl('https://res.huoying.qq.com/NarutoBeta11.43Build300/assets/operatingActivity/poster/800382.jpg?x=1'), false);
  assert.equal(isSafeCdnImageUrl('https://res.huoying.qq.com/NarutoBeta11.43Build300/config/foo.xml'), false);
  assert.equal(isSafeCdnImageUrl('javascript:alert(1)'), false);
});

test('Beijing Wednesday schedule detection and version parsing work accurately', () => {
  const tue = Date.parse('2026-12-15T12:00:00+08:00');
  const wedEarly = Date.parse('2026-12-16T08:29:00+08:00');
  const wedStart = Date.parse('2026-12-16T08:30:00+08:00');
  const wedEnd = Date.parse('2026-12-16T22:30:00+08:00');
  const wedLate = Date.parse('2026-12-16T22:31:00+08:00');
  const thu = Date.parse('2026-12-17T09:00:00+08:00');

  assert.equal(isWednesdayBeijing(tue), false);
  assert.equal(isWednesdayBeijing(wedEarly), true);
  assert.equal(isWednesdayProbeWindow(wedEarly), false);
  assert.equal(isWednesdayProbeWindow(wedStart), true);
  assert.equal(isWednesdayProbeWindow(wedEnd), true);
  assert.equal(isWednesdayProbeWindow(wedLate), false);
  assert.equal(isWednesdayBeijing(thu), false);

  const parsedJs = parseVersionJs('var config = "NarutoBeta11.42Build302";\nvar version = "NarutoBeta11.42Build302";');
  assert.equal(parsedJs.version, 'NarutoBeta11.42Build302');
  assert.deepEqual(parseGameVersion('NarutoBeta11.42Build302'), {
    raw: 'NarutoBeta11.42Build302',
    prefix: 'NarutoBeta',
    major: 11,
    minor: 42,
    build: 302
  });
  assert.equal(parseGameVersion('../bad'), null);
});

test('parseResourceCfg decodes LZMA+AMF3 manifest and rejects oversized headers', () => {
  const cfg = buildTestResourceCfg({
    'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.43Build300',
    'assets/loading/297.jpg': 'NarutoBeta11.43Build300'
  });
  const map = parseResourceCfg(cfg);
  assert.equal(map['config/operatingActivity/ActivityTimeCFG.xml'].tag, 'NarutoBeta11.43Build300');
  assert.equal(map['assets/loading/297.jpg'].tag, 'NarutoBeta11.43Build300');

  // Craft a fake 13-byte LZMA header declaring 64 MiB output (> 32 MiB cap)
  const bomb = Buffer.alloc(16);
  bomb[0] = 0x5d;
  bomb.writeUInt32LE(64 * 1024 * 1024, 5);
  assert.throws(() => parseResourceCfg(bomb), /安全上限/);
  assert.throws(() => parseResourceCfg(Buffer.from([1, 2, 3])), /头部无效/);
});

test('diff engines clean CDATA rich text, extract all 5 categories, and filter noise', () => {
  assert.equal(
    cleanGameRichText('<![CDATA[攻击<font color="#4dc831">1</font>体<br/>造成倒地]]>'),
    '攻击1体\n造成倒地'
  );

  const oldAct = '<items><row><id>800065</id><name>限时忍者招募</name><beginTime>1795035600</beginTime><endTime>1795622399</endTime></row></items>';
  const newAct = '<items><row><id>800065</id><name>限时忍者招募</name><beginTime>1797454800</beginTime><endTime>1798041599</endTime></row></items>';
  const acts = diffActivitySchedules(oldAct, newAct);
  assert.equal(acts.length, 1);
  assert.equal(acts[0].name, '限时忍者招募');
  assert.equal(acts[0].durationDays, 7);
  assert.equal(acts[0].isNew, false);

  const vmap = {
    'assets/user/ninja/ninjaBigImg/11017701.png': { tag: 'NarutoBeta11.43Build300' },
    'assets/skill/40/21017707.png': { tag: 'NarutoBeta11.43Build300' },
    'assets/bag/item/10800051.png': { tag: 'NarutoBeta11.43Build300' }
  };
  const parsedNS = diffNewNinjasAndSkills({
    oldNinjaXml: '<items></items>',
    newNinjaXml: '<items><row><id>11017701</id><name>阿三老师</name><type>0</type><starLevel>3</starLevel><property>3</property></row></items>',
    newCardXml: '<items><row><id>20400510</id><name>阿三老师</name><ninja>11017701</ninja><cardFragNum>80</cardFragNum><desc>招募材料</desc></row></items>',
    newIntroXml: '<items><row><id>11017701</id><desc>与{猿飞日斩}配合</desc><words>演绎歌曲！</words></row></items>',
    newNinjaSkillXml: '<items><row><id>11017701</id><specials>21017707</specials><normals></normals><skills></skills></row></items>',
    oldSkillXml: '<items><row><id>21000001</id><name>老技能A</name><displayType>11</displayType><desc>描述不变</desc><mp>20</mp><cd>2</cd><enterCd>1</enterCd><isImmediately>0</isImmediately></row></items>',
    newSkillXml: '<items>' +
      '<row><id>21000001</id><name>老技能A</name><displayType>12</displayType><desc>描述不变</desc><mp>20</mp><cd>2</cd><enterCd>1</enterCd><isImmediately>0</isImmediately></row>' +
      '<row><id>21017707</id><name>热情的合奏！</name><displayType>2</displayType><iconId>21017707</iconId><showIcon>1</showIcon><mp>20</mp><cd>2</cd><enterCd>1</enterCd><isImmediately>1</isImmediately><desc><![CDATA[无视<font color="#4dc831">护盾</font>]]></desc></row>' +
      '</items>',
    // Simulate official row insert shifting IDs for unchanged keyword "十尾人柱力"
    oldKeyDescXml: '<items><row><id>458</id><keys>破甲</keys><desc>旧破甲说明</desc></row><row><id>459</id><keys>十尾人柱力</keys><desc>不变说明</desc></row></items>',
    newKeyDescXml: '<items><row><id>458</id><keys>破甲</keys><desc>新破甲说明</desc></row><row><id>460</id><keys>十尾人柱力</keys><desc>不变说明</desc></row></items>',
    newVmap: vmap,
    aheadVersion: 'NarutoBeta11.43Build300'
  });

  assert.equal(parsedNS.newNinjas.length, 1);
  assert.equal(parsedNS.newNinjas[0].element, '风');
  assert.equal(parsedNS.newNinjas[0].fragNum, 80);
  assert.equal(parsedNS.newNinjas[0].skills[0].desc, '无视护盾');
  assert.equal(parsedNS.skillChanges.modifiedSkills.length, 0); // displayType-only noise filtered
  assert.equal(parsedNS.skillChanges.keywordChanges.length, 1); // ID-shifted unchanged keyword filtered
  assert.equal(parsedNS.skillChanges.keywordChanges[0].key, '破甲');

  const items = diffItems({
    oldCommonXml: '<items><row><id>10800051</id><name>宝箱钥匙</name><expireTime>1795622399</expireTime><desc>限时招募用</desc></row></items>',
    newCommonXml: '<items><row><id>10800051</id><name>宝箱钥匙</name><expireTime>1798041599</expireTime><desc>限时招募用</desc></row></items>',
    oldCardXml: '<items></items>',
    newCardXml: '<items><row><id>20400510</id><name>阿三老师</name><cardFragNum>80</cardFragNum><desc>招募材料</desc></row></items>',
    newVmap: vmap,
    aheadVersion: 'NarutoBeta11.43Build300'
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].name, '宝箱钥匙');
  assert.equal(items[1].name, '阿三老师（忍者碎片）');
});

test('CdnPreviewService deduplicates Wednesday login & realtime notifications, persists state, and sanitizes cached URLs', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdn-preview-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'cdn-preview.json');

  const oldCfg = buildTestResourceCfg({ 'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.42Build301' });
  const newCfg300 = buildTestResourceCfg({
    'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.43Build300',
    'assets/loading/297.jpg': 'NarutoBeta11.43Build300'
  });
  const newCfg301 = buildTestResourceCfg({
    'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.43Build301',
    'assets/loading/297.jpg': 'NarutoBeta11.43Build300'
  });
  const oldActBuf = zlib.deflateSync(Buffer.from('<items><row><id>800065</id><name>限时忍者招募</name><beginTime>1795035600</beginTime><endTime>1795622399</endTime></row></items>'));
  const newActBuf = zlib.deflateSync(Buffer.from('<items><row><id>800065</id><name>限时忍者招募</name><beginTime>1797454800</beginTime><endTime>1798041599</endTime></row></items>'));

  let liveVersion = 'NarutoBeta11.42Build302';
  let has301 = false;
  let nowMs = Date.parse('2026-12-16T10:30:00+08:00'); // Wednesday

  const mockRequest = async (url, opts = {}) => {
    if (url.startsWith('https://game.huoying.qq.com/version.js')) {
      return { statusCode: 200, headers: {}, body: Buffer.from('var version = "' + liveVersion + '";') };
    }
    if (opts.method === 'HEAD') {
      if (url.includes('NarutoBeta11.43Build300/resource.cfg')) {
        return { statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 01:09:55 GMT' }, body: Buffer.alloc(0) };
      }
      if (has301 && url.includes('NarutoBeta11.43Build301/resource.cfg')) {
        return { statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 09:20:00 GMT' }, body: Buffer.alloc(0) };
      }
      return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
    }
    if (url.includes('NarutoBeta11.42Build302/resource.cfg')) return { statusCode: 200, headers: {}, body: oldCfg };
    if (url.includes('NarutoBeta11.43Build300/resource.cfg')) return { statusCode: 200, headers: {}, body: newCfg300 };
    if (url.includes('NarutoBeta11.43Build301/resource.cfg')) return { statusCode: 200, headers: {}, body: newCfg301 };
    if (url.includes('NarutoBeta11.42Build301/config/operatingActivity/ActivityTimeCFG.xml')) return { statusCode: 200, headers: {}, body: oldActBuf };
    if (url.includes('ActivityTimeCFG.xml')) return { statusCode: 200, headers: {}, body: newActBuf };
    return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
  };

  const notifications = [];
  const svc = new CdnPreviewService({ stateFile, request: mockRequest, now: () => nowMs });
  svc.on('notify', ev => notifications.push(ev));

  // 1) Wednesday login check -> finds 11.43Build300 and emits once
  const r1 = await svc.checkNow({ manual: false, reason: 'wednesday-login' });
  assert.equal(r1.ok, true);
  assert.equal(r1.found, true);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].reason, 'wednesday-login');
  assert.equal(svc.hasUnread(), true);
  assert.equal(r1.snapshot.report.media.loadingImages.length, 1);

  // 2) Duplicate Wednesday login AND subsequent realtime check on same version do NOT re-notify
  await svc.checkNow({ manual: false, reason: 'wednesday-login' });
  await svc.checkNow({ manual: false, reason: 'realtime' });
  assert.equal(notifications.length, 1);

  // 3) Marking read clears unread and persists across restart
  svc.markRead();
  assert.equal(svc.hasUnread(), false);

  // Inject an unsafe URL into cached JSON on disk to confirm reload sanitizer strips it
  const tampered = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  tampered.report.media.loadingImages.push({ name: 'evil.png', imageUrl: 'https://evil.example/a.png' });
  fs.writeFileSync(stateFile, JSON.stringify(tampered));

  const svc2 = new CdnPreviewService({ stateFile, request: mockRequest, now: () => nowMs });
  assert.equal(svc2.hasUnread(), false);
  assert.equal(svc2.snapshot().report.media.loadingImages[1].imageUrl, '');

  // 4) Afternoon revision Build301 triggers a fresh realtime notification, and restarting on the same Wednesday does NOT re-notify via login
  const n2 = [];
  svc2.on('notify', ev => n2.push(ev));
  has301 = true;
  nowMs = Date.parse('2026-12-16T17:30:00+08:00');
  await svc2.checkNow({ manual: false, reason: 'realtime' });
  assert.equal(n2.length, 1);
  assert.equal(n2[0].reason, 'realtime');
  assert.equal(n2[0].aheadVersion, 'NarutoBeta11.43Build301');

  const svcRestart = new CdnPreviewService({ stateFile, request: mockRequest, now: () => nowMs + 60000 });
  const nRestart = [];
  svcRestart.on('notify', ev => nRestart.push(ev));
  await svcRestart.checkNow({ manual: false, reason: 'wednesday-login' });
  assert.equal(nRestart.length, 0);
  svcRestart.stop();

  // 5) Once live catches up to aheadVersion, unread & hasAhead clear automatically
  liveVersion = 'NarutoBeta11.43Build301';
  await svc2.checkNow({ manual: true });
  assert.equal(svc2.isAheadActive(), false);
  assert.equal(svc2.hasUnread(), false);

  // 6) Disabling blocks automatic checks while still permitting explicit manual check
  svc2.setEnabled(false);
  const autoBlocked = await svc2.checkNow({ manual: false, reason: 'realtime' });
  assert.equal(autoBlocked.disabled, true);
  const manualAllowed = await svc2.checkNow({ manual: true });
  assert.equal(manualAllowed.ok, true);
  svc2.stop();
});

test('setEnabled(false) cancels in-flight automatic check cleanly without emitting notify', async () => {
  let resolveReq;
  const svc = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: () => new Promise(resolve => { resolveReq = resolve; })
  });
  let notified = false;
  svc.on('notify', () => { notified = true; });
  const pending = svc.checkNow({ manual: false, reason: 'realtime' });
  assert.equal(svc.checking, true);
  svc.setEnabled(false);
  resolveReq({ statusCode: 200, headers: {}, body: Buffer.from('var version = "NarutoBeta11.42Build302";') });
  const res = await pending;
  assert.equal(res.cancelled, true);
  assert.equal(svc.checking, false);
  assert.equal(notified, false);
});

test('wednesdayCdnPreview setting defaults to true, persists atomically, and is runtime-toggleable', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdn-preview-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(defaults.wednesdayCdnPreview, true);
  assert.equal(reloadSettings.includes('wednesdayCdnPreview'), false);
  const file = path.join(dir, 'settings.json');
  const s = new Settings(file);
  assert.equal(s.get('wednesdayCdnPreview'), true);
  s.set('wednesdayCdnPreview', false);
  assert.equal(new Settings(file).get('wednesdayCdnPreview'), false);
});

test('streaming zlib inflate enforces output byte cap without falling back to binary text', async () => {
  const plain = '<root>hello</root>';
  const zipped = zlib.deflateSync(Buffer.from(plain, 'utf8'));
  assert.equal(await decodeMaybeZlibText(zipped, 1024), plain);
  assert.equal(await decodeMaybeZlibText(Buffer.from(plain, 'utf8'), 1024), plain);

  const bomb = zlib.deflateSync(Buffer.alloc(4096, 'A'));
  await assert.rejects(() => decodeMaybeZlibText(bomb, 512), /安全上限/);
});

test('parseResourceCfg rejects oversized LZMA dictSize and malformed AMF3 payloads', () => {
  // Valid propsByte (93) and small output size (64), but huge dictSize (64 MiB > 32 MiB cap)
  const hugeDict = Buffer.alloc(16);
  hugeDict[0] = 93;
  hugeDict.writeUInt32LE(64 * 1024 * 1024, 1);
  hugeDict.writeUInt32LE(64, 5);
  assert.throws(() => parseResourceCfg(hugeDict), /字典超出安全上限/);

  const compressAmf = amfBuf => {
    const hdr = Buffer.alloc(4);
    hdr.writeUInt32BE(amfBuf.length, 0);
    const pad = amfBuf.length < 4 ? Buffer.alloc(4 - amfBuf.length) : Buffer.alloc(0);
    return Buffer.from(lzma.compressFile(Buffer.concat([hdr, amfBuf, pad])));
  };
  // Out-of-bounds objRef in Dictionary (marker 0x11, ref 0x00 -> index 0 when objRefs is empty)
  assert.throws(() => parseResourceCfg(compressAmf(Buffer.from([0x11, 0x00]))), /对象引用越界/);
  // Unknown AMF3 marker
  assert.throws(() => parseResourceCfg(compressAmf(Buffer.from([0x7f]))), /不支持的 AMF3 类型标记/);
  // Externalizable object flag (marker 0x0a, ref = 0b0111 = 7 -> inline obj, inline trait, externalizable=1)
  assert.throws(() => parseResourceCfg(compressAmf(Buffer.from([0x0a, 0x07]))), /Externalizable/);
});

test('rich text preserves numeric comparisons & hex entities; template XML handles single quotes and non-self-closing tags', () => {
  assert.equal(
    cleanGameRichText('<![CDATA[<font color="#ff0">生命&lt;30%且伤害&gt;20%&#x21;</font><br/>换行]]>'),
    '生命<30%且伤害>20%!\n换行'
  );
  const tpl = parseTemplateActivityIds(
    "<root><activity id='901' config='config/a.xml' asset='assets/a.jpg'><child/></activity></root>"
  );
  assert.equal(tpl['901'].config, 'config/a.xml');
  assert.equal(tpl['901'].asset, 'assets/a.jpg');
});

test('partial old XML fetch failure aborts cleanly without fabricating fake diffs or notifying', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdn-preview-partial-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'cdn-preview.json');

  const oldCfg = buildTestResourceCfg({ 'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.42Build301' });
  const newCfg = buildTestResourceCfg({ 'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.43Build300' });
  const newActBuf = zlib.deflateSync(Buffer.from('<root><row><id>1</id><name>旧活动</name><beginTime>1797454800</beginTime><endTime>1798041599</endTime></row></root>'));

  const notifications = [];
  const svc = new CdnPreviewService({
    stateFile,
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: async (url, opts) => {
      if (url.startsWith('https://game.huoying.qq.com/version.js')) {
        return { statusCode: 200, headers: {}, body: Buffer.from('var version = "NarutoBeta11.42Build302";') };
      }
      if (opts.method === 'HEAD' && url.includes('NarutoBeta11.43Build300/resource.cfg')) {
        return { statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 02:00:00 GMT' }, body: Buffer.alloc(0) };
      }
      if (opts.method === 'HEAD') return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
      if (url.includes('NarutoBeta11.42Build302/resource.cfg')) return { statusCode: 200, headers: {}, body: oldCfg };
      if (url.includes('NarutoBeta11.43Build300/resource.cfg')) return { statusCode: 200, headers: {}, body: newCfg };
      if (url.includes('NarutoBeta11.42Build301/config/operatingActivity/ActivityTimeCFG.xml')) {
        return { statusCode: 502, headers: {}, body: Buffer.alloc(0) };
      }
      if (url.includes('ActivityTimeCFG.xml')) return { statusCode: 200, headers: {}, body: newActBuf };
      return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
    }
  });
  svc.on('notify', ev => notifications.push(ev));

  const res = await svc.checkNow({ manual: false, reason: 'realtime' });
  assert.equal(res.ok, false);
  assert.equal(notifications.length, 0);
  assert.equal(svc.snapshot().report, null);
});

test('probe resilience: retains Build300 on Build301 network error, finds Build301 if Build300 skipped, and clears unread when live surpasses ahead', async () => {
  assert.ok(compareGameVersion('NarutoBeta11.43Build300', 'NarutoBeta11.43Build301') < 0);
  assert.ok(compareGameVersion('NarutoBeta11.44Build300', 'NarutoBeta11.43Build301') > 0);

  // Case A: Build300 exists, Build301 throws transient error -> keeps Build300
  const svcA = new CdnPreviewService({
    request: async url => {
      if (url.includes('NarutoBeta11.43Build300/resource.cfg')) {
        return { statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 02:00:00 GMT' }, body: Buffer.alloc(0) };
      }
      if (url.includes('NarutoBeta11.43Build301/resource.cfg')) throw new Error('ECONNRESET');
      return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
    }
  });
  const hitA = await svcA._probeAheadBuild('NarutoBeta11.42Build302');
  assert.equal(hitA?.version, 'NarutoBeta11.43Build300');

  // Case B: Build300 is 404, Build301 exists -> still discovers Build301
  const svcB = new CdnPreviewService({
    request: async url => {
      if (url.includes('NarutoBeta11.43Build301/resource.cfg')) {
        return { statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 02:10:00 GMT' }, body: Buffer.alloc(0) };
      }
      return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
    }
  });
  const hitB = await svcB._probeAheadBuild('NarutoBeta11.42Build302');
  assert.equal(hitB?.version, 'NarutoBeta11.43Build301');

  // Case C: live advances past cached aheadVersion (11.43Build301 > 11.43Build300) -> unread & hasAhead clear
  svcA.state.report = { aheadVersion: 'NarutoBeta11.43Build300', uploadedAtRaw: 't1' };
  svcA.state.liveVersion = 'NarutoBeta11.42Build302';
  assert.equal(svcA.isAheadActive(), true);
  assert.equal(svcA.hasUnread(), true);
  svcA.state.liveVersion = 'NarutoBeta11.43Build301';
  assert.equal(svcA.isAheadActive(), false);
  assert.equal(svcA.hasUnread(), false);
});

test('cancellation ignores in-flight rejection after stop/disable and concurrent checkNow returns busy', async () => {
  let rejectReq;
  let destroyed = false;
  const svc = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: (_url, opts) => new Promise((_resolve, reject) => {
      rejectReq = reject;
      opts.onRequest?.({ destroy: () => { destroyed = true; reject(new Error('aborted')); } });
    })
  });
  const p1 = svc.checkNow({ manual: false, reason: 'realtime' });
  const p2 = await svc.checkNow({ manual: true });
  assert.equal(p2.busy, true);
  svc.setEnabled(false);
  assert.equal(destroyed, true);
  rejectReq(new Error('aborted'));
  const r1 = await p1;
  assert.equal(r1.cancelled, true);
  assert.equal(svc.snapshot().lastError, '');
  assert.equal(svc.checking, false);
});

test('corrupted cached sub-structures are sanitized cleanly on reload', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdn-preview-corrupt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'cdn-preview.json');
  fs.writeFileSync(stateFile, JSON.stringify({
    liveVersion: 'NarutoBeta11.42Build302',
    report: {
      aheadVersion: 'NarutoBeta11.43Build300',
      activities: [null, { id: '1', name: '活动A' }],
      newNinjas: [null, { id: '100', skills: [null, { id: '2', iconUrl: 'javascript:alert(1)' }] }],
      skillChanges: { modifiedSkills: [null, { id: '3', name: '旧技', changes: 'not-array' }], keywordChanges: [null] },
      items: [null, { id: '5', name: '道具', iconUrl: 'http://res.huoying.qq.com/x.png' }]
    }
  }));
  const svc = new CdnPreviewService({ stateFile });
  const snap = svc.snapshot();
  assert.equal(snap.report.activities.length, 1);
  assert.equal(snap.report.newNinjas.length, 1);
  assert.equal(snap.report.newNinjas[0].skills[0].iconUrl, '');
  assert.deepEqual(snap.report.skillChanges.modifiedSkills[0].changes, []);
  assert.equal(snap.report.items[0].iconUrl, '');
  assert.ok(snap.summaryText.includes('1 项活动档期'));
});

test('required XML validation rejects missing manifest baseline, unparseable 200 HTML, and failed newSkillXml when ninja changed', async () => {
  const versionBody = Buffer.from('var version = "NarutoBeta11.42Build302";');
  const validActBuf = zlib.deflateSync(Buffer.from('<root><row><id>1</id><name>活动</name><beginTime>1797454800</beginTime><endTime>1798041599</endTime></row></root>'));

  // A) oldVmap missing ActivityTimeCFG.xml while newVmap has it -> abort
  const oldMissingCfg = buildTestResourceCfg({ 'assets/loading/old.jpg': 'NarutoBeta11.42Build301' });
  const newActCfg = buildTestResourceCfg({ 'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.43Build300' });
  const svcA = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: async (url, opts) => {
      if (url.startsWith('https://game.huoying.qq.com/version.js')) return { statusCode: 200, headers: {}, body: versionBody };
      if (opts.method === 'HEAD' && url.includes('11.43Build300')) return { statusCode: 200, headers: {}, body: Buffer.alloc(0) };
      if (opts.method === 'HEAD') return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
      if (url.includes('11.42Build302/resource.cfg')) return { statusCode: 200, headers: {}, body: oldMissingCfg };
      if (url.includes('11.43Build300/resource.cfg')) return { statusCode: 200, headers: {}, body: newActCfg };
      return { statusCode: 200, headers: {}, body: validActBuf };
    }
  });
  const resA = await svcA.checkNow({ manual: true });
  assert.equal(resA.ok, false);
  assert.match(resA.error, /缺少必需配置/);

  // B) old ActivityTimeCFG.xml returns HTTP 200 HTML error page (0 parsed rows) -> abort
  const oldActCfg = buildTestResourceCfg({ 'config/operatingActivity/ActivityTimeCFG.xml': 'NarutoBeta11.42Build301' });
  const svcB = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: async (url, opts) => {
      if (url.startsWith('https://game.huoying.qq.com/version.js')) return { statusCode: 200, headers: {}, body: versionBody };
      if (opts.method === 'HEAD' && url.includes('11.43Build300')) return { statusCode: 200, headers: {}, body: Buffer.alloc(0) };
      if (opts.method === 'HEAD') return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
      if (url.includes('11.42Build302/resource.cfg')) return { statusCode: 200, headers: {}, body: oldActCfg };
      if (url.includes('11.43Build300/resource.cfg')) return { statusCode: 200, headers: {}, body: newActCfg };
      if (url.includes('11.42Build301')) return { statusCode: 200, headers: {}, body: Buffer.from('<html>502 Bad Gateway</html>') };
      return { statusCode: 200, headers: {}, body: validActBuf };
    }
  });
  const resB = await svcB.checkNow({ manual: true });
  assert.equal(resB.ok, false);
  assert.match(resB.error, /为空表/);

  // C) ninjaChanged=true, skillChanged=false, but newSkillXml fails -> abort instead of caching skill-less ninja
  const oldNinjaCfg = buildTestResourceCfg({
    'config/user/NinjaInfoCFG.xml': 'NarutoBeta11.42Build301',
    'config/skill/SkillCFG.xml': 'NarutoBeta11.42Build301'
  });
  const newNinjaCfg = buildTestResourceCfg({
    'config/user/NinjaInfoCFG.xml': 'NarutoBeta11.43Build300',
    'config/skill/SkillCFG.xml': 'NarutoBeta11.42Build301'
  });
  const ninjaRow = Buffer.from('<root><row><id>11050001</id><name>老忍</name><type>0</type></row></root>');
  const svcC = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: async (url, opts) => {
      if (url.startsWith('https://game.huoying.qq.com/version.js')) return { statusCode: 200, headers: {}, body: versionBody };
      if (opts.method === 'HEAD' && url.includes('11.43Build300')) return { statusCode: 200, headers: {}, body: Buffer.alloc(0) };
      if (opts.method === 'HEAD') return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
      if (url.includes('11.42Build302/resource.cfg')) return { statusCode: 200, headers: {}, body: oldNinjaCfg };
      if (url.includes('11.43Build300/resource.cfg')) return { statusCode: 200, headers: {}, body: newNinjaCfg };
      if (url.includes('NinjaInfoCFG.xml')) return { statusCode: 200, headers: {}, body: ninjaRow };
      if (url.includes('SkillCFG.xml')) return { statusCode: 500, headers: {}, body: Buffer.alloc(0) };
      return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
    }
  });
  const resC = await svcC.checkNow({ manual: true });
  assert.equal(resC.ok, false);
  assert.equal(svcC.snapshot().report, null);
});

test('updated existing-path media assets are included, probe finds builds beyond 315, and passive live observation / expiry clear stale unread', async () => {
  const versionBody = Buffer.from('var version = "NarutoBeta11.42Build302";');
  const oldCfg = buildTestResourceCfg({
    'assets/loading/banner.jpg': 'NarutoBeta11.42Build300',
    'assets/operatingActivity/poster/p1.png': 'NarutoBeta11.42Build300'
  });
  const newCfg = buildTestResourceCfg({
    'assets/loading/banner.jpg': 'NarutoBeta11.43Build318',
    'assets/operatingActivity/poster/p1.png': 'NarutoBeta11.43Build318'
  });
  let nowMs = Date.parse('2026-12-16T10:00:00+08:00');
  const svc = new CdnPreviewService({
    now: () => nowMs,
    request: async (url, opts) => {
      if (url.startsWith('https://game.huoying.qq.com/version.js')) return { statusCode: 200, headers: {}, body: versionBody };
      if (opts.method === 'HEAD') {
        const m = /NarutoBeta11\.43Build(\d+)\//.exec(url);
        const b = m ? Number(m[1]) : 0;
        // Hits on 300, 303, 306, 309, 312, 315, 318 (2 missing between each -> tests dynamic extension + 3-miss tolerance)
        if (b >= 300 && b <= 318 && (b - 300) % 3 === 0) {
          return { statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 02:00:00 GMT' }, body: Buffer.alloc(0) };
        }
        return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
      }
      if (url.includes('11.42Build302/resource.cfg')) return { statusCode: 200, headers: {}, body: oldCfg };
      if (url.includes('11.43Build318/resource.cfg')) return { statusCode: 200, headers: {}, body: newCfg };
      return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
    }
  });
  const res = await svc.checkNow({ manual: true });
  assert.equal(res.ok, true);
  assert.equal(res.snapshot.report.aheadVersion, 'NarutoBeta11.43Build318');
  assert.equal(res.snapshot.report.media.loadingImages.length, 1);
  assert.equal(res.snapshot.report.media.posters.length, 1);
  assert.equal(svc.hasUnread(), true);

  // Expiry check: Friday afternoon (> 30h after Wednesday detection, non-Wednesday) auto-expires without network
  nowMs = Date.parse('2026-12-18T14:00:00+08:00');
  assert.equal(svc.isAheadActive(), false);
  assert.equal(svc.hasUnread(), false);

  // Back on Thursday morning (24h elapsed, still before 30h expiry): passive observeLiveVersion clears immediately
  nowMs = Date.parse('2026-12-17T10:00:00+08:00');
  assert.equal(svc.isAheadActive(), true);
  assert.equal(svc.observeLiveVersion('NarutoBeta11.43Build318'), true);
  assert.equal(svc.isAheadActive(), false);
  assert.equal(svc.hasUnread(), false);
});

test('disabling mid-manual-check and mid-poster-loop cancels immediately without recording lastError or continuing downloads', async () => {
  const versionBody = Buffer.from('var version = "NarutoBeta11.42Build302";');
  const oldCfg = buildTestResourceCfg({
    'config/operatingActivity/templateActivityResConfig.xml': 'NarutoBeta11.42Build300',
    'config/user/NinjaInfoCFG.xml': 'NarutoBeta11.42Build300'
  });
  const newCfg = buildTestResourceCfg({
    'config/operatingActivity/templateActivityResConfig.xml': 'NarutoBeta11.43Build300',
    'config/operatingActivity/poster_1.xml': 'NarutoBeta11.43Build300',
    'config/operatingActivity/poster_2.xml': 'NarutoBeta11.43Build300',
    'config/user/NinjaInfoCFG.xml': 'NarutoBeta11.43Build300'
  });
  const oldTpl = Buffer.from('<root><activity id="100" config="config/old.xml"/></root>');
  const newTpl = Buffer.from('<root><activity id="100" config="config/old.xml"/><activity id="101" config="config/operatingActivity/poster_1.xml"/><activity id="102" config="config/operatingActivity/poster_2.xml"/></root>');

  const requested = [];
  const svc = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: (url, opts) => {
      requested.push(url);
      if (url.startsWith('https://game.huoying.qq.com/version.js')) return Promise.resolve({ statusCode: 200, headers: {}, body: versionBody });
      if (opts.method === 'HEAD' && url.includes('11.43Build300')) return Promise.resolve({ statusCode: 200, headers: {}, body: Buffer.alloc(0) });
      if (opts.method === 'HEAD') return Promise.resolve({ statusCode: 404, headers: {}, body: Buffer.alloc(0) });
      if (url.includes('11.42Build302/resource.cfg')) return Promise.resolve({ statusCode: 200, headers: {}, body: oldCfg });
      if (url.includes('11.43Build300/resource.cfg')) return Promise.resolve({ statusCode: 200, headers: {}, body: newCfg });
      if (url.includes('11.42Build300/config/operatingActivity/templateActivityResConfig.xml')) return Promise.resolve({ statusCode: 200, headers: {}, body: oldTpl });
      if (url.includes('11.43Build300/config/operatingActivity/templateActivityResConfig.xml')) return Promise.resolve({ statusCode: 200, headers: {}, body: newTpl });
      if (url.includes('poster_1.xml')) {
        return new Promise((_resolve, reject) => {
          opts.onRequest?.({ destroy: () => reject(new Error('aborted')) });
          setImmediate(() => svc.setEnabled(false));
        });
      }
      return Promise.resolve({ statusCode: 404, headers: {}, body: Buffer.alloc(0) });
    }
  });

  const res = await svc.checkNow({ manual: true });
  assert.equal(res.cancelled, true);
  assert.equal(svc.snapshot().lastError, '');
  assert.equal(requested.some(u => u.includes('poster_2.xml')), false);
  assert.equal(requested.some(u => u.includes('NinjaInfoCFG.xml')), false);
});

test('stale delayed version.js response never reverts a newer passively observed liveVersion', async () => {
  let resolveVer;
  const probedUrls = [];
  const svc = new CdnPreviewService({
    now: () => Date.parse('2026-12-17T10:00:00+08:00'),
    request: (url, opts) => {
      if (url.startsWith('https://game.huoying.qq.com/version.js')) {
        return new Promise(resolve => { resolveVer = resolve; });
      }
      if (opts.method === 'HEAD') {
        probedUrls.push(url);
        if (url.includes('NarutoBeta11.43Build300/resource.cfg')) {
          return Promise.resolve({ statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 02:00:00 GMT' }, body: Buffer.alloc(0) });
        }
        return Promise.resolve({ statusCode: 404, headers: {}, body: Buffer.alloc(0) });
      }
      return Promise.resolve({ statusCode: 404, headers: {}, body: Buffer.alloc(0) });
    }
  });
  svc.state.liveVersion = 'NarutoBeta11.42Build302';
  svc.state.report = {
    liveVersion: 'NarutoBeta11.42Build302',
    aheadVersion: 'NarutoBeta11.43Build300',
    uploadedAtRaw: 'Wed, 16 Dec 2026 02:00:00 GMT',
    detectedAt: Date.parse('2026-12-16T10:00:00+08:00')
  };

  const pending = svc.checkNow({ manual: true });
  // While version.js is in-flight, game tab loads 11.43Build300
  assert.equal(svc.observeLiveVersion('NarutoBeta11.43Build300'), true);
  assert.equal(svc.snapshot().hasAhead, false);

  // Delayed version.js arrives with older 11.42Build302
  resolveVer({ statusCode: 200, headers: {}, body: Buffer.from('var version = "NarutoBeta11.42Build302";') });
  const res = await pending;
  assert.equal(res.ok, true);
  assert.equal(res.found, false);
  assert.equal(svc.snapshot().liveVersion, 'NarutoBeta11.43Build300');
  assert.equal(svc.snapshot().hasAhead, false);
  assert.equal(svc.snapshot().unread, false);
  // Probing must target 11.44+ / 11.43Build301+, never re-probe 11.43Build300
  assert.equal(probedUrls.some(u => u.includes('11.43Build300')), false);
});

test('a partial check never replaces a newer read report or notifies again', async () => {
  let fail = false;
  const manifest = buildTestResourceCfg({ 'assets/loading/test.png': 'NarutoBeta11.42Build302' });
  const svc = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: async (url, opts) => {
      if (url.includes('version.js')) return { statusCode: 200, body: Buffer.from('var version = "NarutoBeta11.42Build302";') };
      if (opts.method !== 'HEAD') return { statusCode: 200, body: manifest };
      if (fail && url.includes('11.43Build301/')) throw new Error('ECONNRESET');
      return { statusCode: /11\.43Build30[01]\//.test(url) ? 200 : 404, headers: {} };
    }
  });
  const notices = [];
  svc.on('notify', event => notices.push(event.aheadVersion));
  const first = await svc.checkNow();
  assert.equal(first.snapshot.report.aheadVersion, 'NarutoBeta11.43Build301');
  svc.markRead();
  fail = true;
  const partial = await svc.checkNow();
  assert.equal(partial.snapshot.report, first.snapshot.report);
  assert.equal(partial.snapshot.unread, false);
  fail = false;
  assert.equal((await svc.checkNow()).freshlyParsed, false);
  assert.deepEqual(notices, ['NarutoBeta11.43Build301']);
});

function posterService(failFirst = false) {
  const versionBody = Buffer.from('var version = "NarutoBeta11.42Build302";');
  const oldCfg = buildTestResourceCfg({
    'config/operatingActivity/templateActivityResConfig.xml': 'NarutoBeta11.42Build300',
    'config/operatingActivity/poster_1.xml': 'NarutoBeta11.42Build300',
    'assets/operatingActivity/poster/p1.png': 'NarutoBeta11.42Build300',
    'assets/operatingActivity/poster/p2.png': 'NarutoBeta11.42Build300'
  });
  const newCfg = buildTestResourceCfg({
    'config/operatingActivity/templateActivityResConfig.xml': 'NarutoBeta11.42Build300',
    'config/operatingActivity/poster_1.xml': 'NarutoBeta11.43Build300',
    'assets/operatingActivity/poster/p1.png': 'NarutoBeta11.42Build300',
    'assets/operatingActivity/poster/p2.png': 'NarutoBeta11.42Build300'
  });
  const tplXml = Buffer.from('<root><activity id="501" config="config/operatingActivity/poster_1.xml"/></root>');
  const newPosterXml = Buffer.from('<root><component type="Image" url="assets/operatingActivity/poster/p2.png" label="限时返场"/></root>');

  const svc = new CdnPreviewService({
    now: () => Date.parse('2026-12-16T10:00:00+08:00'),
    request: async (url, opts) => {
      if (url.startsWith('https://game.huoying.qq.com/version.js')) return { statusCode: 200, headers: {}, body: versionBody };
      if (opts.method === 'HEAD' && url.includes('NarutoBeta11.43Build300/resource.cfg')) {
        return { statusCode: 200, headers: { 'last-modified': 'Wed, 16 Dec 2026 02:00:00 GMT' }, body: Buffer.alloc(0) };
      }
      if (opts.method === 'HEAD') return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
      if (url.includes('NarutoBeta11.42Build302/resource.cfg')) return { statusCode: 200, headers: {}, body: oldCfg };
      if (url.includes('NarutoBeta11.43Build300/resource.cfg')) return { statusCode: 200, headers: {}, body: newCfg };
      if (url.includes('templateActivityResConfig.xml')) return { statusCode: 200, headers: {}, body: tplXml };
      if (url.includes('NarutoBeta11.43Build300/config/operatingActivity/poster_1.xml')) {
        if (failFirst) {
          failFirst = false;
          return { statusCode: 503, headers: {}, body: Buffer.alloc(0) };
        }
        return { statusCode: 200, headers: {}, body: newPosterXml };
      }
      return { statusCode: 404, headers: {}, body: Buffer.alloc(0) };
    }
  });

  return svc;
}

test('a failed poster download is retried even with unchanged version and Last-Modified', async () => {
  const svc = posterService(true);
  const failed = await svc.checkNow();
  assert.equal(failed.ok, false);
  assert.match(failed.error, /503/);
  assert.equal(failed.snapshot.report, null);
  const retry = await svc.checkNow({ manual: true });
  assert.equal(retry.freshlyParsed, true);
  assert.equal(retry.snapshot.report.media.posters.length, 1);
});

test('poster config tag change is detected even when templateActivityResConfig.xml and image tags are unchanged', async () => {
  const svc = posterService();
  const res = await svc.checkNow({ manual: true });
  assert.equal(res.ok, true);
  assert.equal(res.snapshot.report.media.posters.length, 1);
  assert.equal(res.snapshot.report.media.posters[0].activityId, '501');
  assert.equal(res.snapshot.report.media.posters[0].ctaLabel, '限时返场');
  assert.equal(
    res.snapshot.report.media.posters[0].imageUrl,
    'https://res.huoying.qq.com/NarutoBeta11.42Build300/assets/operatingActivity/poster/p2.png'
  );
});
