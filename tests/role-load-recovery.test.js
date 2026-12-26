'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {roleLoadRecovery}=require('../app/src/main/role-load-recovery');
const {flashDiagnostics}=require('../app/src/main/flash-diagnostics');
const {OFFICIAL,QQGAME}=require('../app/src/main/game-runtime');
const direct='https://game.huoying.qq.com/main.html?sServerID=1';

function fixture(){
  const service=roleLoadRecovery(), diag=flashDiagnostics(), callbacks=[];
  const session={webRequest:{onErrorOccurred(filter,fn){
    assert.deepEqual(filter.urls,['https://res.huoying.qq.com/NarutoBeta*/*']);
    callbacks.push(fn);
  }}};
  function make(id){
    const guest=Object.assign(new EventEmitter(),{id,session,url:direct,
      getURL:()=>guest.url,isDestroyed:()=>false,isLoadingMainFrame:()=>false});
    const tracker=diag.attach(guest), events=[];
    const step=service.attach(guest,key=>{tracker.step(key);events.push(key);});
    const take=(serial,loaded=false)=>service.take(guest,serial,{hasPlayerModel:()=>loaded});
    return {guest,events,step,take};
  }
  const fail=(webContentsId,error)=>callbacks[0]({webContentsId,error,
    url:'https://res.huoying.qq.com/NarutoBeta11.43Build301/entry.swf?private'});
  const report=()=>diag.report({get:()=>false});
  return {service,session,callbacks,make,fail,report};
}

test('only the first public resource failure per pending guest enters diagnostics',()=>{
  const f=fixture(),a=f.make(1),b=f.make(2);
  assert.equal(f.callbacks.length,1);
  f.fail(1,'net::ERR_CONNECTION_RESET');
  a.step('game');b.step('game');
  f.fail(1,'net::ERR_ABORTED');
  f.fail(1,'other private text');
  f.fail(undefined,'net::ERR_TIMED_OUT');
  f.fail(1,'net::ERR_NAME_NOT_RESOLVED');
  f.fail(1,'net::ERR_TIMED_OUT');
  assert.deepEqual(a.events,['assetDns']);
  assert.deepEqual(b.events,[]);
  assert.deepEqual(a.step('loadSlow'),{serial:1,resourceError:true});
  assert.deepEqual(b.step('loadSlow'),{serial:1,resourceError:false});
  f.service.http(f.session,{statusCode:304,webContentsId:2});
  assert.deepEqual(b.events,[]);
  f.service.http(f.session,{statusCode:503,webContentsId:2});
  assert.deepEqual(b.events,['assetHttp']);
  assert.deepEqual(b.step('loadTimeout'),{serial:1,resourceError:true});
  const report=f.report();
  assert.doesNotMatch(JSON.stringify(report),/qq\.com|private|net::/);
  assert.deepEqual(report.flashTabs.map(t=>t.gameLoading[0].event),['assetDns','assetHttp']);
  a.step('player');b.guest.emit('destroyed');
  f.fail(1,'net::ERR_TIMED_OUT');f.fail(2,'net::ERR_TIMED_OUT');
  assert.deepEqual(a.events,['assetDns']);
  assert.deepEqual(b.events,['assetHttp']);
});

test('one completion observer covers nested HTTP failures only while loading and preserves the preview filter',()=>{
  const versions=[],events=[],filters=[];
  const service=roleLoadRecovery(version=>versions.push(version));
  let completed;
  const session={webRequest:{onCompleted(filter,fn){filters.push(filter.urls);completed=fn;}}};
  const a=Object.assign(new EventEmitter(),{id:1,session});
  const b=Object.assign(new EventEmitter(),{id:2,session});
  const first=service.attach(a,id=>events.push([1,id]));
  const second=service.attach(b,id=>events.push([2,id]));
  const root='https://res.huoying.qq.com/NarutoBeta11.43Build301/';
  const http=(id,path,status)=>completed({webContentsId:id,statusCode:status,url:root+path});
  assert.equal(filters.length,1);
  assert.equal(filters[0].length,2);
  first('game');second('game');
  assert.deepEqual(filters.at(-1),['https://res.huoying.qq.com/NarutoBeta*/*']);
  http(1,'flash/other.swf',200);
  http(2,'resource.cfg-extra',200);
  http(1,'entry.swf',503);
  http(2,'flash/module.swf?ignored',404);
  assert.deepEqual(events,[[1,'assetHttp'],[2,'assetHttp']]);
  assert.deepEqual(versions,[]);
  first('player');
  assert.equal(filters.length,2);
  http(2,'entry.swf?cache=no',200);
  b.emit('destroyed');
  assert.deepEqual(filters[2],filters[0]);
  http(1,'resource.cfg',200);
  http(2,'flash/other.swf',500);
  assert.deepEqual(versions,['NarutoBeta11.43Build301','NarutoBeta11.43Build301']);
  assert.equal(events.length,2);
});

test('Flash reports an empty or truncated response separately from disconnection, abort and timeout',()=>{
  const f=fixture(),a=f.make(1);
  for(const [code,key] of [
    ['ERR_CONTENT_LENGTH_MISMATCH','assetIncomplete'],
    ['ERR_INCOMPLETE_CHUNKED_ENCODING','assetIncomplete'],
    ['ERR_EMPTY_RESPONSE','assetIncomplete'],
    ['ERR_CONNECTION_REFUSED','assetConnection'],
    ['ERR_CONNECTION_TIMED_OUT','assetTimeout'],
    ['ERR_NETWORK_CHANGED','assetOffline']
  ]){
    a.step('game');
    f.fail(1,'net::ERR_ABORTED');
    f.fail(1,'net::'+code);
    assert.equal(a.step('loadSlow').resourceError,true);
    assert.equal(a.events.at(-1),key);
    assert.equal(f.report().flashTabs[0].gameLoading.at(-1).event,key);
    a.step('player');
    assert.equal(a.step('loadTimeout'),undefined);
  }
});

test('manual recovery is offered only for a stalled direct page, once, and never after the player appears',()=>{
  const f=fixture(),a=f.make(1);
  assert.equal(a.step('loadTimeout'),undefined);
  a.step('game');
  assert.equal(a.take(1),false);
  const {serial}=a.step('loadSlow');
  assert.equal(a.take(serial,true),false);
  assert.equal(a.take(undefined),false);
  a.guest.isLoadingMainFrame=()=>true;
  assert.equal(a.take(serial),false);
  a.guest.isLoadingMainFrame=()=>false;
  assert.equal(a.take(serial),true);
  assert.equal(a.take(serial),false);
  for(const url of [QQGAME,OFFICIAL,'https://game.huoying.qq.com.example.com/main.html?sServerID=1']){
    a.guest.url=url;a.step('game');
    assert.equal(a.step('loadSlow'),undefined);
    assert.equal(a.step('loadTimeout'),undefined);
  }
});

test('the same URL after refresh is a new attempt and terminal events discard old offers',()=>{
  for(const terminal of ['player','confirmed','timeout','failed','pluginCrash','rendererExit','destroyed']){
    const f=fixture(),a=f.make(1);
    a.step('game');
    f.fail(1,'net::ERR_INTERNET_DISCONNECTED');
    const first=a.step('loadSlow');
    a.guest.emit('did-start-navigation',{},direct,false,true);
    assert.equal(a.take(first.serial),false);
    a.step('game');
    const next=a.step('loadSlow');
    assert.notEqual(first.serial,next.serial);
    assert.equal(next.resourceError,false);
    assert.equal(a.take(first.serial),false);
    if(terminal==='destroyed')a.guest.emit('destroyed');
    else a.step(terminal);
    f.fail(1,'net::ERR_CONNECTION_CLOSED');
    assert.deepEqual(a.events,['assetOffline']);
    assert.equal(a.take(next.serial),false);
    assert.equal(a.step('loadTimeout'),undefined);
  }
});
