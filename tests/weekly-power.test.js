'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const power = require('../app/src/shared/weekly-power');
test('weekly power uses the first sample, resets at Monday midnight in Beijing across years', () => {
  const before = Date.parse('2027-01-03T15:59:59.999Z');
  const first = power.record(null, 300, before);
  assert.equal(first.week, '2026-12-28');
  const second = power.record(first, 350, before);
  assert.equal(power.label(second, before), '本周战力 +50');
  assert.equal(power.label(power.record(second, 275, before), before), '本周战力 -25');
  assert.equal(power.label(second, before + 1), '');
  const next = power.record(second, 100, before + 1);
  assert.deepEqual(next, { week:'2027-01-04', base:100, latest:100 });
});
test('bad samples and malformed records cannot affect weekly deltas', () => {
  for (const value of [0, -1, 1.2, 1e10, Infinity, NaN, '1', null]) {
    assert.throws(() => power.record(null, value));
    assert.equal(power.current({ week:power.weekStart(), base:value, latest:1 }), null);
  }
});

const { Accounts } = require('../app/src/main/accounts');
test('power stays local to the same role across restart and handles stale or failed writes', () => {
  const qq = '12345678';
  let saved = [{id:'a',qq,zoneId:'1'}, {id:'b',qq,zoneId:'2'}, {id:'c',qq,zoneId:''}];
  const vault = {read:() => structuredClone(saved), write:data => { saved = structuredClone(data); }};
  const accounts = new Accounts(vault);
  const week = power.weekStart();
  accounts.recordPower('a','1',123,week);
  accounts.recordPower('a','1',150,week);
  accounts.recordPower('b','2',300,week);
  const restart = new Accounts(vault);
  assert.equal(power.label(restart.find('a').weeklyPower), '本周战力 +27');
  assert.equal(power.label(restart.find('b').weeklyPower), '本周战力 0');
  assert.throws(() => restart.recordPower('c','',1,week));
  assert.throws(() => restart.recordPower('a','2',1,week));
  assert.throws(() => restart.recordPower('a','1',1,'2020-01-01'));
  restart.recordPower('a','1',null,week);
  assert.equal(restart.find('a').weeklyPower, undefined);
  const write = vault.write;
  vault.write = () => { throw Error('disk full'); };
  assert.throws(() => restart.recordPower('b','2',999,week),/disk full/);
  assert.equal(restart.find('b').weeklyPower.latest,300);
  vault.write = write;
  restart.save({id:'b',zoneId:'3'});
  assert.equal(restart.find('b').weeklyPower, undefined);
});

test('cards display signed deltas and hide the control until the role has a zone', () => {
  const fs = require('fs'), vm = require('vm');
  const context = {window:{}};
  for (const file of ['shared/weekly-power','renderer/account-cards']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../app/src/' + file),'utf8'), context);
  }
  const cards = context.window.EasyAccountCards;
  const card = {id:'abc',zoneId:'1'};
  assert.match(cards.html([card]),/记录本周战力/);
  assert.match(cards.html([{...card, weeklyPower:power.record(power.record(null,500),470)}]), /本周战力 -30/);
  assert.doesNotMatch(cards.html([{...card,zoneId:''}]),/data-power-id/);
});
