'use strict';
const {activityClasses}=require('./activity-classes');
const {readActivityCode}=require('./activity-code-swf');
const {tag,MAX_MOVIE}=require('./visibility-swf');
const root='com.tencent.morefun.naruto.plugin.player.';
const owner=root+'players.BasePlayer',view=root+'views.PlayerView';
function reduceStreet(bytes){
 try{
  const movie=readActivityCode(bytes);
  if(!movie||movie.code.some(b=>b.data.includes('EasyStreet')))return null;
  const matches=movie.code.filter(b=>b.data.includes('preOutdoorEffect')&&b.data.includes('initResRenderer'));
  if(matches.length!==1)return null;
  const self=root+'views.SelfPlayerView';
  const block=matches[0],abc=activityClasses(block.data,new Set([owner,view,self]));
  if(!abc?.classes.has(self))return null;
  const base=abc?.classes.get(owner),player=abc?.classes.get(view);
  const title=base?.get('title'),honor=base?.get('honorTitle');
  if(title?.kind!==0||title.type!=='UserTitle'||honor?.kind!==0||honor.type!=='HonorTitle')return null;
  const init=base.get('initResRenderer'),idle=player?.get('preOutdoorEffect');
  if(init?.kind!==1||idle?.kind!==1)return null;
  const start=abc.methods.get(init.value),animation=abc.methods.get(idle.value);
  if(start?.signature.join()!=='void'||animation?.signature.join()!=='void,String')return null;
  const data=abc.assemble([
   {body:start,helper:'EasyStreet',action:'titles',fields:[0,title.id,honor.id],before:true},
   {body:animation,helper:'EasyStreet',action:'quiet',fields:[0],before:true,guard:'street'}
  ]);
  const helper=Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.street\0'),Buffer.from(require('./street-adapter.json').abc,'base64')]);
  const output=Buffer.concat([movie.movie.subarray(0,8),movie.body.subarray(0,block.offset),
   tag(82,helper),tag(82,data),movie.body.subarray(block.end)]);
  if(output.length>MAX_MOVIE)return null;
  output.write('FWS');output.writeUInt32LE(output.length,4);
  return output;
 }catch{return null;}
}
module.exports={reduceStreet};
