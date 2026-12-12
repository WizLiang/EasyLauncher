'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const rows=require('../app/src/main/tab-resources');

test('shared renderer counted once, plugin totals separate and missing metrics unknown',()=>{
  const guests=[1,1,2].map((pid,id)=>({id,isDestroyed:()=>false,getOSProcessId:()=>pid}));
  const metrics=['Tab','Pepper Plugin','PPAPI Plugin'].map((type,i)=>({type,pid:[1,3,4][i],cpu:{percentCPUUsage:2},memory:{workingSetSize:1024}}));
  assert.deepEqual(rows(guests,metrics),[
    {ids:[0,1],cpu:2,kb:1024},{ids:[2],cpu:null,kb:null},{ids:[],cpu:4,kb:2048}
  ]);
});

test('collapsed panel never polls and ignores a pending result',async()=>{
  let open=false,calls=0,timer,output;
  const context={window:{},setTimeout:(fn,delay)=>{timer=delay;},clearTimeout:()=>{timer=null;}};
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../app/src/renderer/tab-resources'),'utf8'),context);
  const refresh=context.window.createResourceMonitor({visible:()=>open,sample:()=>{calls++;return [];},render:text=>{output=text;}});
  refresh();
  assert.equal(calls,0);
  open=true;
  refresh();
  open=false;
  refresh();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(output,undefined);
  assert.equal(timer,null);
  open=true;
  refresh();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(timer,2500);
  assert.equal(output,'暂无数据');
});

test('main shares the sampling budget across windows',()=>{
  let now=0,calls=0;
  const sample=rows.sampler(()=>{ calls++;return []; },()=>now);
  sample([]);sample([]);
  assert.equal(calls,1);
  now=2000;
  sample([]);
  assert.equal(calls,2);
});

test('audio changes apply immediately to existing tabs and respect mute and minimize',()=>{
  const code=require('node:fs').readFileSync(require.resolve('../app/src/renderer/game.js'),'utf8');
  const handlers={}, muted=[];
  const ctx={tabs:[1,2].map(id=>({id,_webview:{setAudioMuted:value=>{muted[id-1]=value;},classList:{add(){},remove(){}}}})),
    activeTabId:1,isMuted:false,isWindowMinimized:false,foregroundAudioOnly:true,
    ipcRenderer:{on:(name,fn)=>{handlers[name]=fn;}},syncMuteLabel(){},setTabThrottle(){},refreshResources(){}};
  require('node:vm').runInNewContext(code.slice(code.indexOf('function syncTabMute'),code.indexOf('function toggleMute'))+
    code.slice(code.indexOf('function markWindowActive'),code.indexOf("ipcRenderer.on('window-restored'")),ctx);
  const change=value=>handlers['foreground-audio'](null,value);
  change(false);assert.deepEqual(muted,[false,false]);
  change(true);assert.deepEqual(muted,[false,true]);
  ctx.applyMute(true);change(false);assert.deepEqual(muted,[true,true]);
  ctx.applyMute(false);handlers['window-minimized']();assert.deepEqual(muted,[true,true]);
  ctx.markWindowActive();assert.deepEqual(muted,[false,false]);
});
