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
function verify(original){
 const parse=b=>activityClasses(readActivityCode(b).code[0].data,{has:()=>true});
 const before=parse(original),patched=patchCrew(original);
 assert.ok(patched);
 assert.ok(patched.includes('reLoginGame')&&patched.includes('elCrewAgain'));
 const after=parse(patched);
 const target=before.classes.get(pkg+'.TransferRoleExecuter').get('refreshHtml').value;
 const changes=[];
 for(const [id,m] of before.methods)if(!m.code.equals(after.methods.get(id).code))changes.push(id);
 assert.deepEqual(changes,[target]);
 assert.equal(patchCrew(patched),null);
 return after.methods.get(target).code;
}
test('shared callback changes transfer alone and rejects unfamiliar instructions',()=>{
 assert.equal(verify(movie())[13],15);
 assert.equal(patchCrew(movie('otherJs')),null);
 assert.equal(patchCrew(movie('js',6)),null);
});
if(process.env.CREW_MOVIE)test('local crew sample',()=>verify(require('node:fs').readFileSync(process.env.CREW_MOVIE)));
