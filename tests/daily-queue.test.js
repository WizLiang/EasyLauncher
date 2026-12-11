'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {DailyQueue} = require('../app/src/main/daily-queue');

test('loading and switching saved plans recover valid rows without rewriting the saved queue', async () => {
  const saved = [
    {type: 'survival', enabled: true, options: null},
    {type: 'survival', enabled: false},
    {type: 'arena', enabled: true, options: {mode: 'ranked'}},
    {type: 'arena-ranked', enabled: false},
    {type: 'obsolete', enabled: true},
    {type: 'escort'}
  ];
  let profile = {activeId: 'old', configurations: [
    {id: 'old', name: '旧配置', items: saved},
    {id: 'empty', name: '空配置', items: []}
  ]};
  const original = JSON.stringify(profile);
  const store = {
    readProfile: () => profile,
    writeProfile: (_, next) => { profile = next; }
  };
  const queue = new DailyQueue({});
  await queue.bindProfile(store, 'role');
  assert.equal(JSON.stringify(profile), original);
  const state = queue.state();
  assert.deepEqual(state.items.map(({type, enabled}) => [type, enabled]), [
    ['survival', false], ['arena-ranked', true]
  ]);
  assert.equal(state.skippedItems, 4);
  assert.equal(queue.configure('select', {id: 'empty'}).skippedItems, 0);
  assert.equal(queue.configure('select', {id: 'old'}).skippedItems, 4);
  assert.throws(() => queue.save([state.items[0], state.items[0]]), /无效或重复/);
  assert.equal(JSON.stringify(profile), original);
  assert.equal(queue.save(state.items).skippedItems, 0);
  assert.deepEqual(profile.configurations[0].items, state.items);
});

test('switching roles invalidates pending bindings and commands from the previous role', async () => {
  let finish;
  const store = {
    readProfile: key => ({activeId:'default',configurations:[{id:'default',name:key,items:[]}]}),
    writeProfile() { assert.fail('a stale command wrote a profile'); }
  };
  const queue = new DailyQueue({escort:{stop:() => new Promise(resolve => {finish=resolve;})}});
  await queue.bindProfile(store, 'first');
  const first = queue.state();
  queue.active = true; queue.current = {type:'escort'};
  const obsolete = queue.bindProfile(store, 'obsolete');
  const cleared = queue.unbindProfile();
  assert.equal(queue.profile, null);
  assert.equal(queue.state().configurationId, null);
  const active = queue.bindProfile(store, 'second');
  finish();
  await Promise.all([obsolete, cleared, active]);
  assert.equal(queue.profile.key, 'second');
  assert.throws(() => queue.save([], false, 'default', first.planRevision), /更新/);
  assert.throws(() => queue.configure('create', {expectedId:'default', expectedRevision:first.planRevision}), /更新/);
  assert.throws(() => queue.start('default', first.planRevision), /更新/);
});

test('a stale panel cannot overwrite a plan saved in another window', async () => {
  let profile = {activeId: 'old', configurations: [{id: 'old', name: '旧配置', items: []}]};
  const store = {
    readProfile: () => profile,
    writeProfile: (_, next) => { profile = next; }
  };
  const first = new DailyQueue({}), second = new DailyQueue({});
  await first.bindProfile(store, 'role');
  await second.bindProfile(store, 'role');
  const stale = second.state();
  const saved = first.save([{type: 'escort', enabled: true}], false, 'old', first.state().planRevision);
  assert.throws(() => second.save([], true, 'old', stale.planRevision), /执行计划已更新/);
  const latest = second.state();
  assert.deepEqual(latest.items, saved.items);
  assert.equal(latest.trustAfter, false);
  assert.equal(second.save(latest.items, true, 'old', latest.planRevision).trustAfter, true);
});
