'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Accounts } = require('../app/src/main/accounts');
const { Vault } = require('../app/src/main/vault');
const context = {window:{EasyWeeklyPower:require('../app/src/shared/weekly-power')}};
vm.runInNewContext(fs.readFileSync(require.resolve('../app/src/renderer/account-cards'),'utf8'),context);
const {groupHtml,findTab} = context.window.EasyAccountCards;
const cards = [
  {id:'a',qq:'123456789',zoneId:'1',groupId:'g',windowName:'alpha'},
  {id:'b',qq:'123456789',zoneId:'2',groupId:'g',windowName:'Beta',pinned:true},
  {id:'c',qq:'987654321',zoneId:'3',groupId:'h',zoneName:'三区',windowName:'<测试>'}
];
const groups = [{id:'g',name:'默认'},{id:'h',name:'日常'}];
test('the local upgrade action is visibly pending, never marked as a verified login', () => {
  const list=groupHtml(groups,[{...cards[0],originalLoginStored:true,canVerifyLegacy:true,canContinueLocal:true}],new Map());
  assert.match(list,/本机待续登/);
  assert.match(list,/验证并进入/);
  assert.doesNotMatch(list,/已记住此设备|已登录|originalRevision/);
});

test('original record without a matching profile is distinguished from an officially recognized browser', () => {
  const list = groupHtml(groups, [
    {...cards[0],originalLoginStored:true,canVerifyLegacy:true},
    {...cards[1],originalLoginStored:true},
    {...cards[2],deviceRemembered:true,originalLoginStored:true}
  ], new Map());
  assert.equal((list.match(/验证并进入/g)||[]).length,1);
  assert.match(list,/旧记录保留/);
  assert.match(list,/旧版待验证/);
  assert.match(list,/已记住此设备/);
  assert.equal((list.match(/data-clear-cred-id/g)||[]).length,3);
});

test('explicit in-place role verification coalesces two steps but never opts in a batch, changed or closed tab', async () => {
  const source = fs.readFileSync(require.resolve('../app/src/renderer/game'),'utf8');
  const start = source.indexOf('async function createWebview(');
  const end = source.indexOf('      tab._officialEntry = plan.entry;',start);
  assert.ok(start > 0 && end > start);
  for (const option of ['explicit','batch','other source','closed','changed','identity']) {
    const tab = {id:'tab-10-1',_pendingAccount:{...cards[0],canVerifyLegacy:true,chooseFreshLogin:option==='identity'}};
    const calls=[], tabs=[tab];
    const prepareAccount = async(id,card,target,mode) => {
      calls.push(mode);
      if(option==='closed') tabs.pop();
      return {chooseLogin:true,verifyLegacy:option!=='changed',sameAccountZone:option==='other source'?'2':undefined};
    };
    const create = vm.runInNewContext(source.slice(start,end)+'} createWebview;',{
      window:{gameAPI:{prepareAccount}},tabs,openSidebar:null,
      watchGameLoad(){},setGameLoadError(){},ipcRenderer:{send(){}}
    });
    await create(tab,option==='batch'?undefined:'resume-local');
    assert.deepEqual(calls,option==='explicit'?[undefined,'verify-legacy']:[undefined]);
  }
});

test('search expands matches without exposing hidden group launch or altering the source order', () => {
  const view = search => groupHtml(groups,cards,new Map(),{search});
  assert.ok(view('').indexOf('Beta') < view('').indexOf('alpha'));
  assert.equal(cards[0].id,'a');
  for (const search of ['三区','3区','９８７６','日常','测试']) {
    const rendered = view(search);
    assert.match(rendered,/&lt;测试&gt;/);
    assert.match(rendered,/data-launch-group="h" disabled/);
    assert.doesNotMatch(rendered,/alpha| hidden|<测试>/);
  }
  assert.match(view('beta'),/Beta/);
  assert.match(view('unknown'),/没有匹配/);
});
test('reuse a live tab by confirmed role or pending target, never a different zone', () => {
  const tab = {_account:cards[0]};
  assert.equal(findTab([tab],cards[0]),tab);
  assert.equal(findTab([{...tab,_chooseLogin:true}],cards[0]),undefined);
  assert.equal(findTab([tab],cards[1]),undefined);
  tab._identity={qq:'0123456789',zoneId:'2'};
  assert.equal(findTab([tab],cards[0]),undefined);
  assert.equal(findTab([tab],cards[1]),tab);
  for (const key of ['_loadError','_revoked']) assert.equal(findTab([{...tab,[key]:true}],cards[1]),undefined);
});
test('batch moves are atomic and sanitized backups preserve pins and login dates only', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'library-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file = path.join(dir,'accounts.enc');
  const vault = new Vault(file, key=>key);
  const a = new Accounts(vault,{format:4,accounts:cards,groups,passwords:{'123456789':'SECRET'}});
  a.updateGroup('pin',{accountId:'a',pinned:true});
  a.recordRole('123456789','1','一区');
  const date = a.find('a').lastLoginAt;
  assert.ok(date>0);
  for (const ids of [['a','missing'],['a','a'],[]]) assert.throws(()=>a.updateGroup('moveMany',{groupId:'h',ids}));
  assert.equal(a.find('a').groupId,'g');
  a.updateGroup('moveMany',{groupId:'h',ids:['a','b']});
  assert.ok(a.all().every(item=>item.groupId==='h'));
  vault.backup();
  const backup = path.join(dir,fs.readdirSync(dir).find(n=>n.endsWith('.bak')));
  assert.doesNotMatch(JSON.stringify(vault.readEncrypted(backup)),/SECRET|browserPartition/);
  fs.copyFileSync(backup,file);
  const restored = new Accounts(vault,await vault.readForStartup(async()=>{}));
  assert.equal(restored.find('a').lastLoginAt,date);
  assert.equal(restored.find('a').pinned,true);
  assert.deepEqual(restored.passwords,{});
});

test('remembered role reuse requires the bound session and respects re-login',()=>{
  const {OfficialSessions}=require('../app/src/main/official-sessions');
  const session={};
  const sessions=new OfficialSessions({findZone:()=>({browserPartition:'bound'})},()=>session);
  const ctx={unverified:new Set()};
  sessions.live.set('bound',ctx);
  const guests=[session,{}].map((session,id)=>({session,id,isDestroyed:()=>false}));
  const tabs=guests.map(g=>({_identity:cards[0],_webview:{getWebContentsId:()=>g.id}}));
  const card=()=>sessions.cardForWindow(cards[0],guests);
  assert.equal(findTab([tabs[1]],card()),undefined);
  assert.equal(findTab(tabs,card()),tabs[0]);
  const snapshot=card();
  ctx.unverified.add(1);
  assert.equal(snapshot.pending,false);
  assert.equal(card().pending,true);
  assert.deepEqual(card().reusableGuests,[]);
  assert.equal(findTab(tabs,card()),undefined);
});

test('unconfirmed account card offers manual cleanup without claiming a remembered login', () => {
  const html = groupHtml(groups,[{...cards[0],loginNeedsReview:true}],new Map(),{});
  assert.match(html,/登录待确认/);
  assert.match(html,/手动清理/);
  assert.match(html,/data-clear-cred-id="a"/);
  assert.doesNotMatch(html,/已记住此设备/);
});

test('re-entry is only offered on the active previously confirmed role outside batch selection', () => {
  const active = { _returnCard:"a", _lastConfirmed:cards[0], _account:cards[0], _pendingConfirmation:true };
  const render = extra => groupHtml(groups,cards,new Map(),{tabs:[active],active,...extra});
  assert.match(render(), /data-reenter="a"/);
  assert.doesNotMatch(render(), /data-reenter="[bc]"/);
  assert.doesNotMatch(render({selected:new Set()}), /data-reenter/);
  assert.doesNotMatch(render({active:{...active,_revoked:true}}), /data-reenter/);
  assert.doesNotMatch(render({active:{_account:cards[0]}}), /data-reenter/);
});

test('a pending official return shows re-entry only for the previous role without marking it signed in', () => {
  const source = fs.readFileSync(require.resolve('../app/src/renderer/game'), 'utf8');
  const start = source.indexOf("ipcRenderer.on('game-authenticated'");
  const end = source.indexOf("if (openSidebar === 'accounts')", start);
  const active = {};
  let notify;
  vm.runInNewContext(source.slice(start,end) + '});', {
    ipcRenderer:{on:(_,callback)=>{notify=callback;}}, tabs:[active], guestIdFor:()=>5, renderLoginBars:()=>{}
  });
  notify(null,5,cards[0]);
  notify(null,5,null,false,true);
  notify(null,5,null,false,true);
  assert.equal(active._authenticated,false);
  assert.equal(active._identity,null);
  assert.doesNotMatch(groupHtml(groups,cards,new Map(),{tabs:[active],active}),/data-reenter/);
  active._returnCard = 'a';
  const html = groupHtml(groups,cards,new Map(),{tabs:[active],active});
  assert.match(html,/data-reenter="a"/);
  assert.doesNotMatch(html,/data-reenter="[bc]"|已登录/);
});

function promptFixture() {
  const source = fs.readFileSync(require.resolve('../app/src/renderer/game'), 'utf8');
  const start = source.indexOf('const roleLoadBar =');
  const end = source.indexOf('function renderRecovery()', start);
  const old = {id:'source', guest:4, _pendingConfirmation:true, _lastConfirmed:cards[0]};
  const other = {id:'other', guest:6, _authenticated:true, _identity:cards[1]};
  const tabs = [old,other], removed = [], requests = [], handlers = {}, label = {};
  const bar = {hidden:true,querySelector:()=>label}, now = {}, later = {};
  const safety = {hidden:true}, dismiss = {};
  const roleLoad = {hidden:true,querySelector:()=>label}, recover = {}, wait = {};
  const navigation=[], reminders=[], network={onLine:true};
  const elements = {'role-load-bar':roleLoad,'role-load-open':recover,'role-load-wait':wait,'reentry-bar':bar,'reentry-now':now,'reentry-later':later,
    'login-safety-bar':safety,'login-safety-close':dismiss};
  let active = old;
  const render = vm.runInNewContext(source.slice(start,end)+'\nrenderLoginBars;', {
    document:{getElementById:id=>elements[id]}, ipcRenderer:{on:(id,fn)=>{handlers[id]=fn;},invoke:async(...args)=>{navigation.push(args);}},
    navigator:network,showReminder:(...args)=>reminders.push(args),
    window:context.window,openSidebar:null,watchGameLoad:()=>{},tabs, accounts:cards, activeTab:()=>active, guestIdFor:t=>t?.guest,
    syncGuestResize:()=>{}, setSidebar:()=>{}, accountTabName:()=> 'role',
    switchTab:id=>{active=tabs.find(t=>t.id===id);},removeTab:id=>removed.push(id),
    addTab:(name,account,mode)=>{requests.push([account.id,mode.reentryGuest]);const tab={id:'new',guest:5};tabs.push(tab);return tab;}
  });
  return {bar,label,now,later,safety,dismiss,old,other,tabs,removed,requests,
    roleLoad,recover,wait,navigation,reminders,network,notice:handlers['role-load-notice'],
    select:tab=>{active=tab;render();},offer:()=>handlers['reentry-offer'](null,4,cards[0].id),
    finish:(id=5)=>handlers['reentry-complete'](null,4,id)};
}

test('a slow direct tab keeps its original guest and offers an explicit official route, never an automatic redirect',async()=>{
  const f=promptFixture();
  f.old._webview={};
  f.old._officialEntry='https://huoying.qq.com/';
  f.select(f.other);
  f.notice(null,4,'loadSlow',{serial:4,resourceError:false});
  assert.equal(f.roleLoad.hidden,true);
  f.select(f.old);
  assert.equal(f.roleLoad.hidden,false);
  assert.match(f.label.textContent,/角色还没加载/);
  f.wait.onclick();
  assert.equal(f.roleLoad.hidden,true);
  f.notice(null,4,'loadTimeout',{serial:4,resourceError:true});
  assert.match(f.label.textContent,/资源加载出错/);
  assert.deepEqual(f.navigation,[]);
  f.network.onLine=false;
  await f.recover.onclick();
  assert.equal(f.roleLoad.hidden,false);
  assert.deepEqual(f.navigation,[]);
  assert.match(f.reminders[0][1],/网络已断开/);
  f.network.onLine=true;
  await Promise.all([f.recover.onclick(),f.recover.onclick()]);
  assert.deepEqual(f.navigation,[['open-official-login',4,f.old._officialEntry,undefined,4]]);
  assert.equal(f.roleLoad.hidden,true);
  assert.deepEqual(f.requests,[]);
});

test('a late player, logout or switch cannot send a stale recovery into the active tab',async()=>{
  for (const event of ['player','switch','revoked','error']){
    const f=promptFixture();
    f.old._webview={};
    f.old._officialEntry='https://huoying.qq.com/';
    f.notice(null,4,'loadSlow',{serial:1,resourceError:false});
    if(event==='player')f.notice(null,4,'player');
    if(event==='switch')f.select(f.other);
    if(event==='revoked')f.old._revoked=true;
    if(event==='error')f.old._loadError='failed';
    await f.recover.onclick();
    assert.deepEqual(f.navigation,[]);
  }
});

test('the banner follows the active role and stays dismissed when switching tabs', () => {
  const f = promptFixture();
  f.select(f.other);
  f.offer();
  assert.ok(f.bar.hidden);
  f.select(f.old);
  assert.equal(f.bar.hidden,false);
  assert.match(f.label.textContent,/1 区/);
  f.later.onclick();
  f.select(f.other);
  f.select(f.old);
  assert.ok(f.bar.hidden);
  assert.deepEqual(f.requests,[]);
  assert.deepEqual(f.removed,[]);
});

test('scan reminder also covers direct login and dismissal only lasts for its tab', () => {
  const f = promptFixture();
  f.old._webview = {};
  f.select(f.old);
  assert.equal(f.safety.hidden,false);
  f.dismiss.onclick();
  assert.ok(f.safety.hidden);
  f.other._webview = {};
  f.select(f.other);
  assert.ok(f.safety.hidden);
  f.other._authenticated = false;
  f.select(f.other);
  assert.equal(f.safety.hidden,false);
  f.select(f.old);
  assert.ok(f.safety.hidden);
  f.select(f.other);
  assert.equal(f.safety.hidden,false);
  f.other._authenticated = true;
  f.select(f.other);
  assert.ok(f.safety.hidden);
  f.select(null);
  f.dismiss.onclick();
  assert.deepEqual(f.requests,[]);
  assert.deepEqual(f.removed,[]);
});

test('scan reminder gives way to re-entry, errors, recovery and revoked logins', () => {
  const f = promptFixture();
  f.old._webview = {};
  f.offer();
  assert.equal(f.bar.hidden,false);
  assert.ok(f.safety.hidden);
  f.later.onclick();
  assert.equal(f.safety.hidden,false);
  for (const blocked of [{_loadError:'failed'}, {recovery:{state:{}}}, {_revoked:true}, {_chooseLogin:true}, {_webview:null}]) {
    f.select({...f.old,...blocked});
    assert.ok(f.safety.hidden);
    f.select(f.old);
    assert.equal(f.safety.hidden,false);
  }
  f.select(null);
  assert.ok(f.safety.hidden);
});

test('login choice keeps its warning separate from zone text and submits each choice once', () => {
  const source = fs.readFileSync(require.resolve('../app/src/renderer/game'), 'utf8');
  const start = source.indexOf('const loginChoice =');
  const end = source.indexOf('function setGameLoadError', start);
  const tab = {id:'active',_chooseLogin:true,_account:{zoneName:'<测试区>'}};
  const heading = {}, legacy = {}, same = {querySelector:()=>heading};
  const calls = [], zone = {};
  let click;
  const choice = {addEventListener:(name,fn)=>{if (name === 'click') click = fn;}};
  const render = vm.runInNewContext(source.slice(start,end)+'\nrenderGameLoadError;', {
    document:{getElementById:id=>({'login-choice':choice,'login-zone':zone,'login-legacy':legacy,'login-same-qq':same})[id]},
    tabs:[tab], activeTabId:tab.id, gameLoadError:{}, renderRecovery:()=>{},
    createWebview:(target,mode)=>calls.push([target.id,mode])
  });
  render();
  assert.equal(choice.hidden,false);
  assert.ok(legacy.hidden && same.hidden);
  tab._account.originalLoginStored=true;
  tab._account.originalLoginReason='未找到旧版区服目录';
  render();
  assert.match(zone.textContent,/未找到旧版区服目录.*无需点/);
  tab._verifyLegacy = true;
  tab._account.chooseFreshLogin=true;
  render();
  assert.match(zone.textContent,/记住此设备.*同一角色/);
  delete tab._account.chooseFreshLogin;
  tab._sameAccountZone = '123';
  render();
  assert.ok(!legacy.hidden && !same.hidden);
  assert.doesNotMatch(zone.textContent,/未找到旧版区服目录/);
  assert.match(heading.textContent,/123 区/);
  assert.equal(zone.hidden,false);
  assert.match(zone.textContent,/<测试区>/);
  tab._account = null;
  render();
  assert.ok(zone.hidden);
  assert.equal(zone.textContent,'');
  click({target:{closest:()=>null}});
  for (const mode of ['temporary','remember']) {
    tab._chooseLogin = true;
    const event = {target:{closest:selector=>selector === 'button' && {dataset:{mode}}}};
    click(event);
    click(event);
    render();
    assert.ok(choice.hidden);
  }
  assert.deepEqual(calls,[['active','temporary'],['active','remember']]);
});

test('one new tab per offer and only the retired original closes after binding confirmation', () => {
  const f = promptFixture();
  f.offer();
  f.now.onclick();
  f.select(f.old);
  f.offer();
  f.now.onclick();
  assert.deepEqual(f.requests,[['a',4]]);
  assert.ok(f.bar.hidden);
  f.finish();
  const next = f.tabs[2];
  next._authenticated = true;
  f.finish();
  assert.deepEqual(f.removed,[]);
  f.old._revoked = true;
  f.old._pendingConfirmation = false;
  f.finish(6);
  assert.deepEqual(f.removed,[]);
  f.select(f.other);
  f.finish();
  assert.deepEqual(f.removed,['source']);
});

test('a revoked, unconfirmed or unrelated destination cannot close a return page', () => {
  const f = promptFixture();
  f.offer();
  f.now.onclick();
  f.old._revoked = true;
  f.old._pendingConfirmation = false;
  f.finish();
  Object.assign(f.tabs[2],{_authenticated:true,_revoked:true});
  f.finish();
  assert.deepEqual(f.removed,[]);
});

test('one primary action per card: enter, switch, current or re-enter', () => {
  const active = { _identity:cards[0], _lastConfirmed:cards[0], _authenticated:true };
  const other = { _identity:cards[1], _authenticated:true };
  const render = (card, current) => context.window.EasyAccountCards.html([card],{tabs:[active,other], active:current});
  const primary = (card, current) => {
    const html = render(card,current);
    const buttons = html.match(/<button[^>]*account-sidebar-action-btn open[^>]*>[^<]+<\/button>/g);
    assert.equal(buttons.length,1);
    assert.doesNotMatch(html.split('account-sidebar-actions')[0],/data-reenter/);
    return buttons[0];
  };
  assert.match(primary(cards[2],active),/data-open-id="c"[^>]*>进入/);
  assert.match(primary(cards[1],active),/data-open-id="b"[^>]*>切换/);
  assert.match(primary(cards[0],active),/disabled>当前角色/);
  assert.match(primary(cards[0],other),/data-open-id="a"[^>]*>切换/);
  assert.match(primary(cards[1],other),/disabled>当前角色/);
  assert.match(primary(cards[0],undefined),/>切换/);
  active._authenticated = false;
  active._identity = null;
  active._pendingConfirmation = true;
  assert.doesNotMatch(primary(cards[0],active),/data-reenter/);
  active._returnCard = 'a';
  assert.match(primary({...cards[0],qq:'o00123456789'},active),/data-reenter/);
  const button = primary(cards[0],active);
  assert.match(button,/data-reenter="a"[^>]*>重进/);
  assert.doesNotMatch(button,/disabled|data-open-id/);
  assert.match(context.window.EasyAccountCards.html([cards[0]]),/>进入/);
});

test('switch back to a manually signed-in pending role before offering re-entry', () => {
  const role = {...cards[0],loginNeedsReview:true};
  const pending = {_returnCard:"a",_lastConfirmed:cards[0],_pendingConfirmation:true};
  const other = {_identity:cards[1],_authenticated:true};
  const tabs = [pending,other];
  const render = active => context.window.EasyAccountCards.html([role],{tabs,active});
  assert.equal(findTab(tabs,role),pending);
  assert.match(render(other),/data-open-id="a"[^>]*>切换/);
  assert.match(render(pending),/data-reenter="a"[^>]*>重进/);
  assert.equal(findTab(tabs,{...role,deviceRemembered:true,pending:true}),undefined);
  pending._revoked = true;
  assert.equal(findTab(tabs,role),undefined);
});

test('retry reloads a failed replacement instead of creating another session', () => {
  const f = promptFixture();
  f.offer();
  f.now.onclick();
  let reloads = 0;
  Object.assign(f.tabs[2],{_loadError:'failed',_webview:{reload:assert.fail},recovery:{refresh(){reloads++;}}});
  f.select(f.old);
  f.offer();
  f.now.onclick();
  assert.equal(reloads,1);
  assert.equal(f.requests.length,1);
});

test('1.4.1 migration: a failed remembered login can return to its own tab without opening a competing session', async () => {
  const {OfficialSessions} = require('../app/src/main/official-sessions');
  const {OFFICIAL} = require('../app/src/main/game-runtime');
  const legacy = {format:4, accounts:cards, groups, passwords:{}, qqLogins:{[cards[0].qq]:{savedAt:1}}};
  const accounts = new Accounts({write(){}},legacy);
  const role = accounts.find('a'), owner = {}, session = {};
  const sessions = new OfficialSessions(accounts,()=>session,()=>{},()=>{});
  assert.equal(accounts.pick('a').loginNeedsReview,undefined);
  const plan = sessions.prepare(owner,'tab-1-1',role,role,'remember',OFFICIAL);
  assert.equal(plan.url,OFFICIAL);
  assert.ok(sessions.authorize(owner,plan.partition,plan.url));
  const ctx = sessions.attach(owner,session);
  const guest = {id:42,session,isDestroyed:()=>false};
  assert.ok(sessions.markUnverified(ctx,guest));
  const view = () => sessions.cardForWindow(accounts.pick('a'),[guest]);
  const tab = {_account:cards[0], _pendingConfirmation:true, _loadError:'timeout',
    _webview:{getWebContentsId:()=>guest.id}};
  assert.equal(view().loginNeedsReview,true);
  assert.throws(()=>sessions.prepare(owner,'tab-1-2',role,role,'remember',OFFICIAL),/登录/);
  assert.equal(findTab([tab],view()),tab);
  assert.match(context.window.EasyAccountCards.html([view()],{tabs:[tab],active:tab}),/>重试登录</);
  assert.equal(findTab([tab],sessions.cardForWindow(accounts.pick('a'),[])),undefined);
  assert.equal(findTab([tab],sessions.cardForWindow(accounts.pick('b'),[guest])),undefined);
  assert.equal(findTab([{...tab,_revoked:true}],view()),undefined);
  assert.equal(findTab([{...tab,_webview:{getWebContentsId:()=>43}}],view()),undefined);
  assert.equal(JSON.stringify(view()).includes(plan.partition),false);
  assert.ok(sessions.confirm(ctx,role.qq,role.zoneId,'一区',null,guest));
  assert.equal(view().deviceRemembered,true);
  assert.equal(view().loginNeedsReview,undefined);
  assert.equal(findTab([tab],view()),undefined);
  await sessions.release(ctx,undefined,guest);
});

test('manual login retry targets the failed guest exactly once and ignores stale clicks', () => {
  const source = fs.readFileSync(require.resolve('../app/src/renderer/game'),'utf8');
  const start = source.indexOf("const retry = target.closest('[data-retry-login]')");
  const end = source.indexOf("const reenter = target.closest('[data-reenter]')",start);
  assert.ok(start>0 && end>start);
  const card = {...cards[0],loginNeedsReview:true,loginGuests:[42]};
  const tab = {id:'original',_account:card,_pendingConfirmation:true,_loadError:'timeout',
    _officialEntry:'https://huoying.qq.com/',_webview:{getWebContentsId:()=>42}};
  const calls=[];
  const click = vm.runInNewContext('(()=>{'+source.slice(start,end)+'})',{
    window:{...context.window,gameAPI:{getAccounts(){}}},
    target:{closest:()=>({dataset:{retryLogin:card.id}})},tabs:[tab],accounts:[card],
    switchTab:id=>assert.equal(id,tab.id),setSidebar:()=>{},watchGameLoad:t=>{t._loadError='';},
    guestIdFor:t=>t._webview.getWebContentsId(),ipcRenderer:{invoke:async(...args)=>calls.push(args)}
  });
  click();
  click();
  assert.deepEqual(calls,[['open-official-login',42,tab._officialEntry,card.id]]);
  tab._loadError='failed';
  tab._revoked=true;
  click();
  assert.equal(calls.length,1);
});

test('mixed upgrade card counts contain no identities and distinguish login prompts',()=>{
 const {cardStates,loginHistory,describeLogin}=require('../app/src/main/login-diagnostics');
 const {OfficialSessions}=require('../app/src/main/official-sessions');
 const items=[{}, {legacyLogin:'candidate',heldPartition:'P'}, {legacyLogin:'candidate',originalRevision:2},
  {browserPartition:'PRIVATE'},{heldPartition:'PRIVATE'},{}].map((c,i)=>({...c,id:String(i),qq:'',zoneId:String(i)}));
 const accounts={items,find:id=>items.find(x=>x.id===id),retained141:new Set(),originalStatus:new Map(),view:Accounts.prototype.view,passwords:{}};
 const sessions=new OfficialSessions(accounts);
 const summary=()=>loginHistory().summary({cardStates:[...cardStates(accounts,sessions),'PRIVATE']});
 const report=summary();
 assert.deepEqual(report.cardCounts,{missing:2,review:1,legacy:1,local:1,saved:1,stored:0});
 sessions.live.set('P',{unverified:new Set()});
 sessions.pendingUnlinks.add('PRIVATE');
 assert.deepEqual(summary().cardCounts,{missing:3,review:2,legacy:0,local:1,saved:0,stored:0});
 assert.doesNotMatch(JSON.stringify(report),/PRIVATE/);
 assert.match(describeLogin(report).join(''),/官方登录 2/);
 const html=groupHtml(groups,[cards[0],{...cards[1],canVerifyLegacy:true}],new Map());
 assert.match(html,/此角色没有可直接使用的本机登录记录/);
 assert.match(html,/是否需要扫码由官方页面决定/);
});

test('one direct 1.4.1 upgrade distinguishes a pending role, missing login and missing browser',()=>{
 const {inspectUpgrade,rolePartition}=require('../app/src/main/legacy-profile');
 const {OfficialSessions}=require('../app/src/main/official-sessions');
 const {cardStates,loginHistory}=require('../app/src/main/login-diagnostics');
 const items=cards.map((c,i)=>({...c,qq:String(11111111+i)}));
 const saved={format:4,accounts:items,groups,qqLogins:{11111111:{},11111113:{}}};
 const disk=items.slice(0,2).map(rolePartition);
 const inspection=inspectUpgrade(saved,disk,()=>true);
 assert.equal(inspection.state,'retained');
 const accounts=new Accounts({write(){}},saved,disk,inspection.candidates,inspection.preserve);
 const report=loginHistory().summary({upgrade:inspection.state,localChecks:[...accounts.originalStatus.values()],
  cardStates:cardStates(accounts,new OfficialSessions(accounts))});
 assert.deepEqual(report.cardCounts,{legacy:1,stored:1,missing:1,saved:0,review:0,local:0});
 assert.ok(report.localChecks.includes('localNoRecord'));
 assert.doesNotMatch(JSON.stringify(report),/1111111|persist:/);
 const [pending,missing,stored]=accounts.items.map(c=>accounts.view(c));
 assert.ok(pending.originalLoginReason);
 assert.match(missing.originalLoginReason,/原版账号库中未匹配/);
 assert.ok(stored.originalLoginReason);
});

test('card hints use only the individual reason, with a neutral fallback and no HTML injection',()=>{
 const render=card=>groupHtml(groups,[{...cards[0],...card}],new Map());
 const title=html=>html.match(/class="credential-status" title="([^"]*)"/)[1];
 const plain=render({});
 assert.match(plain,/需扫码登录/);
 const fallback='此角色没有可直接使用的本机登录记录。请在官方页面扫码，也可选择页面提供的其他登录方式。';
 assert.equal(title(plain),fallback);
 assert.ok(plain.includes('tabindex="0" role="note" aria-label="需扫码登录。'+fallback+'"'));
 for(const code of ['localNoRecord','localOtherZone','localInactive']){
  const reason=require('../app/src/main/login-diagnostics').localStatusLabel(code);
  assert.equal(title(render({originalLoginReason:reason})),reason+'。'+fallback);
 }
 const reason='区服未匹配"><b>test</b>';
 const list=groupHtml(groups,[{...cards[0],originalLoginReason:reason},
  {...cards[1],canVerifyLegacy:true,originalLoginReason:'旧记录身份无法确认'}],new Map());
 const hints=[...list.matchAll(/class="credential-status" title="([^"]*)"/g)].map(m=>m[1]);
 assert.equal(hints.filter(h=>h.includes('旧记录身份无法确认')).length,1);
 assert.equal(hints.filter(h=>h==='区服未匹配&quot;&gt;&lt;b&gt;test&lt;/b&gt;。'+fallback).length,1);
 assert.doesNotMatch(list,/<b>test/);
 for(const [state,expected,label] of [
  [{deviceRemembered:true},'saved','已记住此设备'],
  [{loginNeedsReview:true},'review','登录待确认'],
  [{canVerifyLegacy:true,canContinueLocal:true},'local','本机待续登']
 ]){
  const html=render({...state,originalLoginReason:reason});
  assert.ok(html.includes('class="credential-dot '+expected+'" aria-hidden="true"></span>'+label+'</span>'));
  assert.doesNotMatch(html,/需扫码登录|区服未匹配/);
 }
});

test('旧记录身份不明确的卡片提示选择登录',()=>{
  const html=groupHtml(groups,[{...cards[0],canVerifyLegacy:true,chooseFreshLogin:true}],new Map());
  assert.match(html,/选择登录/);
  assert.doesNotMatch(html,/验证并进入/);
});
