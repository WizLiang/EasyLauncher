'use strict';
const {readActivityCode}=require('./activity-code-swf');
function isCrew(value){
 try{
  const u=new URL(value);
  return ['http:','https:'].includes(u.protocol)&&u.host==='res.huoying.qq.com'&&!u.username&&!u.password&&
   /^\/NarutoBeta[\w.]+\/flash\/crew\/CrewPlugin\.swf$/.test(u.pathname);
 }catch{return false;}
}

// Preserve the native success/error flow and dialog. Redirect only the
// Crew movie's unique ExternalInterface callback, without changing offsets.
function callbackOffset(data){
 let pos=data.indexOf(0,4)+1;
 if(pos<5||data.readUInt32LE(pos)!==0x002e0010)return -1;
 pos+=4;
 function integer(){
  let value=0;
  for(let i=0;i<5;i++){
   const byte=data.readUInt8(pos++);
   value+=(byte&127)*2**(7*i);
   if(byte<128)return value;
  }
  throw Error('ABC integer');
 }
 for(let i=0;i<2;i++){
  const n=integer();
  for(let j=1;j<n;j++)integer();
 }
 const doubles=integer();
 pos+=8*Math.max(0,doubles-1);
 const count=integer();
 if(count>200000)return -1;
 const expected=new Set(['TransferRoleExecuter','respondTransferRole','refreshHtml','relogin','ExternalInterface','call','com.tencent.morefun.naruto.plugin.crew.exec']);
 let offset=-1,index;
 for(let i=1;i<count;i++){
  const length=integer();
  if(pos+length>data.length)return -1;
  if(length<=80){
   const name=data.toString('utf8',pos,pos+length);
   expected.delete(name);
   if(name==='elCrewAgain')return -1;
   if(name==='reLoginGame'){
    if(offset!==-1)return -1;
    offset=pos;index=i;
   }
  }
  pos+=length;
 }
 if(expected.size||offset<0)return -1;
 const push=[0x2c];
 do{push.push((index&127)|(index>127?128:0));index>>>=7;}while(index);
 const needle=Buffer.from(push);
 const site=data.indexOf(needle,pos);
 if(site<0||data.indexOf(needle,site+1)>=0)return -1;
 pos=site+needle.length;
 if(data[pos++]!==0x4f||!integer()||integer()!==1)return -1;
 return offset;
}
function patchCrew(bytes){
 try{
  const parsed=readActivityCode(bytes);
  if(!parsed)return null;
  let found=-1;
  for(const block of parsed.code){
   if(!block.data.includes('reLoginGame'))continue;
   const offset=callbackOffset(block.data);
   if(offset<0||found!==-1)return null;
   found=block.end-block.data.length+offset;
  }
  if(found<0)return null;
  const output=Buffer.concat([parsed.movie.subarray(0,8),parsed.body]);
  output.write('FWS',0);
  output.write('elCrewAgain',8+found);
  return output;
 }catch{return null;}
}
module.exports={patchCrew,isCrew};
