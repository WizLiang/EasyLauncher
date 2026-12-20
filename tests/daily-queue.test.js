'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {DailyQueue} = require('../app/src/main/daily-queue');

test('loading and switching saved plans recover valid rows without rewriting the saved queue', async () => {
  const saved = [
    {type: 'survival', enabled: true, options: null},
    {type: 'survival', enabled: false},
    {type: 'arena', enabled: true, options: {mode: 'ranked'}},
    {type: 'arena-ranked', enabled: false},
    {type: 'obsolete', enabled: true},
    {type: 'escort'}
  ];
  let profile = {activeId: 'old', configurations: [
    {id: 'old', name: '旧配置', items: saved},
    {id: 'empty', name: '空配置', items: []}
  ]};
  const original = JSON.stringify(profile);
  const store = {
    readProfile: () => profile,
    writeProfile: (_, next) => { profile = next; }
  };
  const queue = new DailyQueue({});
  await queue.bindProfile(store, 'role');
  assert.equal(JSON.stringify(profile), original);
  const state = queue.state();
  assert.deepEqual(state.items.map(({type, enabled}) => [type, enabled]), [
    ['survival', false], ['arena-ranked', true]
  ]);
  assert.equal(state.skippedItems, 4);
  assert.equal(queue.configure('select', {id: 'empty'}).skippedItems, 0);
  assert.equal(queue.configure('select', {id: 'old'}).skippedItems, 4);
  assert.throws(() => queue.save([state.items[0], state.items[0]]), /无效或重复/);
  assert.equal(JSON.stringify(profile), original);
  assert.equal(queue.save(state.items).skippedItems, 0);
  assert.deepEqual(profile.configurations[0].items, state.items);
});

test('switching roles invalidates pending bindings and commands from the previous role', async () => {
  let finish;
  const store = {
    readProfile: key => ({activeId:'default',configurations:[{id:'default',name:key,items:[]}]}),
    writeProfile() { assert.fail('a stale command wrote a profile'); }
  };
  const queue = new DailyQueue({escort:{stop:() => new Promise(resolve => {finish=resolve;})}});
  await queue.bindProfile(store, 'first');
  const first = queue.state();
  queue.active = true; queue.current = {type:'escort'};
  const obsolete = queue.bindProfile(store, 'obsolete');
  const cleared = queue.unbindProfile();
  assert.equal(queue.profile, null);
  assert.equal(queue.state().configurationId, null);
  const active = queue.bindProfile(store, 'second');
  finish();
  await Promise.all([obsolete, cleared, active]);
  assert.equal(queue.profile.key, 'second');
  assert.throws(() => queue.save([], false, 'default', first.planRevision), /更新/);
  assert.throws(() => queue.configure('create', {expectedId:'default', expectedRevision:first.planRevision}), /更新/);
  assert.throws(() => queue.start('default', first.planRevision), /更新/);
});

test('a stale panel cannot overwrite a plan saved in another window', async () => {
  let profile = {activeId: 'old', configurations: [{id: 'old', name: '旧配置', items: []}]};
  const store = {
    readProfile: () => profile,
    writeProfile: (_, next) => { profile = next; }
  };
  const first = new DailyQueue({}), second = new DailyQueue({});
  await first.bindProfile(store, 'role');
  await second.bindProfile(store, 'role');
  const stale = second.state();
  const saved = first.save([{type: 'wanted', enabled: true}], false, 'old', first.state().planRevision);
  assert.throws(() => second.save([], true, 'old', stale.planRevision), /执行计划已更新/);
  const latest = second.state();
  assert.deepEqual(latest.items, saved.items);
  assert.equal(latest.trustAfter, false);
  assert.equal(second.save(latest.items, true, 'old', latest.planRevision).trustAfter, true);
});

test('daily progress survives midnight and resets at 05:00 Beijing time',()=>{
 const q=new DailyQueue({});
 const day=q.day(Date.parse('2026-01-02T23:59:59+08:00'));
 assert.equal(q.day(Date.parse('2026-01-03T00:00:00+08:00')),day);
 assert.equal(q.day(Date.parse('2026-01-03T04:59:59+08:00')),day);
 assert.equal(q.day(Date.parse('2026-01-03T05:00:00+08:00')),day+1);
});

test('skip successful tasks across restarts per role and Beijing day, respecting trusteeship', async t => {
  const fs = require('node:fs');
  const {DailyPlans} = require('../app/src/main/daily-plans');
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'el-daily-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const file = dir+'/plans.json';
  let now = Date.parse('2026-01-02T04:59:59+08:00'), runs = 0, summary = '体力不足';
  const work = [];
  const clock = {now:()=>now, setTimeout:fn=>work.push(fn),clearTimeout(){}};
  const survival = {start(){runs++},state:()=>({summary})};
  let entries=0;
  const trusteeship={start(){entries++;},state:()=>({summary:'已进入游戏托管'})};
  const queue = new DailyQueue({survival,trusteeship},clock);
  const role = '10001:2';
  await queue.bindProfile(new DailyPlans(file),role);
  queue.save([{type:'survival',enabled:true,options:{}}],true,undefined,undefined,true);
  async function run(){
    queue.start();
    while(work.length)await work.shift()();
  }
  await run();
  summary = '生存演习已完成';
  queue.save(queue.items,false);
  await run();
  assert.equal(runs,2);
  const store = new DailyPlans(file);
  const day = queue.day();
  store.markCompleted(role,day-1,{type:'escort',options:{}});
  assert.equal(new DailyPlans(file).hasCompleted(role,day,queue.items[0]),true);
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).completed,undefined);
  assert.equal(store.hasCompleted('10001:3',day,queue.items[0]),false);
  assert.equal(store.hasCompleted(role,day,{type:'survival',options:{difficulty:99}}),false);
  await queue.unbindProfile();
  await queue.bindProfile(store,role);
  assert.equal(queue.state().skipDone,true);
  await run();
  assert.equal(queue.summary,'今日已全部完成');
  assert.equal(entries,1);
  queue.save(queue.items,true);
  await run();
  assert.equal(queue.summary,'队列已完成，已进入游戏托管');
  assert.equal(entries,2);
  trusteeship.start=async()=>{throw Error('托管卡不足');};
  await run();
  assert.equal(queue.summary,'任务已结束，进入游戏托管失败');
  assert.match(queue.activity.at(-1).message,/托管卡不足/);
  assert.equal(runs,2);
  now+=1000;
  queue.save(queue.items,false);
  await run();
  assert.equal(runs,3);
  queue.save(queue.items,false,undefined,undefined,false);
  await run();
  assert.equal(runs,4);
});

test('late polling does not credit yesterday’s completion to today',async()=>{
  let now=Date.parse('2026-01-02T04:59:59+08:00'), recorded;
  const clock={now:()=>now,setTimeout(){},clearTimeout(){}};
  const {NinjaQuiz}=require('../app/src/main/ninja-quiz');
  const ninjaQuiz=new NinjaQuiz({},()=>[],()=>{},clock);
  ninjaQuiz.start=async()=>{ninjaQuiz.active=true;};
  const queue=new DailyQueue({ninjaQuiz},clock);
  const profile={activeId:'a',configurations:[{id:'a',name:'test',items:[{type:'ninja-quiz',enabled:true}]}]};
  await queue.bindProfile({readProfile:()=>profile,markCompleted:(_,day)=>{recorded=day;}},'role');
  queue.start();
  await queue.next(queue.epoch);
  const yesterday=queue.day();
  await ninjaQuiz.stop('忍者测验已完成');
  now+=2000;
  queue.observe(queue.epoch);
  assert.equal(recorded,yesterday);
  assert.notEqual(recorded,queue.day());
});

test('team friendship eligibility is always rechecked in quota mode',async()=>{
  let runs=0;
  const teamDungeon={start(){runs++;},state:()=>({summary:'奖励次数已用完'})};
  const queue=new DailyQueue({teamDungeon},{now:()=>1,setTimeout(){},clearTimeout(){}});
  const profile={activeId:'a',configurations:[{id:'a',name:'test',options:{skipDone:true},items:[{type:'team-dungeon',enabled:true}]}]};
  await queue.bindProfile({readProfile:()=>profile,hasCompleted:()=>true},'role');
  queue.start();
  await queue.next(queue.epoch);
  assert.equal(runs,1);
});

test('unreadable history is preserved and retried before saving another role',t=>{
  const fs=require('node:fs');
  const {DailyPlans}=require('../app/src/main/daily-plans');
  const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'el-history-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=dir+'/plans.json', item={type:'escort',options:{}};
  const first=new DailyPlans(file);
  first.markCompleted('10001:2',7,item);
  const original=fs.readFileSync(first.historyFile);
  fs.writeFileSync(first.historyFile,'!');
  const retry=new DailyPlans(file);
  assert.throws(()=>retry.markCompleted('10002:3',7,item),/保留/);
  assert.equal(fs.readFileSync(first.historyFile,'utf8'),'!');
  fs.writeFileSync(first.historyFile,original);
  retry.markCompleted('10002:3',7,item);
  const reopened=new DailyPlans(file);
  for(const key of ['10001:2','10002:3'])assert.equal(reopened.hasCompleted(key,7,item),true);
});

test('retry runs only failures without trusteeship or losing previous results',async()=>{
  const work=[],ran=[];
  let summary='异常';
  const queue=new DailyQueue({survival:{start(){ran.push('survival');},state:()=>({summary})}},
    {now:()=>1,setTimeout:fn=>work.push(fn),clearTimeout(){}});
  const profile={activeId:'a',configurations:[{id:'a',name:'test',options:{skipDone:true,trustAfter:true},
    items:['wanted','survival','team-dungeon'].map(type=>({type,enabled:true}))}]};
  await queue.bindProfile({readProfile:()=>profile,hasCompleted:(_,day,item)=>item.type==='wanted'},'role');
  queue.start();
  while(work.length)await work.shift()();
  const report=queue.state().report;
  assert.deepEqual([report.today,report.tracked,report.already,report.error,report.waiting],[1,2,1,1,1]);
  summary='生存演习已完成';
  queue.start('a',queue.planRevision,true);
  while(work.length)await work.shift()();
  assert.deepEqual(ran,['survival','survival']);
  assert.equal(queue.state().report.success,1);
  assert.equal(queue.state().report.waiting,1);
  assert.equal(queue.summary,'失败任务重试结束');
  assert.throws(()=>queue.start('a',queue.planRevision,true),/没有可重试/);
});

test('retry respects newer completion records and shows unavailable history',async()=>{
 const store={historyUnavailable:true,hasCompleted:()=>!store.historyUnavailable,
  readProfile:()=>({activeId:'a',configurations:[{id:'a',name:'A',items:[{type:'wanted',enabled:true}],options:{skipDone:true}}]})};
 const q=new DailyQueue({},{now:()=>1,setTimeout(){},clearTimeout(){}});
 const profile=store.readProfile();
 store.readProfile=()=>profile;
 await q.bindProfile(store,'a');
 assert.equal(q.report().unavailable,true);
 q.retry=true;q.results.wanted='stopped';
 assert.equal(q.report().retryable,1);
 store.historyUnavailable=false;
 q.start('a',q.planRevision,true);
 await q.next(q.epoch);
 assert.equal(q.report().already,1);
 assert.equal(q.report().retryable,0);
});

test('stop between successful retry and next tick preserves settled result',async()=>{
 const q=new DailyQueue({wanted:{stop(){}}},{now:()=>1,setTimeout(){},clearTimeout(){}});
 q.items=[{type:'wanted',enabled:true}];
 q.active=true;q.retry=true;q.skipDone=false;q.current=q.items[0];
 q.results.wanted='success';
 await q.stop();
 assert.equal(q.results.wanted,'success');
 assert.equal(q.report().retryable,0);
});

test('completed survival retry cannot be stopped or dispatched twice before next tick',async()=>{
 let starts=0,stops=0;
 const service={state:()=>({active:false,summary:'生存演习已完成'}),start:()=>starts++,stop:()=>stops++};
 const q=new DailyQueue({survival:service},{now:()=>1,setTimeout(){},clearTimeout(){}});
 q.setPlan([{type:'survival',enabled:true}],false);
 q.skipDone=false;q.results.survival='error';
 q.start(undefined,undefined,true);
 await q.next(q.epoch);
 assert.equal(q.results.survival,'success');
 await q.stop();
 assert.equal(stops,0);
 assert.equal(q.report().retryable,0);
 assert.throws(()=>q.start(undefined,undefined,true),/没有可重试/);
 assert.equal(starts,1);
});

test('stop observes settled fixed rounds before the next retry poll',async()=>{
 const {ROUNDS_DONE}=require('../app/src/main/team-dungeon');
 let completed=0;
 const service={active:false,finishedAt:123,state:()=>({active:false,summary:ROUNDS_DONE})};
 const q=new DailyQueue({teamDungeon:service},{now:()=>123,setTimeout(){},clearTimeout(){}});
 q.profile={key:'role',store:{readProfile:()=>q.profileData,markCompleted:()=>completed++}};
 q.current={type:'team-dungeon',enabled:true,options:{rounds:5}};
 q.items=[q.current];q.active=true;q.retry=true;q.results['team-dungeon']='running';
 await q.stop();
 assert.equal(completed,1);
 assert.equal(q.results['team-dungeon'],'success');
 assert.equal(q.report().retryable,0);
});

test('rewarded rounds count as complete but cleanup failure halts following tasks',async()=>{
 for(const active of [false,true]){
  let records=0,recordDay;
  const service={active,rewardedAt:75599999,finishedAt:75600001,state:()=>({active,summary:'关闭页面超时',completed:5}),stop(){}};
  const q=new DailyQueue({teamDungeon:service},{now:()=>123,setTimeout(){},clearTimeout(){}});
  q.profile={key:'role',store:{readProfile:()=>q.profileData,markCompleted:(_,day)=>{records++;recordDay=day;}}};
  q.current={type:'team-dungeon',enabled:true,options:{rounds:5}};
  q.items=[q.current];q.active=true;q.retry=true;q.results['team-dungeon']='running';
  if(active)await q.interrupted();else q.observe(q.epoch);
  assert.equal(q.profile.store.interrupted,undefined);
  assert.equal(recordDay,0);
  assert.equal(q.active,false);
  assert.equal(records,1);
  assert.equal(q.results['team-dungeon'],'success');
  assert.equal(q.report().retryable,0);
 }
});

test('rewarded team runs with failed local writes retain a verification prompt after interruption',async()=>{
 for(const active of [true,false]){
  const service={active,rewardedAt:100,finishedAt:101,state:()=>({active,summary:'关闭页面超时',completed:5}),stop(){}};
  const q=new DailyQueue({teamDungeon:service},{now:()=>123,setTimeout(){},clearTimeout(){}});
  const store={readProfile:()=>q.profileData,markCompleted(){throw Error('disk full');}};
  q.profile={key:'role',store};
  q.current={type:'team-dungeon',enabled:true,options:{rounds:5}};
  q.items=[q.current];q.active=true;q.results['team-dungeon']='running';
  await q.interrupted();
  assert.deepEqual(store.interrupted.get('role'),{type:'team-dungeon',day:q.day()});
  assert.equal(q.results['team-dungeon'],'success');
 }
});
