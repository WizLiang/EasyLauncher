'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {reduceStreet}=require('../app/src/main/street-effects');
const {readActivityCode}=require('../app/src/main/activity-code-swf');
const {activityClasses}=require('../app/src/main/activity-classes');
test('street feature defaults off, tolerates unknown resources and tracks its source',()=>{
 assert.equal(require('../app/src/main/settings').defaults.reduceStreetEffects,false);
 const built=require('../app/src/main/street-adapter.json');
 assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(require.resolve('../scripts/activity/EasyStreet.hx'))).digest('hex'),built.source);
 const helper=Buffer.from(built.abc,'base64');
 assert.ok(helper.includes('views::SelfPlayerView'));
 assert.ok(helper.includes('views::PlayerView'));
 assert.ok(helper.includes('selfTeamId'));
 assert.ok(helper.includes('Dictionary'));
 assert.equal(reduceStreet(Buffer.alloc(128)),null);
});
if(process.env.PLAYER_DIR)for(const suffix of ['','-hidden'])test('local map component '+suffix,()=>{
 const raw=fs.readFileSync(process.env.PLAYER_DIR+'/map-player-isolation'+suffix+'.swf');
 const src=readActivityCode(raw).code;
 for(const input of [raw,withoutIsolation(raw)]){
  const patched=reduceStreet(input);
  assert.ok(patched);
  const out=readActivityCode(patched).code;
  if(input===raw)assert.deepEqual(src[0].data,out[0].data);
  assert.equal(reduceStreet(patched),null);
  const parse=data=>activityClasses(data,{has:()=>true});
  const before=parse(src[1].data),after=parse(out[out.length-1].data);
  const modified=[...before.methods].filter(([id,m])=>!after.methods.get(id).code.equals(m.code)).map(([id])=>id);
  verifyTargets(before,after,modified);
 }
});
function withoutIsolation(bytes){
 const {movie,body,code:[first]}=readActivityCode(bytes);
 const out=Buffer.concat([movie.subarray(0,8),body.subarray(0,first.offset),body.subarray(first.end)]);
 out.write('FWS');out.writeUInt32LE(out.length,4);
 return out;
}

const players='com.tencent.morefun.naruto.plugin.player.players';
const views='com.tencent.morefun.naruto.plugin.player.views';
function verifyTargets(before,after,modified){
 const base=before.classes.get(players+'.BasePlayer');
 const init=base.get('initResRenderer').value;
 const idle=before.classes.get(views+'.PlayerView').get('preOutdoorEffect').value;
 assert.deepEqual(new Set(modified),new Set([init,idle]));
 for(const id of [init,idle]){
  const code=after.methods.get(id).code;
  let p=2;
  function operand(){
   let n=0;
   for(let i=0;i<5;i++){
    const b=code.readUInt8(p++);
    n+=(b&127)*2**(7*i);
    if(b<128)return n;
   }
   assert.fail('invalid operand');
  }
  assert.equal(code[p++],0x60);
  assert.equal(after.names[operand()].name,'EasyStreet');
  assert.equal(code[p++],0xd0);
  if(id===init)for(const field of ['title','honorTitle']){
   assert.equal(code[p++],0xd0);
   assert.equal(code[p++],0x66);
   assert.equal(operand(),base.get(field).id);
  }
  assert.equal(code[p++],id===init?0x4f:0x46);
  assert.equal(after.names[operand()].name,id===init?'titles':'quiet');
  assert.equal(operand(),id===init?3:1);
  if(id===idle){
   // iffalse skips returnvoid, so regular players continue only when quiet is false.
   assert.deepEqual([...code.subarray(p,p+5)],[0x12,1,0,0,0x47]);
   p+=5;
  }
  assert.deepEqual(code.subarray(p),before.methods.get(id).code.subarray(2));
 }
}
function fixture(){
 const {tag}=require('../app/src/main/visibility-swf');
 const strings=[players,views,'','BasePlayer','PlayerView','SelfPlayerView','title','UserTitle','honorTitle','HonorTitle','initResRenderer','preOutdoorEffect','void','String'];
 const names=strings.slice(3).flatMap((_,i)=>[7,i===0?1:i<3?2:3,i+4]);
 const payload=Buffer.from([0,0,0,0,0,16,0,46,0,1,1,1,strings.length+1,
  ...strings.flatMap(s=>[s.length,...Buffer.from(s)]),4,22,1,22,2,22,3,1,12,...names,
  3,0,10,0,0,0,10,0,0,1,10,11,0,0,0,3,
  1,0,0,0,0,3,4,0,1,5,0,6,0,2,7,0,8,1,0,1,
  2,1,0,0,0,1,9,1,0,2,
  3,2,0,0,0,0,
  0,0,0,0,0,0,0,3,
  ...[0,1,2].flatMap(id=>[id,1,2,0,1,3,208,48,71,0,0])]);
 const swf=Buffer.concat([Buffer.alloc(13),tag(82,payload),Buffer.alloc(2)]);
 swf.write('FWS');swf[3]=11;swf.writeUInt32LE(swf.length,4);
 return swf;
}
test('synthetic player hooks use the actual title fields and branch before the original idle body',()=>{
 const input=fixture(),output=reduceStreet(input);
 assert.ok(output);
 const parse=b=>activityClasses(readActivityCode(b).code.slice(-1)[0].data,{has:()=>true});
 const before=parse(input),after=parse(output);
 verifyTargets(before,after,[...before.methods].filter(([id,m])=>!after.methods.get(id).code.equals(m.code)).map(([id])=>id));
});
