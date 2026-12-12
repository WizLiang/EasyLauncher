'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DailyPlans}=require('../app/src/main/daily-plans');
const copy=require('../app/src/main/daily-copy');
test('batch copy and templates preserve current selection and history, reject stale or busy targets',()=>{
 const store=new DailyPlans('unused');store.persist=()=>{};
 const items=[{type:'arena',enabled:true,options:{mode:'ranked'}},{type:'escort',enabled:true,options:{},secret:'private'}];
 const current={activeId:'x',configurations:[{id:'x',name:'A',items,options:{skipDone:true}}]};
 const queue={profile:{store,key:'10001:1'},profileData:current,checkSelection(){}};
 const accounts={items:[1,2,3].map(n=>({id:String(n),qq:'10001',zoneId:String(n),qqPwd:'private'})),groups:[]};
 const call=(action,args={},controllers=[])=>copy(queue,accounts,controllers,action,{expectedRevision:1,expectedId:'x',...args});
 const targets=()=>call('targets').targets.slice(1).map(t=>t.token);
 store.plans['10001:4']={configurations:null};
 accounts.items.push({id:'4',qq:'10001',zoneId:'4'});
 const first=targets();
 const args={tokens:targets(),overwrite:false};
 assert.equal(args.tokens.length,2);
 assert.notDeepEqual(first,args.tokens);
 assert.throws(()=>call('copy',{...args,tokens:first}),/变更/);
 assert.equal(call('preview').targets[1].token,args.tokens[0]);
 delete store.plans['10001:4'];
 assert.throws(()=>call('copy',args,[{dailyQueue:{active:true,profile:{key:'10001:3'}}}]),/运行中/);
 assert.deepEqual(store.plans,{});
 store.stoppingRoles.set('10001:2',1);
 assert.throws(()=>call('copy',args),/运行中/);
 store.stoppingRoles.clear();
 call('copy',args);
 assert.equal(store.plans['10001:2'].configurations[1].items[0].type,'arena-ranked');
 assert.equal(store.plans['10001:2'].activeId,'default');
 assert.equal(store.plans['10001:3'].configurations.length,2);
 assert.throws(()=>call('copy',args),/变更/);
 assert.throws(()=>call('template',{name:'模\n板'}),/模板名称/);
 call('template',{name:'模板'});
 assert.equal(call('targets').templates[0].name,'第 1 项 · 模板');
 call('copy',{tokens:targets(),template:store.templates[0].id,overwrite:true});
 assert.equal(store.plans['10001:2'].configurations[0].options.skipDone,true);
 assert.doesNotMatch(JSON.stringify(store),/private/);
 assert.deepEqual(store.completed,{});
});

test('role remains busy until both detached queues finish stopping, even on failure',async()=>{
 const {DailyQueue}=require('../app/src/main/daily-queue');
 const store=new DailyPlans('unused');
 function detach(){
  let resolve,reject;
  const work=new Promise((yes,no)=>{resolve=yes;reject=no;});
  const q=new DailyQueue({escort:{stop:()=>work}});
  q.profile={store,key:'role'};q.active=true;q.current={type:'escort'};
  const stopped=q.unbindProfile();
  assert.equal(q.profile,null);
  return {resolve,reject,stopped};
 }
 const a=detach(),b=detach();
 assert.equal(store.stoppingRoles.get('role'),2);
 a.resolve();await a.stopped;
 assert.equal(store.stoppingRoles.get('role'),1);
 b.reject(Error('failed'));await assert.rejects(b.stopped,/failed/);
 assert.equal(store.stoppingRoles.has('role'),false);
});
