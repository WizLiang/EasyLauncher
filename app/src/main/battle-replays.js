'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const MAX=16*1024*1024;
function header(bytes,length=bytes?.length){
 if(!Buffer.isBuffer(bytes) || bytes.length<18 || length>MAX || bytes.toString('ascii',0,6)!=='Noruto')throw Error('不是有效的战斗录像');
 const n=bytes.readUInt16BE(6),offset=8+n;
 if(n<1 || n>128 || offset+8>bytes.length || offset+8>=length)throw Error('录像版本头无效');
 const version=bytes.toString('utf8',8,offset);if(!/^NarutoBeta[\w.]+$/.test(version))throw Error('录像版本无效');
 const size=bytes.readDoubleBE(offset);if(size!==length-offset-8 || size<=0)throw Error('录像长度不完整');
 return {version,size:length,offset};
}
async function inspectRecord(bytes){
 const {version,size,offset}=header(bytes);
 await new Promise((resolve,reject)=>{const stream=zlib.createInflate({chunkSize:32768});let expanded=0;stream.on('data',chunk=>{expanded+=chunk.length;if(expanded>64*1024*1024)stream.destroy(Error('录像展开后过大'));});stream.once('error',reject);stream.once('end',()=>expanded?resolve():reject(Error('录像没有战斗内容')));stream.end(bytes.subarray(offset+8));});
 return {version,size};
}
class BattleReplays {
 constructor(root,onChange=()=>{}){this.root=path.resolve(root);this.onChange=onChange;this.metadata=new Map();}
 async save(bytes){
  const info=await inspectRecord(bytes),hash=crypto.createHash('sha256').update(bytes).digest('hex'),id=hash.slice(0,32);
  await fs.promises.mkdir(this.root,{recursive:true});const file=this.file(id);
  const existing=await fs.promises.stat(file).catch(error=>{if(error.code!=='ENOENT')throw error;});
  if(!existing){
   const temp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
   try{await fs.promises.writeFile(temp,bytes,{flag:'wx'});await fs.promises.rename(temp,file);}
   finally{await fs.promises.unlink(temp).catch(()=>{});}
   this.onChange();
  }
  return {id,...info};
 }
 file(id){if(!/^[a-f0-9]{32}$/.test(id))throw Error('录像编号无效');return path.join(this.root,id+'.nbr');}
 async loadFile(file){if((await fs.promises.stat(file)).size>MAX)throw Error('录像文件过大');return fs.promises.readFile(file);}
 async read(id){const bytes=await this.loadFile(this.file(id));await inspectRecord(bytes);return bytes;}
 async list(){
  const names=await fs.promises.readdir(this.root).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
  const items=[],metadata=new Map();
  for(const name of names){
   if(!/^[a-f0-9]{32}\.nbr$/.test(name))continue;
   try{
    const id=name.slice(0,-4),file=this.file(id),stat=await fs.promises.lstat(file);
    if(!stat.isFile() || stat.size<18 || stat.size>MAX)continue;
    const signature=[stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
    let cached=this.metadata.get(id);
    if(cached?.signature!==signature){
     const handle=await fs.promises.open(file,'r');
     let info;
     try{
      const prefix=Buffer.alloc(16+128);
      const {bytesRead}=await handle.read(prefix,0,prefix.length,0);
      info=header(prefix.subarray(0,bytesRead),stat.size);
     }finally{await handle.close();}
     cached={signature,item:{id,version:info.version,size:info.size,createdAt:stat.mtime.toISOString()}};
    }
    metadata.set(id,cached);
    items.push(cached.item);
   }catch(_){}
  }
  this.metadata=metadata;
  return items.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
 }
}
module.exports={BattleReplays,inspectRecord};
