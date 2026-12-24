'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { attachLoginMemory } = require('../app/src/main/game-runtime');
const url = 'https://game.huoying.qq.com/main.html?sServerID=1';

function fixture(t, options = {}) {
  const guest = new EventEmitter(), steps = [], issues = [];
  let ready = false, checks = 0, confirmations = 0;
  guest.isDestroyed = () => false;
  guest.session = { cookies: { get: async ({name}) => [{name, domain:'.qq.com', value:'123456789'}] } };
  attachLoginMemory(guest, () => { confirmations++; return true; }, () => {}, {
    delay:0, retryDelay:1, maxAttempts:1, lateDelay:1,
    probePlayer:() => { checks++; },
    confirmLogin:() => ready,
    onLoginStep:step => { steps.push(step); guest.emit(step); },
    onLoginIssue:key => issues.push(key),
    onLoginSaved:() => guest.emit('saved'),
    ...options
  });
  t.after(() => guest.emit('destroyed'));
  return {guest,steps,issues,start:()=>guest.emit('did-navigate',{},url),ready:()=>{ready=true;},
    counts:()=>[checks,confirmations]};
}

test('late player in original page must still pass normal confirmation exactly once', {timeout:2000}, async t=>{
  const f=fixture(t);
  const timeout=once(f.guest,'loadTimeout');
  f.start();
  await timeout;
  assert.deepEqual(f.counts(),[1,0]);
  const saved=once(f.guest,'saved');
  f.ready();
  await saved;
  assert.deepEqual(f.counts(),[1,1]);
  assert.deepEqual(f.steps,['game','loadTimeout','player']);
  assert.deepEqual(f.issues,['loadTimeout']);
});

for(const event of ['destroyed','did-start-navigation']){
  test('late checks stop on '+event, async t=>{
    const f=fixture(t);
    const timeout=once(f.guest,'loadTimeout');
    f.start();
    await timeout;
    f.guest.emit(event,{},'https://login.qq.com/',false,true);
    f.ready();
    await new Promise(resolve=>setTimeout(resolve,25));
    assert.deepEqual(f.counts(),[1,0]);
  });
}

test('identity timeout after player detection never starts delayed recovery',async t=>{
  const f=fixture(t);
  f.guest.session.cookies.get=async()=>[];
  f.ready();
  const timeout=once(f.guest,'timeout');
  f.start();
  await timeout;
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.deepEqual(f.counts(),[0,0]);
  assert.deepEqual(f.steps,['game','player','missingIdentity','timeout']);
});

test('a permanently stalled page reports once and stops probing',async t=>{
  const f=fixture(t,{maxAttempts:32});
  const timeout=once(f.guest,'loadTimeout');
  f.start();
  await timeout;
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.deepEqual(f.counts(),[23,0]);
  assert.deepEqual(f.steps,['game','loadSlow','loadTimeout']);
  assert.deepEqual(f.issues,['loadTimeout']);
});

test('in-page navigation away cancels the observation only for the game frame',async t=>{
  const f=fixture(t);
  const timeout=once(f.guest,'loadTimeout');
  f.guest.emit('did-frame-navigate',{},url,200,'OK',false,2,4);
  f.guest.emit('did-navigate-in-page',{},'https://huoying.qq.com/',false,2,5);
  await timeout;
  f.guest.emit('did-navigate-in-page',{},'https://huoying.qq.com/',false,2,4);
  f.ready();
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.deepEqual(f.counts(),[1,0]);
});

for (const available of [true,false]) {
  test('late player with delayed identity, available='+available,{timeout:2000},async t=>{
    const f=fixture(t);
    const original=f.guest.session.cookies.get;
    f.guest.session.cookies.get=async()=>[];
    const first=once(f.guest,'loadTimeout');
    f.start();
    await first;
    const missing=once(f.guest,'missingIdentity');
    f.ready();
    await missing;
    const done=once(f.guest,available?'saved':'timeout');
    if(available)f.guest.session.cookies.get=original;
    await done;
    assert.deepEqual(f.issues,available?['loadTimeout']:['loadTimeout','loginTimeout']);
    assert.deepEqual(f.counts(),[1,available?1:0]);
  });
}
