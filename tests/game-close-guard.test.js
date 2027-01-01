'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const vm = require('node:vm');
const { createGameCloseGuard } = require('../app/src/main/game-close-guard');

const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(enabled = () => true) {
  const guests = new Map(), pending = new Map(), dialogs = [];
  const event = () => ({preventDefault(){this.cancelled = true;}});
  let quitting = false, relaunches = 0, stops = 0;
  const app = {
    relaunch(){relaunches++;},
    quit(){
      const e = event();
      if (!guard.allowQuit(e)) {assert.ok(e.cancelled);return;}
      quitting = true;
      stops++;
      for (const win of guests.keys()) if (!win.isDestroyed()) win.close();
    }
  };
  const dialog = {
    showMessageBox(...args) {
      const options = args.pop();
      return new Promise((resolve,reject) => dialogs.push({
        win:args[0], options, fail:reject, answer:response=>resolve({response})
      }));
    }
  };
  const guard = createGameCloseGuard({enabled,app,dialog,guests,plans:win=>pending.get(win),quitting:()=>quitting});
  function open(count=1){
    const win = new EventEmitter();
    win.isDestroyed = () => !!win.closed;
    win.close = () => {
      const e = event();
      win.emit('close', e);
      if (!e.cancelled) {win.closed = true;win.emit('closed');}
    };
    guests.set(win,new Set(Array.from({length:count},()=>({isDestroyed:()=>false}))));
    pending.set(win,new Map());
    guard.protect(win);
    return win;
  }
  return {open,app,guard,dialogs,guests,pending,stops:()=>stops,relaunches:()=>relaunches};
}

test('window close protects all open guests once and declining does not touch them',async()=>{
  const f=setup(), win=f.open(2), other=f.open();
  win.close();win.close();
  assert.equal(f.dialogs.length,1);
  const {options,answer}=f.dialogs[0];
  assert.equal(f.dialogs[0].win,win);
  assert.match(options.detail,/2 个游戏标签/);
  assert.deepEqual(options.buttons,['取消','关闭窗口']);
  assert.equal(options.defaultId,0);
  assert.equal(options.cancelId,0);
  answer(0);await flush();
  assert.ok(!win.closed&&!other.closed&&!f.stops());
  win.close();f.dialogs.at(-1).answer(1);await flush();
  assert.ok(win.closed&&!other.closed&&!f.stops());
  assert.equal(f.dialogs.length,2);
});
test('close checks attached, attaching and destroyed guests and never approves a replacement',async()=>{
  const f=setup(), empty=f.open(0), attaching=f.open(0), win=f.open();
  f.guests.get(empty).add({isDestroyed:()=>true});
  f.pending.get(empty).set(1,{started:false});
  empty.close();assert.ok(empty.closed);
  f.pending.get(attaching).set(2,{started:true});
  attaching.close();assert.ok(!attaching.closed);
  f.pending.get(attaching).clear();
  f.guests.get(attaching).add({isDestroyed:()=>false});
  f.dialogs.at(-1).answer(1);await flush();assert.ok(!attaching.closed);
  win.close();
  f.guests.set(win,new Set([{isDestroyed:()=>false}]));
  f.dialogs.at(-1).answer(1);await flush();assert.ok(!win.closed);
  win.close();f.dialogs.at(-1).fail(Error('dialog unavailable'));await flush();
  assert.ok(!win.closed);
});
test('launcher and tray quit wait before shutdown and ask once across multiple game windows',async()=>{
  const f=setup(), a=f.open(), b=f.open(2);
  f.app.quit();f.app.quit();a.close();
  assert.equal(f.stops(),0);
  assert.equal(f.dialogs.length,1);
  assert.match(f.dialogs[0].options.detail,/3 个游戏标签/);
  f.dialogs[0].answer(0);await flush();
  assert.equal(f.stops(),0);
  assert.ok(!a.closed&&!b.closed);
  f.app.quit();const c=f.open();f.dialogs.at(-1).answer(1);await flush();
  assert.ok(!a.closed&&!b.closed&&!c.closed&&!f.stops());
  f.app.quit();f.dialogs.at(-1).answer(1);await flush();
  assert.equal(f.stops(),1);
  assert.ok(a.closed&&b.closed&&c.closed);
  assert.equal(f.dialogs.length,3);
  const idle=setup();idle.open(0);idle.app.quit();
  assert.equal(idle.dialogs.length,0);
  assert.equal(idle.stops(),1);
});
test('immediate Flash restart includes the warning and arms relaunch only after acceptance',async()=>{
  const f=setup(), win=f.open();
  let action=f.guard.restart();
  assert.equal(f.relaunches(),0);
  assert.match(f.dialogs[0].options.detail,/1 个游戏标签/);
  f.dialogs[0].answer(0);await action;
  assert.equal(f.relaunches(),0);
  assert.equal(f.stops(),0);
  action=f.guard.restart();f.dialogs[1].answer(1);await action;
  assert.equal(f.relaunches(),1);
  assert.equal(f.stops(),1);
  assert.equal(f.dialogs.length,2);
  assert.ok(win.closed);
});
test('quit waits for all open prompts and counts the remaining pages only after those decisions',async()=>{
  const f=setup(), a=f.open(2), b=f.open();
  a.close();
  const tab=f.guard.confirmTab(b,1,'game');
  f.app.quit();f.app.quit();
  f.open();
  assert.equal(f.dialogs.length,2);
  assert.equal(await f.guard.confirmTab(a,1,'game'),false);
  f.dialogs[0].answer(1);await flush();
  assert.ok(a.closed&&!b.closed);
  assert.equal(f.dialogs.length,2);
  f.dialogs[1].answer(0);
  assert.equal(await tab,false);
  await flush();
  assert.equal(f.dialogs.length,3);
  assert.match(f.dialogs[2].options.message,/退出 EasyLauncher/);
  assert.match(f.dialogs[2].options.detail,/2 个游戏标签/);
  assert.equal(f.stops(),0);
  f.dialogs[2].answer(0);await flush();
  assert.ok(!b.closed&&!f.stops());
});
test('queued quit and restart wait for webview removal after the renderer receives its IPC reply',async()=>{
  for(const restart of [false,true]){
    const f=setup(),win=f.open();
    const guest=Object.assign(new EventEmitter(),{id:42,isDestroyed:()=>false});
    f.guests.get(win).add(guest);
    const tab=f.guard.confirmTab(win,2,'game','副号',guest.id);
    const quit=restart?f.guard.restart():f.app.quit();
    f.dialogs[0].answer(1);
    assert.equal(await tab,true);
    await flush();
    assert.equal(f.dialogs.length,1,'renderer has not detached the webview yet');
    f.guests.get(win).delete(guest);
    guest.emit('destroyed');
    await flush();
    assert.equal(guest.listenerCount('destroyed'),0);
    assert.equal(f.dialogs.length,2);
    assert.match(f.dialogs[1].options.detail,/全部 1 个游戏标签/);
    f.dialogs[1].answer(1);await quit;await flush();
    assert.equal(f.stops(),1);
    assert.equal(f.relaunches(),Number(restart));
  }
});
test('a late detach cannot discard quit, but a newly attached guest still invalidates it',async()=>{
  for(const replace of [false,true]){
    const f=setup(),win=f.open(2);
    f.app.quit();
    const tabs=f.guests.get(win);
    tabs.delete([...tabs][0]);
    if(replace)tabs.add({isDestroyed:()=>false});
    f.dialogs[0].answer(1);await flush();
    assert.equal(f.stops(),replace?0:1);
  }
});
test('a retained tab is counted after a bounded wait and the destruction listener is released',async()=>{
  const f=setup(),win=f.open(0);
  const guest=Object.assign(new EventEmitter(),{id:7,isDestroyed:()=>false});
  f.guests.get(win).add(guest);
  const tab=f.guard.confirmTab(win,1,'game','保留',guest.id);
  f.app.quit();
  f.dialogs[0].answer(1);await tab;
  assert.equal(guest.listenerCount('destroyed'),1);
  await new Promise(resolve=>setTimeout(resolve,1600));
  assert.equal(guest.listenerCount('destroyed'),0);
  assert.equal(f.dialogs.length,2);
  assert.match(f.dialogs[1].options.detail,/全部 1 个游戏标签/);
  f.dialogs[1].answer(0);await flush();
  assert.ok(!f.stops()&&!win.closed);
});
test('restart during a tab prompt asks separately, including after a dialog failure',async()=>{
  const f=setup(), win=f.open();
  const tab=f.guard.confirmTab(win,1,'game');
  const restart=f.guard.restart();
  assert.equal(f.guard.restart(),restart);
  assert.equal(f.dialogs.length,1);
  f.dialogs[0].fail(Error('dialog unavailable'));
  assert.equal(await tab,null);
  await flush();
  assert.equal(f.relaunches(),0);
  assert.equal(f.dialogs.length,2);
  assert.match(f.dialogs[1].options.message,/重启/);
  assert.equal(f.dialogs[1].options.buttons[0],'稍后');
  f.dialogs[1].answer(1);await restart;
  assert.equal(f.relaunches(),1);
  assert.equal(f.stops(),1);
});
test('a declined quit does not discard a saved Flash restart and an accepted quit never relaunches',async()=>{
  for(const response of [0,1]){
    const f=setup();f.open();f.app.quit();
    const restart=f.guard.restart();
    assert.equal(f.dialogs.length,1);
    f.dialogs[0].answer(response);await flush();
    if(!response){
      assert.equal(f.dialogs.length,2);
      assert.match(f.dialogs[1].options.message,/重启/);
      f.dialogs[1].answer(0);
    }
    await restart;
    assert.equal(f.stops(),response);
    assert.equal(f.relaunches(),0);
    assert.equal(f.dialogs.length,response?1:2);
  }
});
test('tab dialogs accept only known game windows, numbers and warning types',async()=>{
  const f=setup(), win=f.open();
  for(const args of [[{},1,'game'],[win,0,'game'],[win,1,'toString'],[win,1,['game']],[win,1,'custom']]){
    assert.equal(await f.guard.confirmTab(...args),false);
  }
  assert.equal(f.dialogs.length,0);
  for(const [kind,warning] of [['game',/断开/],['pending',/重新登录/],['official',/官方/]]){
    const answer=f.guard.confirmTab(win,2,kind);
    assert.equal(await f.guard.confirmTab(win,2,kind),false);
    win.close();
    const d=f.dialogs.at(-1);
    assert.match(d.options.message,/第 2 个/);
    assert.match(d.options.detail,warning);
    assert.equal(d.options.defaultId,0);
    d.answer(1);
    assert.ok(await answer);
  }
  assert.equal(f.dialogs.length,3);
});

test('tab labels use the displayed name with a bound and no control characters or full account numbers',async()=>{
  const f=setup(), win=f.open();
  const action=f.guard.confirmTab(win,1,'game','小号\n\u202e「123456789」'+'甲'.repeat(100));
  assert.equal(f.dialogs[0].options.message,'关闭第 1 个游戏标签「小号1234…'+'甲'.repeat(25)+'」？');
  f.dialogs[0].answer(0);assert.equal(await action,false);
});

function renderer(){
  const text=fs.readFileSync(require.resolve('../app/src/renderer/game.js'),'utf8');
  const body=text.slice(text.indexOf('async function removeTab('),text.indexOf('function switchTab(tabId)'));
  const tabs=[], cleaned=[], dialogs=[], notices=[];
  const context={ tabs,showReminder:(id,text)=>notices.push({id,text}),openSidebar:null,activeTabId:null,clearTimeout,clearInterval,renderTabs(){},
    window:{gameAPI:{debugLog(){}}},refreshMapPlayers(){},syncSpeedDisplay(){},
    guestIdFor:tab=>tab._webview?.guest,clearActivityReminders(){cleaned.push('reminders');},
    shopPanel:{refresh(){},forget(){cleaned.push('shop');}},
    ipcRenderer:{invoke:(...args)=>new Promise((resolve,reject)=>dialogs.push({args,resolve,reject})),
      send:(...args)=>cleaned.push(args)} };
  const close=vm.runInNewContext('('+body+')',context);
  function add(fields={}){
    const index=tabs.length+1;
    const tab={id:'tab-'+index,name:'窗口'+index,index,_webview:{guest:index,stop(){cleaned.push('stop');},removeAllListeners(){}},
      recovery:{dispose(){cleaned.push('dispose');}},...fields};
    tabs.push(tab);return tab;
  }
  return {add,tabs,close,cleaned,dialogs,notices};
}
test('the renderer only disposes the confirmed tab, with no cleanup on cancel, IPC failure or double click',async()=>{
  const f=renderer(), a=f.add(), b=f.add();
  const pending=f.close(b.id);await f.close(b.id);
  assert.deepEqual(f.dialogs.map(d=>d.args),[['confirm-close-tab',2,'game','窗口2',2]]);
  f.dialogs[0].resolve(false);await pending;
  assert.deepEqual(f.notices,[]);
  const failed=f.close(b.id);f.dialogs[1].reject(Error('lost host'));await failed;
  assert.deepEqual(f.tabs,[a,b]);assert.deepEqual(f.cleaned,[]);
  assert.match(f.notices[0].text,/关闭确认失败/);
  const unavailable=f.close(b.id);f.dialogs[2].resolve(null);await unavailable;
  assert.match(f.notices[1].text,/无法显示/);
  assert.deepEqual(f.tabs,[a,b]);assert.deepEqual(f.cleaned,[]);
  const yes=f.close(b.id);f.dialogs[3].resolve(true);await yes;
  assert.deepEqual(f.tabs,[a]);
  assert.deepEqual(f.cleaned,['reminders','dispose',['cancel-account-tab',b.id],'shop','stop']);
});
test('changed tab identity, warning or order invalidates confirmation, even when its index is reused',async()=>{
  for(const change of [t=>{t._webview={guest:1};},t=>{t._webview.guest=3;},t=>{t.index=2;},
    t=>{t.name='新页面';},t=>{t._pendingConfirmation=true;},(t,tabs)=>{tabs[0]={...t};}]){
    const f=renderer(), tab=f.add(), action=f.close(tab.id);
    change(tab,f.tabs);f.dialogs[0].resolve(true);await action;
    assert.equal(f.tabs.length,1);assert.deepEqual(f.cleaned,[]);
    if(f.tabs[0]===tab)assert.match(f.notices[0].text,/已变化，已保留/);
    else assert.deepEqual(f.notices,[]);
  }
});
test('empty login pickers and verified reentry retire without prompting, live tabs still require consent',async()=>{
  const f=renderer(), a=f.add({_webview:null}), b=f.add({_revoked:true}), c=f.add({_authenticated:true});
  await f.close(a.id);await f.close(b.id,true);
  assert.deepEqual(f.tabs,[c]);
  const action=f.close(c.id,true);
  assert.equal(f.dialogs.length,1);
  f.dialogs[0].resolve(false);await action;
  assert.deepEqual(f.tabs,[c]);
});

test('close confirmation is opt-in and follows live preference across windows',async()=>{
  let enabled = false;
  const f=setup(()=>enabled), win=f.open(), other=f.open();
  assert.equal(await f.guard.confirmTab(win,1,'game'),true);
  win.close();
  assert.equal(win.closed,true);
  enabled=true;
  other.close();
  assert.equal(f.dialogs.length,1);
  f.dialogs[0].answer(0);
  await flush();
  enabled=false;
  f.app.quit();
  assert.equal(f.stops(),1);
  assert.equal(f.dialogs.length,1);
});
