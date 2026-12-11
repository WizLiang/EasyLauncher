'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_CREDENTIAL_TTL,
  normalizeUin,
  gameLocation,
  isSelection,
  isQQGameHall,
  captureTicket,
  sharedTicket,
  applyTicket
} = require('../app/src/main/credentials');
const { Accounts } = require('../app/src/main/accounts');
const { Vault } = require('../app/src/main/vault');
const { listQqPartitions, clearSessionAuthCookies, clearRestoredGameCookies } = require('../app/src/main/game-partitions');

const DAY = 24 * 60 * 60;

function createMemoryVault(initialValue = { format: 4, accounts: [], passwords: {}, qqLogins: {}, groups: [{ id: 'default', name: '默认分组' }] }) {
  let state = JSON.parse(JSON.stringify(initialValue));
  return {
    read() {
      return JSON.parse(JSON.stringify(state));
    },
    write(next) {
      state = JSON.parse(JSON.stringify(next));
    },
    backup() {}
  };
}

function buildOfficial7DayTicket(qq, zone, baseTime, tokenSuffix = '1') {
  const sevenDaysLater = baseTime + 7 * DAY;
  return captureTicket(
    `https://game.huoying.qq.com/main.html?sFrom=qqgame&sServerID=${zone}&iUseQQConnect=1`,
    qq,
    [
      { name: 'skey', value: '@skey_' + tokenSuffix, domain: '.huoying.qq.com' },
      { name: 'uin', value: 'o0' + qq.padStart(10, '0'), domain: '.qq.com', expirationDate: sevenDaysLater },
      { name: 'openid', value: 'OPENID_' + tokenSuffix, domain: '.huoying.qq.com', expirationDate: sevenDaysLater },
      { name: 'access_token', value: 'TOKEN_' + tokenSuffix, domain: '.huoying.qq.com', expirationDate: sevenDaysLater }
    ]
  );
}

test('MAX_CREDENTIAL_TTL is strictly 5 days (432000 seconds)', () => {
  assert.equal(MAX_CREDENTIAL_TTL, 5 * DAY);
});

test('normalizeUin strips leading o and zeros for valid QQ numbers', () => {
  assert.equal(normalizeUin('o01749460483'), '1749460483');
  assert.equal(normalizeUin(' 0012345 '), '12345');
  assert.equal(normalizeUin('1234'), '');
  assert.equal(normalizeUin('abc'), '');
});

test('URL validators recognize official selection, QQ Game Hall, and game main URLs', () => {
  const loc = gameLocation('https://game.huoying.qq.com/main.html?sFrom=qqgame&sServerID=128');
  assert.ok(loc);
  assert.equal(loc.zone, '128');
  assert.equal(gameLocation('http://game.huoying.qq.com/main.html?sServerID=128'), null);

  assert.equal(isSelection('https://huoying.qq.com/server/website/'), true);
  assert.equal(isSelection('https://huoying.qq.com/webgame_login/qqgame/index.html'), true);
  assert.equal(isSelection('https://evil.example.com/server/website/'), false);

  assert.equal(isQQGameHall('https://minigame.qq.com/plat/social_hall/app_frame/?appid=10190'), true);
  assert.equal(isQQGameHall('https://minigame.qq.com/plat/social_hall/app_frame/?appid=99999'), false);
});

test('Accounts caps 7-day official credentials to 5 days, prevents renewal with same token, and physically purges on expiry', () => {
  let currentNow = 1_800_000_000;
  const purgedHistory = [];
  const vault = createMemoryVault();
  const accounts = new Accounts(vault, () => false, {
    now: () => currentNow,
    onPurge: qqs => purgedHistory.push(...qqs)
  });

  const created = accounts.save({ qq: '123456789', zoneId: '10', zoneName: '木叶十区', windowName: '主号' });
  assert.equal(created.loginStatus, 'missing');

  // 1. 首次登录：腾讯签发 7 天 Cookie，但本地保留上限封顶在 5 天
  const ticket1 = buildOfficial7DayTicket('123456789', '10', currentNow, 'A');
  assert.ok(sharedTicket(ticket1, '10'));
  assert.equal(accounts.rememberLogin('123456789', '10', '木叶十区', ticket1), true);

  const expectedDeadline = currentNow + 5 * DAY;
  assert.equal(accounts.pick(created.id).loginSaved, true);
  assert.equal(accounts.pick(created.id).loginExpiresAt, expectedDeadline);
  assert.equal(accounts.nextLoginExpiry(), expectedDeadline);

  // 2. 第 3 天用同一套已保存凭证进服或进新服：绝不能顺延 savedAt 绕过 5 天上限
  currentNow += 3 * DAY;
  assert.equal(accounts.rememberLogin('123456789', '10', '木叶十区', ticket1), true);
  assert.equal(accounts.pick(created.id).loginExpiresAt, expectedDeadline);

  // 3. 满 5 天整：自动从加密 vault 物理删除 qqLogins 并触发分区清理回调
  currentNow = expectedDeadline;
  const cardAfter5Days = accounts.pick(created.id);
  assert.equal(cardAfter5Days.loginSaved, false);
  assert.equal(cardAfter5Days.loginStatus, 'missing');
  assert.deepEqual(vault.read().qqLogins, {});
  assert.deepEqual(purgedHistory, ['123456789']);

  // 4. 残留标签页若试图再次回写已被清除的旧 token，必须拒绝保存
  assert.equal(accounts.rememberLogin('123456789', '10', '木叶十区', ticket1), false);
  assert.equal(accounts.pick(created.id).loginSaved, false);

  // 5. 用户重新扫码/登录拿到全新 token，才重新开启新的 5 天周期
  const ticket2 = buildOfficial7DayTicket('123456789', '10', currentNow, 'B');
  assert.equal(accounts.rememberLogin('123456789', '10', '木叶十区', ticket2), true);
  assert.equal(accounts.pick(created.id).loginSaved, true);
  assert.equal(accounts.pick(created.id).loginExpiresAt, currentNow + 5 * DAY);
});

test('applyTicket caps injected persistent cookie expirationDate to 5-day deadline and refuses expired tickets', async () => {
  const baseTime = 1_800_000_000;
  const raw = sharedTicket(buildOfficial7DayTicket('123456789', '10', baseTime, 'CAP'), '10');
  const savedTicket = { ...raw, savedAt: baseTime, revision: 'rev1' };

  const writtenCookies = [];
  const mockSession = {
    cookies: {
      async set(details) {
        writtenCookies.push(details);
      }
    }
  };

  const ok = await applyTicket(mockSession, savedTicket, '123456789', baseTime + DAY);
  assert.equal(ok, true);
  const persistent = writtenCookies.filter(c => c.expirationDate !== undefined);
  assert.ok(persistent.length > 0);
  for (const cookie of persistent) {
    assert.ok(cookie.expirationDate <= baseTime + 5 * DAY);
  }

  // 满 5 天后拒绝注入任何 Cookie
  writtenCookies.length = 0;
  const expiredOk = await applyTicket(mockSession, savedTicket, '123456789', baseTime + 5 * DAY);
  assert.equal(expiredOk, false);
  assert.equal(writtenCookies.length, 0);
});

test('Startup purges already-expired logins and stamps legacy logins without savedAt', () => {
  const now = 1_800_500_000;
  const expiredRaw = sharedTicket(buildOfficial7DayTicket('11111111', '1', now - 6 * DAY, 'OLD'), '1');
  const legacyRaw = sharedTicket(buildOfficial7DayTicket('22222222', '2', now - DAY, 'LEG'), '2');

  const vault = createMemoryVault({
    format: 4,
    accounts: [
      { id: 'c1', qq: '11111111', zoneId: '1', lastZoneId: '1', zoneName: '一区', groupId: 'default' },
      { id: 'c2', qq: '22222222', zoneId: '2', lastZoneId: '2', zoneName: '二区', groupId: 'default' }
    ],
    passwords: {},
    qqLogins: {
      '11111111': { ...expiredRaw, savedAt: now - 6 * DAY, revision: 'r1' },
      '22222222': { ...legacyRaw, revision: 'r2' }
    },
    groups: [{ id: 'default', name: '默认分组' }]
  });

  const accounts = new Accounts(vault, () => false, { now: () => now });
  assert.deepEqual(accounts.initialPurgedQQs, ['11111111']);
  assert.equal(accounts.loginFor('11111111'), undefined);
  assert.equal(vault.read().qqLogins['11111111'], undefined);

  const migratedLegacy = accounts.loginFor('22222222');
  assert.ok(migratedLegacy);
  assert.equal(migratedLegacy.savedAt, now);
  assert.ok(accounts.pick('c2').loginExpiresAt <= now + 5 * DAY);
});

test('listQqPartitions and clearSessionAuthCookies clean target QQ partitions without touching other QQs', async () => {
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-partitions-test-'));
  try {
    const partitionsDir = path.join(tempProfile, 'Partitions');
    fs.mkdirSync(path.join(partitionsDir, 'qq-123456789-zone-10'), { recursive: true });
    fs.mkdirSync(path.join(partitionsDir, 'qq-123456789-zone-99'), { recursive: true });
    fs.mkdirSync(path.join(partitionsDir, 'qq-987654321-zone-10'), { recursive: true });

    const found = await listQqPartitions(tempProfile, '123456789', ['10', '20']);
    assert.deepEqual(
      found.sort(),
      [
        'persist:qq-123456789-zone-10',
        'persist:qq-123456789-zone-20',
        'persist:qq-123456789-zone-99'
      ]
    );

    let clearedStorages = null;
    let flushed = false;
    await clearSessionAuthCookies({
      async clearStorageData(opts) { clearedStorages = opts; },
      cookies: { async flushStore() { flushed = true; } }
    });
    assert.deepEqual(clearedStorages, { storages: ['cookies'] });
    assert.equal(flushed, true);
  } finally {
    fs.rmSync(tempProfile, { recursive: true, force: true });
  }
});

test('Multi-tab cross-session A -> B -> A retains session A original savedAt and stores only hashed fingerprints', () => {
  const t0 = 1_800_000_000;
  let currentNow = t0;
  const vault = createMemoryVault();
  const accounts = new Accounts(vault, () => false, { now: () => currentNow });
  const card = accounts.save({ qq: '123456789', zoneId: '10', zoneName: '十区' });

  const sessionA = buildOfficial7DayTicket('123456789', '10', t0, 'SECRET_SESSION_A');
  assert.equal(accounts.rememberLogin('123456789', '10', '十区', sessionA), true);
  assert.equal(accounts.pick(card.id).loginExpiresAt, t0 + 5 * DAY);

  // 第 3 天在另一个标签登录新会话 B，获得新的 5 天期限
  currentNow = t0 + 3 * DAY;
  const sessionB = buildOfficial7DayTicket('123456789', '10', currentNow, 'SECRET_SESSION_B');
  assert.equal(accounts.rememberLogin('123456789', '10', '十区', sessionB), true);
  assert.equal(accounts.pick(card.id).loginExpiresAt, t0 + 8 * DAY);

  // 第 4 天仍未关闭的旧标签再次捕获会话 A：必须沿用 A 在第 0 天的原始期限 (t0 + 5d)，不得延长到第 7 天
  currentNow = t0 + 4 * DAY;
  assert.equal(accounts.rememberLogin('123456789', '10', '十区', sessionA), true);
  assert.equal(accounts.pick(card.id).loginExpiresAt, t0 + 5 * DAY);

  // 清除后内存中仅保留哈希指纹，不含任何明文 token 或 skey
  accounts.clearLogin(card.id, '10');
  const serializedHistory = JSON.stringify([...accounts.sessionHistory.entries()].map(([qq, m]) => [qq, [...m.entries()]]));
  assert.equal(serializedHistory.includes('SECRET_SESSION_A'), false);
  assert.equal(serializedHistory.includes('SECRET_SESSION_B'), false);
});

test('Pending partition clears survive restarts and protect only the freshly authenticated partition', () => {
  let currentNow = 1_800_000_000;
  const savedLogins = [];
  const vault = createMemoryVault();
  const accounts = new Accounts(vault, () => false, {
    now: () => currentNow,
    onLoginSaved: qq => savedLogins.push(qq)
  });

  const card = accounts.save({ qq: '123456789', zoneId: '10', zoneName: '十区' });
  const ticket1 = buildOfficial7DayTicket('123456789', '10', currentNow, 'DURABLE_1');
  accounts.rememberLogin('123456789', '10', '十区', ticket1);
  assert.deepEqual(savedLogins, ['123456789']);
  assert.deepEqual(accounts.pendingClears, []);

  // 满 5 天自动清除后，pendingClears 原子写入 vault（假设此时标签仍打开、尚未完成 Cookie 清理）
  currentNow += 5 * DAY;
  accounts.purgeExpiredLogins();
  assert.deepEqual(accounts.pendingClears, ['123456789']);
  assert.deepEqual(vault.read().pendingClears, ['123456789']);

  // 模拟进程重启：即使 qqLogins 已删，重启后仍能从 vault 找回未完成的分区清理任务
  const restarted = new Accounts(vault, () => false, { now: () => currentNow });
  assert.deepEqual(restarted.pendingClears, ['123456789']);

  // 确认分区 Cookie 清理完成后销账
  assert.equal(restarted.acknowledgeClear('123456789'), true);
  assert.deepEqual(restarted.pendingClears, []);
  assert.equal(vault.read().pendingClears, undefined);

  restarted.clearLogin(card.id, '10');
  const ticket2 = buildOfficial7DayTicket('123456789', '20', currentNow, 'DURABLE_2');
  const fresh = 'persist:qq-123456789-zone-20';
  const stale = 'persist:qq-123456789-zone-10';
  restarted.rememberLogin('123456789', '20', '二区', ticket2, fresh);
  const resumed = new Accounts(vault, () => false, { now: () => currentNow });
  assert.equal(resumed.shouldClearPartition('123456789', stale), true);
  assert.equal(resumed.shouldClearPartition('123456789', fresh), false);
  resumed.clearLogin(card.id, '10');
  assert.equal(resumed.shouldClearPartition('123456789', fresh), true);
});

test('format 3 migration queues expired sessions and preserves the valid zone on restart', () => {
  const now = 1_800_000_000;
  const qq = '123456789';
  const legacyCard = (zoneId, time) => ({
    id: zoneId, qq, zoneId,
    directLogin: { ...buildOfficial7DayTicket(qq, zoneId, time, zoneId), savedAt: time }
  });
  const vault = createMemoryVault({ format: 3, accounts: [legacyCard('1', now - 6 * DAY), legacyCard('2', now)] });
  new Accounts(vault, undefined, { now: () => now });
  const accounts = new Accounts(vault, undefined, { now: () => now });
  assert.ok(accounts.loginFor(qq));
  assert.equal(accounts.shouldClearPartition(qq, 'persist:qq-123456789-zone-1'), true);
  assert.equal(accounts.shouldClearPartition(qq, 'persist:qq-123456789-zone-2'), false);
});

test('old and revoked session fingerprints survive replacement and restart', () => {
  const start = 1_800_000_000;
  let now = start;
  const vault = createMemoryVault();
  const open = () => new Accounts(vault, undefined, { now: () => now });
  const qq = '123456789';
  const a = buildOfficial7DayTicket(qq, '1', now, 'FIRST');
  const accounts = open();
  accounts.rememberLogin(qq, '1', '', a);
  now += 3 * DAY;
  accounts.rememberLogin(qq, '2', '', buildOfficial7DayTicket(qq, '2', now, 'SECOND'));
  now += DAY;
  const resumed = open();
  resumed.rememberLogin(qq, '1', '', a);
  assert.equal(resumed.loginFor(qq).savedAt, start);
  resumed.clearLogin(resumed.findZone(qq, '1').id, '1');
  assert.equal(open().rememberLogin(qq, '1', '', a), false);
  assert.equal(JSON.stringify(vault.read().sessionHistory).includes('FIRST'), false);
});

test('unrelated QQ subdomains do not shorten the game session', () => {
  const now = 1_800_000_000;
  const qq = '123456789';
  const ticket = buildOfficial7DayTicket(qq, '1', now);
  const accounts = new Accounts(createMemoryVault(), undefined, { now: () => now });
  ticket.cookies.push({ name: 'p_skey', domain: '.qzone.qq.com', value: 'OTHER', expirationDate: now + 3600 });
  accounts.rememberLogin(qq, '1', '', ticket);
  assert.equal(accounts.nextLoginExpiry(), now + 5 * DAY);
});

test('manual clear revokes all known sessions for only that QQ, including after restart', () => {
  const now = 1_800_000_000;
  const qq = '123456789';
  const other = '987654321';
  const vault = createMemoryVault();
  const open = () => new Accounts(vault, undefined, { now: () => now });
  const partition = zone => 'persist:qq-' + qq + '-zone-' + zone;
  const save = (accounts, zone, ticket) => accounts.rememberLogin(qq, zone, '', ticket, partition(zone));
  const accounts = open();
  const a = buildOfficial7DayTicket(qq, '1', now, 'A');
  const b = buildOfficial7DayTicket(qq, '2', now, 'B');
  save(accounts, '1', a);
  save(accounts, '2', b);
  accounts.rememberLogin(other, '1', '', buildOfficial7DayTicket(other, '1', now, 'OTHER'));
  accounts.clearLogin(accounts.findZone(qq, '2').id, '2');
  for (const instance of [accounts, open()]) {
    assert.equal(save(instance, '1', a), false);
    assert.equal(save(instance, '2', b), false);
    assert.equal(instance.loginFor(qq), undefined);
    assert.equal(instance.shouldClearPartition(qq, partition('1')), true);
    assert.ok(instance.loginFor(other));
  }
  const restarted = open();
  assert.equal(save(restarted, '2', buildOfficial7DayTicket(qq, '2', now, 'NEW')), true);
  assert.equal(restarted.shouldClearPartition(qq, partition('1')), true);
  assert.equal(restarted.shouldClearPartition(qq, partition('2')), false);
});

test('older partition expires on its own schedule after replacement and restart', () => {
  const qq = '123456789';
  const start = 1_800_000_000;
  let now = start;
  const vault = createMemoryVault();
  const open = () => new Accounts(vault, undefined, { now: () => now });
  const a = 'persist:qq-' + qq + '-zone-1';
  const b = 'persist:qq-' + qq + '-zone-2';
  let accounts = open();
  accounts.rememberLogin(qq, '1', '', buildOfficial7DayTicket(qq, '1', now, 'A'), a);
  now += 3 * DAY;
  accounts.rememberLogin(qq, '2', '', buildOfficial7DayTicket(qq, '2', now, 'B'), b);
  accounts = open();
  assert.equal(accounts.nextLoginExpiry(), start + 5 * DAY);
  now += 2 * DAY;
  assert.deepEqual(accounts.purgeExpiredLogins(), [qq]);
  accounts = open();
  assert.deepEqual(accounts.pendingPartitionOwners, [qq]);
  assert.equal(accounts.shouldClearPartition(qq, a), true);
  assert.equal(accounts.shouldClearPartition(qq, b), false);
  assert.ok(accounts.loginFor(qq));
  accounts.acknowledgeClear(qq);
  assert.deepEqual(open().pendingPartitionOwners, []);
  assert.equal(accounts.nextLoginExpiry(), start + 8 * DAY);
});

test('deleting the last card prevents stale tabs from recreating it across restart', () => {
  const qq = '123456789';
  const now = 1_800_000_000;
  const vault = createMemoryVault();
  const open = () => new Accounts(vault, undefined, { now: () => now });
  const a = buildOfficial7DayTicket(qq, '1', now, 'A');
  const b = buildOfficial7DayTicket(qq, '2', now, 'B');
  const accounts = open();
  accounts.rememberLogin(qq, '1', '', a);
  accounts.rememberLogin(qq, '2', '', b);
  assert.equal(accounts.remove(accounts.findZone(qq, '1').id), '');
  assert.ok(accounts.loginFor(qq));
  assert.equal(accounts.remove(accounts.findZone(qq, '2').id), qq);
  for (const instance of [accounts, open()]) {
    assert.equal(instance.rememberLogin(qq, '1', '', a), false);
    assert.equal(instance.rememberLogin(qq, '2', '', b), false);
    assert.equal(instance.items.length, 0);
    assert.equal(instance.loginFor(qq), undefined);
    assert.deepEqual(instance.pendingPartitionOwners, [qq]);
  }
  assert.equal(open().rememberLogin(qq, '1', '', buildOfficial7DayTicket(qq, '1', now, 'NEW')), true);
  assert.ok(open().findZone(qq, '1'));
});

test('migration backups retain encrypted recovery metadata but no reusable credentials or passwords', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-backup-'));
  try {
    const file = path.join(dir, 'accounts.enc');
    const protect = input => input; // Test-only substitute for Windows DPAPI.
    const vault = new Vault(file, protect);
    const now = 1_800_000_000;
    const qq = '123456789';
    const original = { format: 3, accounts: [
      { id: 'a', qq, zoneId: 1, groupId: 'g', windowName: '角色', qqPwd: 'SYNTHETIC_PASSWORD',
        directLogin: { ...buildOfficial7DayTicket(qq, '1', now, 'BACKUP_SECRET'), savedAt: now } },
      { id: 'b', qq, lastZoneId: '3', groupId: 'g', credentials: {
        '2': { zone_id: 2, zone_name: '二区', access_token: 'SYNTHETIC_TOKEN' },
        '3': { zone_id: '3', zone_name: '三区', cookies: [{ value: 'SYNTHETIC_COOKIE' }] }
      } }
    ], passwords: { [qq]: 'SYNTHETIC_PASSWORD' }, groups: [{ id: 'g', name: '分组' }] };
    vault.write(original);
    const originalBytes = fs.readFileSync(file);
    vault.backup('shared-qq-logins');
    assert.deepEqual(fs.readFileSync(file), originalBytes);
    const backupName = fs.readdirSync(dir).find(name => name.endsWith('.bak'));
    const envelope = vault.readEncrypted(path.join(dir, backupName));
    assert.equal(envelope.format, 'account-migration-backup');
    const backup = envelope.data;
    const serialized = JSON.stringify(backup);
    assert.doesNotMatch(serialized, /SYNTHETIC_|BACKUP_SECRET|directLogin|qqPwd/);
    assert.deepEqual(backup.groups, original.groups);
    assert.equal(backup.accounts[0].zoneId, '1');
    assert.equal(backup.accounts[0].windowName, '角色');
    assert.deepEqual(backup.accounts[1].credentials, {
      '2': { zone_id: '2', zone_name: '二区' }, '3': { zone_id: '3', zone_name: '三区' }
    });
    const accounts = new Accounts(vault, undefined, { now: () => now });
    assert.ok(accounts.loginFor(qq));
    const restoredFile = path.join(dir, 'restored.enc');
    fs.copyFileSync(path.join(dir, backupName), restoredFile);
    fs.copyFileSync(vault.keyFile, restoredFile + '.key');
    const restoredVault = new Vault(restoredFile, protect);
    const saved = await restoredVault.readForStartup(() => clearRestoredGameCookies(dir, () => assert.fail('empty profile')));
    const restored = new Accounts(restoredVault, undefined, { now: () => now }, saved);
    assert.deepEqual(restored.items.map(card => card.zoneId), ['1', '3', '2']);
    assert.deepEqual(restored.groups, original.groups);
    assert.equal(restored.loginFor(qq), undefined);
    assert.deepEqual(restored.passwords, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('startup backup sanitizer rewrites only recognized encrypted migration files and reports failures', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-backup-sanitize-'));
  try {
    const file = path.join(dir, 'accounts.enc');
    const vault = new Vault(file, input => input);
    const qq = '123456789';
    const data = { format: 4, accounts: [{ id: 'a', qq, zoneId: '1' }],
      groups: [{ id: 'default', name: '默认分组' }],
      passwords: { [qq]: 'SYNTHETIC_PASSWORD' }, qqLogins: { [qq]: { skey: 'SYNTHETIC_TICKET' } } };
    vault.write(data);
    const mainBytes = fs.readFileSync(file);
    const legacy = file + '.before-browser-environments-1234abcd.bak';
    const corrupt = file + '.before-shared-qq-logins-abcdef12.bak';
    const unrelated = file + '.manual.bak';
    const linked = file + '.before-account-split-abcdef34.bak';
    fs.copyFileSync(file, legacy);
    fs.copyFileSync(file, unrelated);
    fs.linkSync(unrelated, linked);
    fs.writeFileSync(corrupt, 'corrupt backup');
    assert.deepEqual(vault.sanitizeMigrationBackups(), { sanitized: 1, failed: 2 });
    assert.deepEqual(vault.readEncrypted(legacy), {
      format: 'account-migration-backup',
      data: { format: 4, accounts: data.accounts, groups: data.groups, passwords: {}, qqLogins: {} }
    });
    assert.deepEqual(fs.readFileSync(file), mainBytes);
    assert.deepEqual(fs.readFileSync(unrelated), mainBytes);
    assert.deepEqual(fs.readFileSync(linked), mainBytes);
    assert.equal(fs.readFileSync(corrupt, 'utf8'), 'corrupt backup');
    const sanitizedBytes = fs.readFileSync(legacy);
    assert.deepEqual(vault.sanitizeMigrationBackups(), { sanitized: 0, failed: 2 });
    assert.deepEqual(fs.readFileSync(legacy), sanitizedBytes);
    assert.equal(fs.readdirSync(dir).some(name => name.endsWith('.tmp')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('restoring format 3 or 4 backups clears old profile cookies before opening cards, including after a failed flush', async () => {
  const qq = '123456789';
  const now = 1_800_000_000;
  const expiredAt = now - 6 * DAY;
  const card = { id: 'card', qq, zoneId: '1' };
  const old = { ...buildOfficial7DayTicket(qq, '1', expiredAt, 'OFFLINE'), savedAt: expiredAt };
  const formats = [
    { format: 3, accounts: [{ ...card, directLogin: old }] },
    { format: 4, accounts: [card], passwords: {}, qqLogins: {}, pendingClears: ['987654321'] }
  ];
  for (const original of formats) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-restore-'));
    try {
      const directory = path.join(profile, 'Partitions');
      const games = ['qq-123456789-zone-1', 'qq-123456789-zone-8', 'qq-987654321-zone-default', 'game-1-2-tab-1700000000000-1'];
      const cookies = new Set([...games, 'unrelated']);
      for (const name of cookies) fs.mkdirSync(path.join(directory, name), { recursive: true });
      const file = path.join(profile, 'accounts.enc');
      const openVault = () => new Vault(file, bytes => bytes);
      const vault = openVault();
      vault.write(original);
      const backup = file + '.before-browser-environments-1234abcd.bak';
      fs.copyFileSync(file, backup);
      assert.deepEqual(vault.sanitizeMigrationBackups(), { sanitized: 1, failed: 0 });
      await vault.readForStartup(() => assert.fail('ordinary startup must keep active sessions'));
      fs.copyFileSync(backup, file);
      const marked = fs.readFileSync(file);
      let interrupt = true;
      const flushed = new Set();
      const clearProfile = () => clearRestoredGameCookies(profile, partition => {
        assert.ok(partition.startsWith('persist:'));
        const name = partition.slice('persist:'.length);
        assert.ok(games.includes(name));
        return {
          clearStorageData: async options => {
            assert.deepEqual(options, { storages: ['cookies'] });
            cookies.delete(name);
          },
          cookies: { flushStore: async () => {
            if (interrupt && name === games[0]) throw new Error('test flush interrupted');
            flushed.add(name);
          } }
        };
      });
      await assert.rejects(openVault().readForStartup(clearProfile), /恢复中止/);
      assert.deepEqual(fs.readFileSync(file), marked);
      interrupt = false;
      const restoredVault = openVault();
      const saved = await restoredVault.readForStartup(clearProfile);
      const restored = new Accounts(restoredVault, undefined, { now: () => now }, saved);
      assert.deepEqual(flushed, new Set(games));
      assert.deepEqual([...cookies], ['unrelated']);
      assert.equal(restored.items[0].id, card.id);
      assert.equal(restored.loginFor(qq), undefined);
      await openVault().readForStartup(() => assert.fail('a completed restore must not clear new sessions'));
    } finally { fs.rmSync(profile, { recursive: true, force: true }); }
  }
});
