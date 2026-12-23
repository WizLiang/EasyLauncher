'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const adapter=require('../app/src/main/mailfilter-adapter.json');
const {filterMail}=require('../app/src/main/mailbox-swf');
const {readActivityCode}=require('../app/src/main/activity-code-swf');
test('mail filter is opt in and its compiled helper matches source',()=>{
 assert.equal(require('../app/src/main/settings').defaults.skipMoonMail,false);
 assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(require.resolve('../scripts/activity/EasyMailFilter.hx'))).digest('hex'),adapter.source);
 assert.equal(filterMail(Buffer.alloc(0)),null);
});
if(process.env.MAIL_SAMPLE)test('installed helper keeps the native mail component and filters before queuing',()=>{
 const src=fs.readFileSync(process.env.MAIL_SAMPLE);
 const blocks=readActivityCode(filterMail(src)).code;
 assert.equal(blocks.length,3);
 assert.ok(blocks[1].data.includes('跳过日印月印提取'));
 assert.ok(blocks[1].data.includes('EasyMailFilter'));
 assert.deepEqual(blocks[2].data,readActivityCode(src).code[1].data);
});
test('AVM2 guard rejects excluded mail and resumes only when skip is false',()=>{
 const {guardBranch}=require('../app/src/main/activity-classes');
 const branch=guardBranch('mail');
 function evaluate(skip){
  let pc=0;
  const stack=[skip];
  while(pc<branch.length){
   const op=branch[pc++];
   if(op===0x12){
    const distance=branch.readIntLE(pc,3);
    pc+=3;
    if(!stack.pop())pc+=distance;
   }else if(op===0x27)stack.push(false);
   else if(op===0x48)return stack.pop();
   else assert.fail('unexpected branch opcode');
  }
  assert.equal(pc,branch.length);
  return 'original';
 }
 assert.equal(evaluate(true),false);
 assert.equal(evaluate(false),'original');
});
test('a failed two-seal adaptation must not expose the day-only claim button',t=>{
 const assets=require('../app/src/main/flash-assets');
 const input=Buffer.from('test mail');
 const incompatible=Buffer.from('unrecognized day-only helper');
 const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
 const modulePath=require.resolve('../app/src/main/mailbox-swf');
 const original=require.cache[modulePath];
 t.after(()=>{require.cache[modulePath]=original;});
 delete require.cache[modulePath];
 t.mock.method(assets,'read',name=>name==='mailbox.json'
  ?{original:hash(input),patched:hash(incompatible)}:incompatible);
 const {patchMailbox}=require(modulePath);
 assert.equal(patchMailbox(input,false),incompatible);
 assert.equal(patchMailbox(input,true),null);
 assert.equal(patchMailbox(input,false),incompatible);
});
