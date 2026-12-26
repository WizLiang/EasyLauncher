'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const adapter=require('../app/src/main/mailfilter-adapter.json');
const {filterMail}=require('../app/src/main/mailbox-swf');
const {readActivityCode}=require('../app/src/main/activity-code-swf');
test('mail filter uses the shared mailbox setting and matches source',()=>{
 assert.equal(require('../app/src/main/settings').defaults.mailAssist,true);
 assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(require.resolve('../scripts/activity/EasyMailFilter.hx'))).digest('hex'),adapter.source);
 assert.equal(filterMail(Buffer.alloc(0)),null);
});
if(process.env.MAIL_SAMPLE)test('installed helper keeps the native mail component and filters before queuing',()=>{
 const src=fs.readFileSync(process.env.MAIL_SAMPLE);
 const blocks=readActivityCode(filterMail(src)).code;
 assert.equal(blocks.length,3);
 for(const label of ['筛选领取','确认领取','跳过日印','跳过月印'])assert.ok(blocks[0].data.includes(label));
 const {activityClasses}=require('../app/src/main/activity-classes');
 const abc=activityClasses(blocks[1].data,new Set(['.EasyMailAssist']),true);
 const before=activityClasses(readActivityCode(src).code[0].data,new Set(['.EasyMailAssist']),true).guardedMethods.get(6);
 const after=abc.guardedMethods.get(6);
 const added=after.code.length-before.code.length;
 assert.ok(added>0);
 assert.deepEqual(after.code.subarray(2+added),before.code.subarray(2));
 assert.deepEqual(after.handlers,before.handlers.map(h=>({...h,from:h.from+added,to:h.to+added,target:h.target+added})));
 assert.ok(abc.methods.get(3).code.includes(Buffer.from('d26622732400ab','hex')));
 assert.ok(!abc.methods.get(3).code.includes(Buffer.from('d26622736004ab','hex')));
 assert.equal(abc.methods.get(5).code[2],0x60);
 assert.ok(blocks[1].data.includes('setup'));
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
test('a failed filter menu adaptation must not expose the day-only claim button',t=>{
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
 assert.equal(patchMailbox(input),null);
});
