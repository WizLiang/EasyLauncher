'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeUin,
  gameLocation,
  isSelection,
  isQQGameHall,
  captureTicket,
  sharedTicket
} = require('../app/src/main/credentials');
const { Accounts } = require('../app/src/main/accounts');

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

test('Accounts manages cards, groups, and login status transitions', () => {
  const vault = createMemoryVault();
  const future = Math.floor(Date.now() / 1000) + 3600;
  const accounts = new Accounts(vault);

  const created = accounts.save({ qq: '123456789', zoneId: '10', zoneName: '木叶十区', windowName: '主号' });
  assert.equal(created.qq, '123456789');
  assert.equal(created.loginStatus, 'missing');
  assert.equal(created.loginSaved, false);

  const ticket = captureTicket(
    'https://game.huoying.qq.com/main.html?sFrom=qqgame&sServerID=10&iUseQQConnect=1',
    '123456789',
    [
      { name: 'skey', value: '@validSkey', domain: '.huoying.qq.com', expirationDate: future },
      { name: 'uin', value: 'o0123456789', domain: '.qq.com', expirationDate: future },
      { name: 'openid', value: 'OPENID_1', domain: '.huoying.qq.com', expirationDate: future },
      { name: 'access_token', value: 'TOKEN_1', domain: '.huoying.qq.com', expirationDate: future }
    ]
  );
  assert.ok(ticket);
  assert.ok(sharedTicket(ticket, '10'));

  assert.equal(accounts.rememberLogin('123456789', '10', '木叶十区', ticket), true);
  const updated = accounts.pick(created.id);
  assert.equal(updated.loginSaved, true);
  assert.equal(updated.loginStatus, 'saved');
  assert.equal(updated.loginExpiresAt, future);

  accounts.updateGroup('create', { name: '小号组' });
  assert.equal(accounts.groups.length, 2);
  const secondGroup = accounts.groups[1];
  accounts.updateGroup('move', { accountId: created.id, groupId: secondGroup.id });
  assert.equal(accounts.pick(created.id).groupId, secondGroup.id);

  assert.equal(accounts.clearLogin(created.id, '10'), true);
  assert.equal(accounts.pick(created.id).loginSaved, false);
});
