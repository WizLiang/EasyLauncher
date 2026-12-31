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
  f.refresh=createRefreshHandler({now:()=>f.now??0,resolve:()=>f,confirm:async()=>{f.actions.push('ask');return f.accept;},log:s=>f.logs.push(s)});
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

test('declining to close a pending tab keeps the webview and recovery handler intact',async()=>{
  const text=require('fs').readFileSync(require.resolve('../app/src/renderer/game.js'),'utf8');
  const fn=text.slice(text.indexOf('async function removeTab('),text.indexOf('tab.recovery?.dispose();'));
  const prompts=[];
  const close=require('vm').runInNewContext('('+fn+'throw Error("unexpected teardown");})',{
    tabs:[{id:1,index:1,name:'窗口1',_pendingConfirmation:true}],guestIdFor:()=>1,
    ipcRenderer:{invoke:async(...args)=>{prompts.push(args);return false;}}
  });
  await close(1);
  assert.deepEqual(prompts,[['confirm-close-tab',1,'pending','窗口1',1]]);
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

test('official return pages require the new tab path, never a reload of the pending guest', async () => {
  const { isReturnPage } = require('../app/src/main/session-refresh');
  for (const url of ['https://huoying.qq.com/return/index.html?redirect=private','http://huoying.qq.com/']) {
    assert.equal(isReturnPage(url),true);
    const f = reentry();
    f.url = url;
    f.ctx.fixedRole = true;
    f.ctx.unverified.add(f.guest);
    assert.equal(await f.enter(), 'cancel');
    assert.deepEqual(f.actions, []);
    assert.ok(f.ctx.unverified.has(f.guest));
  }
  assert.equal(isReturnPage('https://huoying.qq.com.evil.example/'),false);
});

test('the main process signals closure only after the new binding commits and the old guest stays on the return page', () => {
  const source = require('fs').readFileSync(require.resolve('../app/src/main/application'),'utf8');
  const start = source.indexOf('(qq, zone, name, matched, route) => {',source.indexOf('attachLoginMemory(guest,'));
  const end = source.indexOf('}, log, {',start);
  const {isReturnPage} = require('../app/src/main/session-refresh');
  for (const state of ['pending','mismatch','navigated','loading','confirmed']) {
    const guest = {id:5,isDestroyed:()=>false};
    let loading = state==='loading', complete;
    const old = {id:4,isDestroyed:()=>false,isLoadingMainFrame:()=>loading,
      once:(event,fn)=>{assert.equal(event,'did-stop-loading');complete=fn;},
      getURL:()=>state==='navigated'?'https://game.huoying.qq.com/main.html?sServerID=1':OFFICIAL};
    const confirmedEntries = new WeakMap([[old,{qq:'123456789',zone:'1'}]]);
    const loginContext = {returnFrom:{unverified:new Set([old]),revoked:false}};
    const messages = [];
    const win = {isDestroyed:()=>false,webContents:{send:(...args)=>messages.push(args)}};
    const officialSessions = {confirm(ctx,qq,zone,name,matched) {
      if (state==='mismatch') return false;
      matched();
      if (state!=='pending') {
        ctx.returnFrom.revoked = true;
        delete ctx.returnFrom;
      }
      return true;
    }};
    const confirm = require('vm').runInNewContext('('+source.slice(start,end)+'})',
      {guest,loginContext,officialSessions,confirmedEntries,isReturnPage,win,roleActive:true});
    confirm('123456789','1','一区',()=>{});
    assert.deepEqual(messages,state==='confirmed'?[['reentry-complete',4,5]]:[],state);
    if (loading) {
      loading = false;
      complete();
      assert.deepEqual(messages,[['reentry-complete',4,5]]);
    }
  }
});

test('manual direct refresh skips cache and suppresses a second click while Flash starts',async()=>{
  const f=setup();
  f.url=f.frames[0].frame.url;
  f.guest.reloadIgnoringCache=()=>f.actions.push('fresh');
  assert.equal(await f.refresh(),'outer');
  f.authenticated=false;
  f.now=5000;
  assert.equal(await f.refresh(),'loading');
  f.now=10000;
  assert.equal(await f.refresh(),'outer');
  f.authenticated=true;
  assert.equal(await f.refresh(),'outer');
  assert.deepEqual(f.actions,['fresh','fresh','fresh']);
  assert.doesNotMatch(f.logs.join(''),/qq.com|sServerID/);
});

test('direct refresh supports older guests and does not change hall or official site reloads',async()=>{
  const f=setup();
  f.url=f.frames[0].frame.url;
  await f.refresh();
  f.guest.reloadIgnoringCache=()=>assert.fail('wrong page');
  f.url=OFFICIAL;
  await f.refresh();
  f.url=QQGAME;
  await f.refresh();
  assert.deepEqual(f.actions,['outer','outer','inner']);
});

test('first login protects the direct page before zone binding and clears cooldown on departure',async()=>{
  const f=setup();
  f.authenticated=false;
  f.ctx.zone=undefined;
  f.url=f.frames[0].frame.url;
  assert.equal(await f.refresh(),'outer');
  f.guest.emit('did-start-navigation',{},OFFICIAL,false,false);
  assert.equal(await f.refresh(),'loading');
  f.guest.emit('did-start-navigation',{},OFFICIAL,false,true);
  assert.equal(await f.refresh(),'outer');
  assert.equal(f.guest.listenerCount('did-start-navigation'),1);
});
