'use strict';
const {normalizeUin}=require('./credentials');
const {randomBytes,createHash}=require('crypto');
const {restoreItems}=require('./daily-queue');
const snapshots=new WeakMap();
const id=()=>randomBytes(12).toString('hex');

function copyPlans(queue,accounts,controllers,action,payload={}){
  if(!queue.profile || queue.active || queue.stopping)throw Error('请进入角色并停止队列后操作');
  if(!Number.isInteger(payload.expectedRevision) || !payload.expectedId)throw Error('请重新打开配置');
  queue.checkSelection(payload.expectedId,payload.expectedRevision);
  const {store,key}=queue.profile;
  const current=queue.profileData.configurations.find(c=>c.id===queue.profileData.activeId);
  const templates=store.templates;
  const targets=new Map();
  const fresh=action==='targets';
  const tokens=fresh?new Map():snapshots.get(queue) || new Map();
  if(fresh)snapshots.set(queue,tokens);
  if(fresh || action==='preview' || action==='copy')for(const card of accounts.items){
    const qq=normalizeUin(card.qq);
    if(!qq || !/^\d{1,8}$/.test(card.zoneId))continue;
    const dest=store.key(qq,card.zoneId);
    if(targets.has(dest))continue;
    let profile;
    try{profile=store.readProfile(dest);}catch{continue;}
    const group=accounts.groups.find(g=>g.id===card.groupId)?.name || '未分组';
    const label=(card.windowName || '尾号 '+qq.slice(-4))+' · '+(card.zoneName || card.zoneId+'区');
    const digest=createHash('sha256').update(JSON.stringify([card.id,dest,group,label,profile])).digest('hex');
    if(fresh)tokens.set(digest,id());
    const token=tokens.get(digest);
    if(!token)continue;
    targets.set(dest,{token,label,group,self:dest===key});
  }
  if(fresh || action==='preview')return {targets:[...targets.values()],templates:templates.map(({id,name},index)=>({id,name:'第 '+(index+1)+' 项 · '+name.replace(/[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,' ')}))};
  const source=payload.template?templates.find(t=>t.id===payload.template):current;
  if(!source)throw Error('模板已变更');
  if(action==='remove'){
    if(!payload.template)throw Error('请选择模板');
    store.saveAll(store.plans,templates.filter(t=>t.id!==payload.template));
    return '模板已删除';
  }
  const items=restoreItems(source.items);
  if(!items.length)throw Error('请选择有效的非空计划');
  const options={skipDone:source.options?.skipDone===true,trustAfter:source.options?.trustAfter===true};
  if(action==='template'){
    const name=typeof payload.name==='string'?payload.name.trim():'';
    if(!name || /[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(name) || name.length>40 || templates.some(t=>t.name===name))throw Error('模板名称须为 1～40 个字符且不能重复');
    store.saveAll(store.plans,[...templates,{id:id(),name,items,options}]);
    return '模板已保存';
  }
  if(action!=='copy' || !Array.isArray(payload.tokens) || !payload.tokens.length || typeof payload.overwrite!=='boolean')throw Error('请选择目标角色');
  const selected=new Set(payload.tokens),next={...store.plans};
  const busy=new Set([...controllers].filter(c=>c.dailyQueue.active || c.dailyQueue.stopping).map(c=>c.dailyQueue.profile?.key));
  for(const [dest,target] of targets){
    if(!selected.delete(target.token))continue;
    if(dest===key && !payload.template)throw Error('不能复制到当前角色');
    if(busy.has(dest) || store.stoppingRoles.has(dest))throw Error('目标中有运行中的队列，未写入任何配置');
    const {activeId,configurations}=store.readProfile(dest);
    if(payload.overwrite){
      next[dest]={activeId,configurations:configurations.map(c=>c.id===activeId?{...c,items,options}:c)};
    }else{
      const added={id:id(),name:source.name.slice(0,40),items,options};
      next[dest]={activeId,configurations:[...configurations,added]};
    }
  }
  if(selected.size)throw Error('目标或配置已变更，请重开复制窗口');
  store.saveAll(next,templates);
  return '已复制到 '+new Set(payload.tokens).size+' 个角色';
}
module.exports=copyPlans;
