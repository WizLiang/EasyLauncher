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
