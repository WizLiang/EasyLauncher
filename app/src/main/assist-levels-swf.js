'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function decodeMovie(bytes){
 if(bytes.length<19||bytes.toString('ascii',0,3)!=='ZWS'||bytes[3]!==0||bytes.readUInt32BE(4)!==0xffffffff)return bytes;
 const head=[],middle=[];for(let i=8;i<19;i++)(i%2===0?head:middle).push(bytes[i]);
 const first=[];for(let i=0;i<6;i+=2)first.push((head[i]&15)|((head[i+1]&15)<<4));
 const rest=Buffer.from(bytes.subarray(19));for(let i=1;i<Math.min(128,rest.length);i+=2)rest[i]^=255;
 return Buffer.concat([Buffer.from([...first,...middle]),rest]);
}
function isAssistResource(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&u.hostname==='res.huoying.qq.com'&&!u.port&&!u.username&&!u.password&&/^\/NarutoBeta[\w.]+\/flash\/ninjaAid\/NinjaAidPlugin\.swf$/.test(u.pathname);}catch(_){return false;}}
let patch;
function patchAssist(bytes){
 const metadata=JSON.parse(fs.readFileSync(path.join(__dirname,'../flash/assist-levels.json'),'utf8'));
 const identity=hash(bytes);if(identity!==metadata.original&&identity!==metadata.decoded&&hash(decodeMovie(bytes))!==metadata.decoded)return null;
 if(!patch){patch=fs.readFileSync(path.join(__dirname,'../flash/assist-levels.swf'));if(hash(patch)!==metadata.patched){patch=null;throw new Error('协助等级组件校验失败');}}
 return patch;
}
module.exports={decodeMovie,isAssistResource,patchAssist};
