'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('events');
const {QQGAME,OFFICIAL}=require('../app/src/main/game-runtime');
const {createRefreshHandler}=require('../app/src/main/session-refresh');

function setup(){
  const guest=new EventEmitter(), frames=[{frame:{id:'game',url:'https://game.huoying.qq.com/main.html?sServerID=1'}}];
  const f={guest,ctx:{zone:'1'},url:QQGAME,authenticated:true,frames,actions:[],logs:[],isReady:()=>true};
  guest.isDestroyed=()=>false;
  guest.getURL=()=>f.url;
  guest.reload=()=>f.actions.push('outer');
  guest.debugger={async sendCommand(method,args){
    if(method==='Page.getFrameTree')return {frameTree:{frame:{url:QQGAME},childFrames:frames}};
    if(method==='Page.createIsolatedWorld'){
      assert.equal(args.frameId,'game');
      if(f.cancel)f.ctx.revoked=true;
      return {executionContextId:4};
    }
    assert.equal(method,'Runtime.evaluate');
    assert.equal(args.contextId,4);
    f.actions.push('inner');
    if(f.lost)throw Error('context destroyed');
    return {result:{value:true}};
  }};
  f.refresh=createRefreshHandler({resolve:()=>f,confirm:async()=>{f.actions.push('ask');return f.accept;},log:s=>f.logs.push(s)});
  return f;
}
test('QQ refresh targets only the confirmed game frame, coalesces concurrent clicks and never logs URLs',async()=>{
  const f=setup();
  await Promise.all([f.refresh(),f.refresh()]);
  assert.deepEqual(f.actions,['inner']);
  assert.equal(f.guest.listenerCount('did-start-navigation'),0);
  assert.doesNotMatch(f.logs.join(''),/qq.com|sServerID/);
});
test('wrong zone, missing or ambiguous game frames need consent before hall navigation',async()=>{
  const f=setup();
  f.ctx.zone='2';await f.refresh();
  f.ctx.zone='1';f.frames.push(f.frames[0]);await f.refresh();
  f.frames.length=0;f.accept=true;await f.refresh();
  assert.deepEqual(f.actions,['ask','ask','ask','outer']);
});
test('context loss after dispatch cannot trigger a second navigation',async()=>{
  const f=setup();f.lost=true;await f.refresh();
  assert.deepEqual(f.actions,['inner']);
});
test('revocation interrupts refresh and plain entry uses normal reload',async()=>{
  const f=setup();f.cancel=true;await f.refresh();
  assert.deepEqual(f.actions,[]);
  const direct=setup();direct.url=OFFICIAL;await direct.refresh();
  assert.deepEqual(direct.actions,['outer']);
});

test('declining to close a pending tab keeps the webview and recovery handler intact',()=>{
  const text=require('fs').readFileSync(require.resolve('../app/src/renderer/game.js'),'utf8');
  const fn=text.slice(text.indexOf('function removeTab(tabId)'),text.indexOf('tab.recovery?.dispose();'));
  const close=require('vm').runInNewContext('('+fn+'throw Error("unexpected teardown");})',{
    tabs:[{id:1,_pendingConfirmation:true}],window:{confirm:()=>false}
  });
  close(1);
  assert.doesNotMatch(text,/tab\._webview\.src = 'about:blank'/);
});

test('a pending hall needs consent even when no child frame can be inspected',async()=>{
  const f=setup();f.authenticated=false;
  assert.equal(await f.refresh(),'declined');
  f.accept=true;
  assert.equal(await f.refresh(),'outer');
  assert.deepEqual(f.actions,['ask','ask','outer']);
});

test('ambiguous and cancelled refresh results are not page load failures',async()=>{
  const f=setup();f.lost=true;
  assert.equal(await f.refresh(),'uncertain');
  f.frames.length=0;
  assert.equal(await f.refresh(),'declined');
});

function reentry() {
  const f = setup();
  f.authenticated = false;
  f.isReady = () => false;
  f.ctx.qq = '123456789';
  f.ctx.unverified = new Set();
  f.role = { qq:f.ctx.qq, zone:'1' };
  f.card = { qq:f.ctx.qq, zoneId:'1' };
  const refresh = createRefreshHandler({
    resolve: () => f, lookupCard: id => id === 'card' && f.card,
    reentryRole: guest => guest === f.guest && f.role,
    confirm: () => assert.fail('must not reload hall'), log: s => f.logs.push(s)
  });
  f.enter = () => refresh({}, 1, 'card');
  return f;
}

test('explicit re-entry reloads the same game after player loss without authorizing the role', async () => {
  const f = reentry();
  assert.equal(await f.enter(), 'frame');
  assert.deepEqual(f.actions, ['inner']);
  assert.equal(f.authenticated, false);
  assert.doesNotMatch(f.logs.join(''), /123456789|qq.com/);
  const direct = reentry();
  direct.url = direct.frames[0].frame.url;
  assert.equal(await direct.enter(), 'outer');
  assert.deepEqual(direct.actions, ['outer']);
});

test('re-entry requires a confirmed guest, matching card, zone and live session', async () => {
  for (const change of [
    f => { f.role = null; }, f => { f.card.qq = '987654321'; }, f => { f.card.zoneId = '2'; },
    f => { f.ctx.qq = '987654321'; }, f => { f.ctx.revoked = true; }, f => { f.ctx.switchingZone = true; },
    f => f.ctx.unverified.add(f.guest), f => { f.url = OFFICIAL; }, f => { f.cancel = true; }
  ]) {
    const f = reentry();
    change(f);
    assert.equal(await f.enter(), 'cancel');
    assert.deepEqual(f.actions, []);
  }
});

test('re-entry does not navigate the hall on ambiguous, missing or wrong-zone frames', async () => {
  const f = reentry();
  f.frames.push(f.frames[0]);
  assert.equal(await f.enter(), 'unavailable');
  f.frames.pop();
  f.frames[0].frame.url = 'https://game.huoying.qq.com/main.html?sServerID=2';
  assert.equal(await f.enter(), 'unavailable');
  f.frames.length = 0;
  assert.equal(await f.enter(), 'unavailable');
  assert.deepEqual(f.actions, []);
});

test('profession change returning to official login can explicitly request the original server once', async () => {
  const f = reentry();
  f.url = OFFICIAL + '?ignored=private';
  f.ctx.fixedRole = true;
  f.ctx.unverified.add(f.guest);
  f.role.route = {source:'qqgame', connect:'0'};
  f.guest.loadURL = async value => { f.actions.push(value); };
  assert.equal(await f.enter(), 'outer');
  assert.deepEqual(f.actions, ['https://game.huoying.qq.com/main.html?sFrom=qqgame&sServerID=1&zone_id=1&iUseQQConnect=0']);
  assert.ok(f.ctx.unverified.has(f.guest));
  assert.equal(f.authenticated, false);
  assert.doesNotMatch(f.logs.join(''), /private|123456789|qq.com/);
});

test('a different pending guest or unrelated page cannot re-enter a held role', async () => {
  for (const change of [
    f => { f.url = 'https://huoying.qq.com.evil.example/'; },
    f => { f.url = 'https://foo@huoying.qq.com/'; },
    f => { f.ctx.unverified.add({}); },
    f => { f.ctx.unverified = new Set([{}]); },
    f => { f.ctx.fixedRole = false; },
    f => { f.role = null; },
    f => { f.card.zoneId = '2'; }
  ]) {
    const f = reentry();
    f.url = OFFICIAL;
    f.ctx.fixedRole = true;
    f.ctx.unverified.add(f.guest);
    f.guest.loadURL = async value => f.actions.push(value);
    change(f);
    assert.equal(await f.enter(), 'cancel');
    assert.deepEqual(f.actions, []);
  }
});

test('official landing paths cannot change the fixed HTTPS destination or authorize a role', async () => {
  for (const url of ['https://huoying.qq.com/return/index.html?redirect=private','http://huoying.qq.com/']) {
    const f = reentry();
    f.url = url;
    f.ctx.fixedRole = true;
    f.ctx.unverified.add(f.guest);
    f.guest.loadURL = async value => f.actions.push(value);
    assert.equal(await f.enter(), 'outer');
    assert.deepEqual(f.actions, ['https://game.huoying.qq.com/main.html?sFrom=website&sServerID=1&zone_id=1']);
    assert.ok(f.ctx.unverified.has(f.guest));
  }
});
