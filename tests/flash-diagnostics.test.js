'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {flashDiagnostics}=require('../app/src/main/flash-diagnostics');
const {VisibilityResource}=require('../app/src/main/visibility-resource');
const {diagnostics,exportReport}=require('../app/src/main/diagnostics');
const settings={get:k=>k!=='mailAssist'};
const base='https://res.huoying.qq.com/NarutoBeta11.43Build301/flash/';
const battle=base+'battle/BattlePlugin.swf?token=PRIVATE';
const crew=base+'crew/CrewPlugin.swf';
function setup(t,patch,send=async()=>({body:'test'})){
  const guest=new EventEmitter();
  guest.isDestroyed=()=>false;
  guest.debugger=Object.assign(new EventEmitter(),{sendCommand:send});
  const d=diagnostics();
  const recorder=d.attachFlash(guest);
  const logs=[];
  const r=new VisibilityResource(guest,message=>logs.push(message),{diagnostics:recorder,enabled:settings.get,patch});
  t.after(()=>r.stop());
  return {d,recorder,guest,logs,report:()=>d.report({settings,metrics:[],tabs:1}),
    run:(url,status=200)=>r.respond({requestId:'PRIVATE',responseStatusCode:status,request:{url}})};
}
test('optional display fallback identifies the missing feature and keeps the base panel and cleanup',async t=>{
  for(const [statusFallback,warning] of [['layers','已跳过叠层合并'],['names','扩展名称未加载'],['panel','资源过大']]){
    const panel=statusFallback!=='panel';
    const {logs,run,report}=setup(t,(_bytes,_url,_enabled,record)=>{
      record({panel,cleanup:true,structural:true,statusFallback});
      return Buffer.from('ok');
    });
    await run(battle);
    assert.ok(logs.some(message=>message.includes(warning)));
    const features=JSON.parse(report()).flashTabs[0].resourceAdapters;
    assert.equal(features['战斗特效清理'].status,'loaded');
    assert.equal(features['不良状态显示'].status,panel?'loaded':'unsupported');
  }
});
test('partial battle adaptation, disabled and untriggered components are distinct',async t=>{
  const {run,report}=setup(t,(_bytes,_url,_enabled,record)=>{
    record({panel:false,cleanup:true,structural:true});
    return Buffer.from('ok');
  });
  await run(battle);
  const data=report();
  assert.doesNotMatch(data,/PRIVATE|https:|token=/);
  const {schemaVersion,flashTabs}=JSON.parse(data);
  assert.equal(schemaVersion,2);
  const r=flashTabs[0].resourceAdapters;
  assert.equal(r['不良状态显示'].status,'unsupported');
  assert.equal(r['战斗特效清理'].status,'loaded');
  assert.equal(r['战斗特效清理'].version,'11.43Build301');
  assert.equal(r['邮箱辅助'].status,'disabled');
  assert.equal(r['一键达摩'].status,'notTriggered');
});
test('incompatible crew, network error and failed fallback retain only fixed reasons',async t=>{
  for(const [code,throwing,status,reason] of [[200,false,'unsupported',null],[404,false,'failed','response'],[200,true,'failed','resumeFailed']]){
    const {report,run}=setup(t,()=>null,async command=>{
      if(throwing&&command==='Fetch.continueRequest')throw Error('PRIVATE');
      return {body:'test'};
    });
    await run(crew,code);
    const item=JSON.parse(report()).flashTabs[0].resourceAdapters['转职后原页刷新'];
    assert.equal(item.status,status);
    assert.equal(item.reason,reason);
    assert.equal(item.originalContinued,!throwing);
    assert.doesNotMatch(report(),/PRIVATE/);
  }
});
test('per-tab chronology is bounded and ignores stale requests and untrusted fields',()=>{
  let now=100;
  const d=flashDiagnostics(()=>now);
  const guest=new EventEmitter(),a=d.attach(guest);
  a.step('refreshRequested');
  a.step('PRIVATE');
  const old=a.begin(battle,['PRIVATE','玩家显示']);
  now+=40;
  const finish=a.begin(battle,['玩家显示']);
  assert.equal(d.report(settings).flashTabs[0].resourceAdapters['玩家显示'].status,'pending');
  now+=5;finish('loaded');old('unsupported');
  guest.emit('destroyed');
  a.step('confirmed');
  const b=d.attach(new EventEmitter());
  for(let i=0;i<30;i++)b.step('game');
  const [first,second]=d.report(settings).flashTabs;
  assert.equal(first.closed,true);
  assert.deepEqual(first.transferRecovery,[{event:'refreshRequested',atMs:0}]);
  assert.equal(first.gameLoading.length,0);
  assert.equal(first.resourceAdapters['玩家显示'].durationMs,5);
  assert.equal(first.resourceAdapters['玩家显示'].attempts,2);
  assert.equal(first.resourceAdapters['玩家显示'].status,'loaded');
  assert.equal(second.gameLoading.length,16);
  assert.equal(second.resourceAdapters['玩家显示'].status,'unknown');
  assert.doesNotMatch(JSON.stringify([first,second]),/PRIVATE/);
  for(let i=0;i<15;i++)d.attach(new EventEmitter());
  assert.equal(d.report(settings).flashTabs.length,10);
});
test('local JSON includes loading and transfer steps but shared report and preview omit detailed traces',async t=>{
  const {report,run,recorder}=setup(t,()=>null);
  await run(crew);
  recorder.step('returnedHome');recorder.step('game');
  const json=report();
  assert.match(json,/returnedHome/);
  const shared=require('../app/src/main/error-report').prepareReport(json);
  assert.doesNotMatch(shared.text+shared.url,/returnedHome|flashTabs|11.43Build301/);
  await exportReport({showMessageBox(w,options){
    assert.match(options.detail,/未适配或失败.*1/);
    assert.doesNotMatch(options.detail,/returnedHome/);
    return {response:0};
  }},{},json);
});
test('late completions cannot resurrect evicted tabs, but closing one records interruption',()=>{
  const d=flashDiagnostics(),guest=new EventEmitter(),first=d.attach(guest);
  const old=first.begin(crew,['转职后原页刷新']);
  first.begin(battle,['不良状态显示']);
  for(let i=0;i<10;i++)d.attach(new EventEmitter());
  old('unsupported');first.step('timeout');
  assert.equal(d.report(settings).flashTabs[0].tab,2);
  guest.emit('destroyed');
  const tabs=d.report(settings).flashTabs;
  assert.equal(tabs.length,10);
  assert.equal(tabs[9].tab,1);
  assert.equal(tabs[9].resourceAdapters['不良状态显示'].status,'interrupted');
});
test('diagnostic timeline includes fixed confirmation failures',()=>{
  const d=flashDiagnostics(),tab=d.attach(new EventEmitter());
  const steps=['ambiguous','missingIdentity','checkFailed','loadSlow','loadTimeout','networkError'];
  steps.forEach(tab.step);
  assert.deepEqual(d.report(settings).flashTabs[0].gameLoading.map(x=>x.event),steps);
});
test('battle selection and patching use the same snapshot across response delay',async t=>{
  let active=true;
  const guest=new EventEmitter(),d=flashDiagnostics();
  guest.isDestroyed=()=>false;
  guest.debugger=Object.assign(new EventEmitter(),{sendCommand:async name=>{
    if(name==='Fetch.getResponseBody')active=false;
    return {body:'test'};
  }});
  const resource=new VisibilityResource(guest,()=>{},{diagnostics:d.attach(guest),enabled:()=>active,
    patch:(_bytes,_url,enabled,record)=>{
      record({panel:enabled('battleStatusDisplay'),cleanup:true});
      return Buffer.from('ok');
    }});
  t.after(()=>resource.stop());
  await resource.respond({requestId:'r',responseStatusCode:200,request:{url:battle}});
  assert.equal(active,false);
  assert.equal(d.report(settings).flashTabs[0].resourceAdapters['不良状态显示'].status,'loaded');
});
test('QQ hall records only the live official child frame refresh signal',async t=>{
  const {PlayerVisibility}=require('../app/src/main/player-visibility');
  const guest=new EventEmitter(),events=[];
  guest.isDestroyed=()=>false;
  guest.getURL=()=>'https://minigame.qq.com/';
  guest.debugger=Object.assign(new EventEmitter(),{isAttached:()=>true,sendCommand:async()=>({})});
  const controller=new PlayerVisibility(guest,()=>{},{resource:{diagnostics:{monitor(){},step:k=>events.push(k)}}});
  t.after(()=>controller.stop());
  const emit=(method,payload)=>guest.debugger.emit('message',{},'Runtime.'+method,payload);
  const signal=id=>emit('consoleAPICalled',{type:'info',executionContextId:id,args:[{value:'EasyLauncher:crew-refresh'}]});
  emit('executionContextCreated',{context:{id:2,origin:'https://game.huoying.qq.com',auxData:{isDefault:true}}});
  signal(1);signal(2);
  emit('executionContextDestroyed',{executionContextId:2});
  signal(2);
  assert.deepEqual(events,['refreshRequested']);
});

test('new page ignores late completions and distinguishes prior transfer from current resources',()=>{
 const d=diagnostics(),guest=new EventEmitter(),tab=d.attachFlash(guest);
 tab.monitor(true);
 tab.begin(crew,['转职后原页刷新'])('unsupported',[],true);
 const late=tab.begin(battle,['战斗特效清理']);
 guest.emit('did-start-navigation',{},'',false,true);
 guest.emit('did-start-navigation',{},'',false,true);
 tab.begin(battle,['不良状态显示'])('loaded');
 guest.emit('did-navigate');
 guest.emit('did-start-navigation',{},'',true,true);
 guest.emit('did-start-navigation',{},'',false,false);
 late('loaded');
 const [page]=d.flashStatus(settings).flashTabs;
 assert.equal(page.resourceAdapters['不良状态显示'].status,'loaded');
 assert.equal(page.previousCrew.status,'unsupported');
 assert.equal(page.resourceAdapters['转职后原页刷新'].status,'notTriggered');
 assert.equal(page.resourceAdapters['战斗特效清理'].status,'notTriggered');
 assert.deepEqual(JSON.parse(d.report({settings,metrics:[],tabs:1})).flashTabs,[page]);
});
test('a missing map component does not mask an independently loaded street adapter',async t=>{
 const {run,report}=setup(t,(_bytes,_url,_enabled,record)=>{
  record({street:true,isolated:false,reason:'missingAsset'});
  return Buffer.from('ok');
 });
 await run(base+'player/PlayerPlugin.swf');
 const r=JSON.parse(report()).flashTabs[0].resourceAdapters;
 assert.equal(r['减弱站街特效'].status,'loaded');
 assert.equal(r['屏蔽其他玩家'].reason,'missingAsset');
});
