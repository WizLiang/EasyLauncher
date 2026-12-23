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
  assert.equal(modified.length,2);
 }
});
function withoutIsolation(bytes){
 const {movie,body,code:[first]}=readActivityCode(bytes);
 const out=Buffer.concat([movie.subarray(0,8),body.subarray(0,first.offset),body.subarray(first.end)]);
 out.write('FWS');out.writeUInt32LE(out.length,4);
 return out;
}
