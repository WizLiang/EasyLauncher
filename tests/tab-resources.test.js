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
