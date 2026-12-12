'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const window={};
require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../app/src/renderer/launch-batch'),'utf8'),{window});
test('batch respects interval, loading slots, changed cards, pause and cancellation',async()=>{
  let now=0,tick,slots=2,finish,last;
  const cards=[1,2,3,4].map(id=>({id,qq:String(id)})),opened=[];
  const batch=window.createLaunchBatch({clock:{Date:{now:()=>now},clearTimeout(){},setTimeout:f=>{tick=f;}},
    lookup:id=>id===4?new Promise(r=>{finish=r;}):id===2?{qq:'changed'}:cards[id-1],
    open:c=>opened.push(c.id),loading:()=>slots,render:s=>{last=s;}});
  batch.start(cards,null,3000,2);
  assert.deepEqual(opened,[]);
  slots=0;await tick();await tick();
  assert.deepEqual(opened,[1]);
  batch.pause();now=3000;await tick();
  assert.deepEqual(opened,[1]);
  batch.pause();await new Promise(r=>setImmediate(r));await tick();
  assert.deepEqual(opened,[1,3]);
  assert.equal(last.skipped,1);
  now=6000;const work=tick();batch.cancel();finish(cards[3]);await work;
  assert.deepEqual(opened,[1,3]);assert.equal(last,null);
});

test('lookup failure keeps the item pending until explicit retry',async()=>{
 let last,fail=true;
 const batch=window.createLaunchBatch({clock:{Date,clearTimeout(){}},loading:()=>0,render:s=>{last=s;},
  lookup:async()=>{if(fail)throw Error();return {id:1};},open:()=>true});
 batch.start([{id:1}],null,3000,1);
 await new Promise(r=>setImmediate(r));
 assert.equal(last.failed,true);
 assert.equal(last.remaining,1);
 assert.throws(()=>batch.start([{}]),/批次/);
 fail=false;batch.pause();await new Promise(r=>setImmediate(r));
 assert.equal(last.opened,1);
});

test('a stalled entry pauses the batch without opening another tab',async()=>{
 let time=0,tick,last;
 const batch=window.createLaunchBatch({clock:{Date:{now:()=>time},clearTimeout(){},setTimeout:f=>{tick=f;}},
  loading:()=>1,render:s=>{last=s;},lookup:()=>assert.fail()});
 batch.start([{id:1}],null,3000,1);
 time=30001;await tick();
 assert.equal(last.blocked,true);
 assert.equal(last.paused,true);
 assert.equal(last.remaining,1);
});

test('pending verification is reported separately from other skipped cards',async()=>{
 let last;
 const batch=window.createLaunchBatch({clock:{Date},loading:()=>0,render:s=>{last=s;},
  lookup:async()=>({id:1,pending:true}),open:()=>assert.fail()});
 batch.start([{id:1}],null,3000,1);
 await new Promise(r=>setImmediate(r));
 assert.equal(last.pending,1);
 assert.equal(last.skipped,1);
 assert.equal(last.remaining,0);
});

test('duplicate batch requests cannot restart after cancellation',async()=>{
 let finish,reads=0;
 const read=()=>{reads++;return new Promise(resolve=>{finish=resolve;});};
 const b=window.createLaunchBatch({clock:{Date,clearTimeout(){}},loading:()=>0,lookup:()=>new Promise(()=>{}),render(){}});
 const first=b.request(null,read);
 await assert.rejects(b.request(null,read),/批次/);
 finish([[{id:1}],3000,1]);await first;
 const duplicate=b.request(null,read);
 b.cancel();
 await assert.rejects(duplicate,/批次/);
 assert.equal(reads,1);
});

test('cancel invalidates a settings read without clearing a newer request',async()=>{
 let resolve,finish,opens=0;
 const b=window.createLaunchBatch({clock:{Date,clearTimeout(){}},loading:()=>0,lookup:async()=>({}),open:()=>++opens,render(){}});
 const first=b.request(null,()=>new Promise(r=>{resolve=r;}));
 b.cancel();
 const next=b.request(null,()=>new Promise(r=>{finish=r;}));
 resolve([[{}],1,1]);await first;
 await assert.rejects(b.request(null,()=>[]),/批次/);
 assert.equal(opens,0);
 finish([[{}],1,1]);await next;await new Promise(r=>setImmediate(r));
 assert.equal(opens,1);
});
