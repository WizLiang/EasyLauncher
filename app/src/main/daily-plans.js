'use strict';
const fs=require('fs'),path=require('path');
const initialProfile=(items=[],options={})=>({
 activeId:'default', configurations:[{id:'default',name:'配置 1',items,options}]
});
const emptyProfile=initialProfile();
class DailyPlans {
 constructor(file){
  this.file=file;this.plans={};this.completed={};
  this.historyFile=file+'.completed.json';
  if(fs.existsSync(this.historyFile)){
   try{
    const saved=JSON.parse(fs.readFileSync(this.historyFile,'utf8'));
    if(saved && typeof saved==='object' && !Array.isArray(saved))this.completed=saved;
   }catch{ /* A broken completion cache must not prevent loading plans. */ }
  }
  if(fs.existsSync(file)){
   const saved=JSON.parse(fs.readFileSync(file,'utf8'));
   if(![1,2].includes(saved?.format) || !saved.plans || typeof saved.plans!=='object' || Array.isArray(saved.plans))throw Error('自动日常配置格式错误');
   this.plans=Object.fromEntries(Object.entries(saved.plans).map(([key,plan])=>[
    key, saved.format===2?plan:initialProfile(Array.isArray(plan)?plan:plan?.items || [],plan?.options)
   ]));
  }
 }
 key(qq,zone){if(!/^\d{5,12}$/.test(String(qq)) || !/^\d{1,8}$/.test(String(zone)))throw Error('自动日常角色信息无效');return qq+':'+zone;}
 readProfile(key){
  const profile=this.plans[key] || emptyProfile;
  const list=profile.configurations;
  if(!Array.isArray(list) || !list.every(config=>config && typeof config.id==='string' && /^[a-z0-9]+$/.test(config.id) &&
    typeof config.name==='string' && config.name.trim() && Array.isArray(config.items)) ||
    !list.some(config=>config.id===profile.activeId) || new Set(list.map(config=>config.id)).size!==list.length){
   throw Error('自动日常配置格式错误');
  }
  return profile;
 }
 writeProfile(key,profile){
  const next={...this.plans,[key]:profile};
  this.persist(this.file,{format:2,plans:next});
  this.plans=next;
 }
 hasCompleted(key,day,item){
  const entry=this.completed[key];
  return entry?.day===day && Array.isArray(entry.tasks) && entry.tasks.includes(JSON.stringify([item.type,item.options]))===true;
 }
 markCompleted(key,day,item){
  const previous=this.completed[key];
  if(Number.isSafeInteger(previous?.day) && previous.day>day)return;
  const tasks=previous?.day===day && Array.isArray(previous.tasks)?previous.tasks:[];
  const signature=JSON.stringify([item.type,item.options]);
  if(tasks.includes(signature))return;
  const next={...this.completed,[key]:{day,tasks:[...tasks,signature]}};
  this.persist(this.historyFile,next);
  this.completed=next;
 }
 persist(file,data){
  const temp=file+'.tmp';
  fs.mkdirSync(path.dirname(this.file),{recursive:true});
  fs.writeFileSync(temp,JSON.stringify(data,null,2),'utf8');fs.renameSync(temp,file);
 }
}
module.exports={DailyPlans};
