'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {patchCrew}=require('../app/src/main/crew-refresh');
const {tag}=require('../app/src/main/visibility-swf');
const {activityClasses}=require('../app/src/main/activity-classes');
const {readActivityCode}=require('../app/src/main/activity-code-swf');
const pkg='com.tencent.morefun.naruto.plugin.crew.exec';
function movie(js='js',branch=7){
 const strings=[pkg,'TransferRoleExecuter','respondTransferRole','refreshHtml','relogin','flash.external','ExternalInterface','available',js,'call','reLoginGame','void','other',''];
 const names=[[1,2],[2,3],[2,4],[2,5],[3,7],[2,8],[2,9],[2,10],[2,12],[2,13]];
 const callback=[208,48,96,5,102,6,18,branch,0,0,96,7,44,11,79,8,1,71];
 const plain=[208,48,71];
 const payload=Buffer.from([0,0,0,0,0,16,0,46,0,1,1,1,strings.length+1,
  ...strings.flatMap(s=>[s.length,...Buffer.from(s)]),4,22,1,22,14,22,6,1,
  names.length+1,...names.flatMap(n=>[7,...n]),5,...Array(5).fill([0,9,0,0]).flat(),
  0,1,1,0,0,0,0,4,2,1,0,1,3,1,0,2,4,1,0,3,10,1,0,4,0,0,0,5,
  ...[plain,plain,callback,plain,callback].flatMap((code,id)=>[id,2,1,0,1,code.length,...code,0,0])]);
 const swf=Buffer.concat([Buffer.alloc(13),tag(82,payload),Buffer.alloc(2)]);
 swf.write('FWS');swf[3]=11;swf.writeUInt32LE(swf.length,4);
 return swf;
}
function strings(data){
 let pos=data.indexOf(0,4)+5;
 function read(){
  let n=0;
  for(let shift=0;shift<35;shift+=7){
   const b=data.readUInt8(pos++);
   n+=(b&127)*2**shift;
   if(b<128)return n;
  }
  throw Error('invalid index');
 }
 for(let pool=0;pool<2;pool++)for(let i=read();i>1;i--)read();
 const doubles=read();
 pos+=8*Math.max(0,doubles-1);
 const result=[null];
 for(let n=read();n>1;n--){
  const length=read();
  result.push(data.toString('utf8',pos,pos+length));
  pos+=length;
 }
 return result;
}
function verify(original){
 const parse=b=>activityClasses(readActivityCode(b).code[0].data,{has:()=>true});
 const before=parse(original),patched=patchCrew(original);
 assert.ok(patched);
 const oldPool=strings(readActivityCode(original).code[0].data);
 const newPool=strings(readActivityCode(patched).code[0].data);
 assert.deepEqual(newPool,[...oldPool,'elCrewAgain']);
 const after=parse(patched);
 const target=before.classes.get(pkg+'.TransferRoleExecuter').get('refreshHtml').value;
 const changes=[];
 for(const [id,m] of before.methods)if(!m.code.equals(after.methods.get(id).code))changes.push(id);
 assert.deepEqual(changes,[target]);
 assert.equal(patchCrew(patched),null);
 if(target===2&&oldPool.length===15){
  assert.equal(newPool[after.methods.get(4).code[13]],'reLoginGame');
  assert.equal(newPool[after.methods.get(target).code[13]],'elCrewAgain');
 }
 return after.methods.get(target).code;
}
test('shared callback changes transfer alone and rejects unfamiliar instructions',()=>{
 assert.equal(verify(movie())[13],15);
 assert.equal(patchCrew(movie('otherJs')),null);
 assert.equal(patchCrew(movie('js',6)),null);
});
if(process.env.CREW_MOVIE)test('local crew sample',()=>verify(require('node:fs').readFileSync(process.env.CREW_MOVIE)));
