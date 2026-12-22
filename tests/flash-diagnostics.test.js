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
  const r=new VisibilityResource(guest,()=>{},{diagnostics:recorder,enabled:settings.get,patch});
  t.after(()=>r.stop());
  return {d,recorder,guest,report:()=>d.report({settings,metrics:[],tabs:1}),
    run:(url,status=200)=>r.respond({requestId:'PRIVATE',responseStatusCode:status,request:{url}})};
}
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
