'use strict';
const {readActivityCode}=require('./activity-code-swf');
function isCrew(value){
 try{
  const u=new URL(value);
  return ['http:','https:'].includes(u.protocol)&&u.host==='res.huoying.qq.com'&&!u.username&&!u.password&&
   /^\/NarutoBeta[\w.]+\/flash\/crew\/CrewPlugin\.swf$/.test(u.pathname);
 }catch{return false;}
}

const {activityClasses}=require('./activity-classes');
const {tag,MAX_MOVIE}=require('./visibility-swf');
const owner='com.tencent.morefun.naruto.plugin.crew.exec.TransferRoleExecuter';

function encode(value){
 const bytes=[];
 do{bytes.push((value&127)|(value>127?128:0));value>>>=7;}while(value);
 return Buffer.from(bytes);
}

// 11.43 shares reLoginGame with rename and other panels. Match the entire
// transfer method and redirect just its pushstring to a new pool entry.
function sharedCallback(data,pool,needle){
 const abc=activityClasses(data,new Set([owner]));
 const members=abc?.classes.get(owner);
 if(!members?.get('respondTransferRole')||!members.get('relogin'))return null;
 const method=members.get('refreshHtml');
 const body=method?.kind===1&&abc.methods.get(method.value);
 if(body?.signature?.join(',')!=='void')return null;
 const code=body.code;
 let at=0;
 function operand(){
  let value=0;
  for(let i=0;i<5;i++){
   const byte=code.readUInt8(at++);
   value+=(byte&127)*2**(7*i);
   if(byte<128)return value;
  }
  throw Error('ABC operand');
 }
 function is(op,name,ns=''){
  if(code[at++]!==op)return false;
  const ref=abc.names[operand()];
  return ref?.kind===7&&ref.name===name&&ref.ns.kind===22&&ref.ns.name===ns;
 }
 if(code[at++]!==0xd0||code[at++]!==0x30||!is(0x60,'ExternalInterface','flash.external')||
    !is(0x66,'available')||code[at++]!==0x12||code.readIntLE(at,3)!==code.length-at-4)return null;
 at+=3;
 if(!is(0x60,'js')||!code.subarray(at,at+needle.length).equals(needle))return null;
 const site=body.end-code.length+at+1;
 at+=needle.length;
 if(!is(0x4f,'call')||operand()!==1||at!==code.length-1||code[at]!==0x47)return null;
 const replacement=encode(pool.count);
 if(replacement.length!==needle.length-1)return null;
 const name=Buffer.from('elCrewAgain');
 return Buffer.concat([data.subarray(0,pool.start),encode(pool.count+1),
   data.subarray(pool.first,pool.end),encode(name.length),name,
   data.subarray(pool.end,site),replacement,data.subarray(site+replacement.length)]);
}

function redirect(data){
 let pos=data.indexOf(0,4)+1;
 if(pos<5||data.readUInt32LE(pos)!==0x002e0010)return null;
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
 const start=pos,count=integer(),first=pos;
 if(count>200000)return null;
 const expected=new Set(['TransferRoleExecuter','respondTransferRole','refreshHtml','relogin','ExternalInterface','call','com.tencent.morefun.naruto.plugin.crew.exec']);
 let offset=-1,index;
 for(let i=1;i<count;i++){
  const length=integer();
  if(pos+length>data.length)return null;
  if(length<=80){
   const name=data.toString('utf8',pos,pos+length);
   expected.delete(name);
   if(name==='elCrewAgain')return null;
   if(name==='reLoginGame'){
    if(offset!==-1)return null;
    offset=pos;index=i;
   }
  }
  pos+=length;
 }
 if(expected.size||offset<0)return null;
 const needle=Buffer.concat([Buffer.from([0x2c]),encode(index)]);
 const site=data.indexOf(needle,pos);
 if(site<0)return null;
 if(data.indexOf(needle,site+1)>=0)return sharedCallback(data,{start,first,end:pos,count},needle);
 pos=site+needle.length;
 if(data[pos++]!==0x4f||!integer()||integer()!==1)return null;
 const output=Buffer.from(data);
 output.write('elCrewAgain',offset);
 return output;
}
function patchCrew(bytes){
 try{
  const parsed=readActivityCode(bytes);
  if(!parsed)return null;
  const targets=parsed.code.filter(block=>block.data.includes('reLoginGame'));
  if(targets.length!==1)return null;
  const block=targets[0],patched=redirect(block.data);
  if(!patched)return null;
  const output=Buffer.concat([parsed.movie.subarray(0,8),parsed.body.subarray(0,block.offset),
    tag(82,patched),parsed.body.subarray(block.end)]);
  if(output.length>MAX_MOVIE)return null;
  output.write('FWS',0);
  output.writeUInt32LE(output.length,4);
  return output;
 }catch{return null;}
}
module.exports={patchCrew,isCrew};
