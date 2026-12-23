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
