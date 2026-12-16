'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const power = require('../app/src/shared/weekly-power');
const { Accounts } = require('../app/src/main/accounts');
const { startPowerMonitor, readWeeklyPower } = require('../app/src/main/power-monitor');

test('compare weekly peaks across a Beijing Monday, including New Year and gaps', () => {
  const before = Date.parse('2027-01-03T15:59:59.999Z');
  const first = power.record(null, 300000, before);
  assert.equal(first.week, '2026-12-28');
  assert.match(power.label(first,before), /暂无对比/);
  const second = power.record(first, 350000, before);
  assert.equal(power.record(second,275000,before).peak,350000);
  assert.equal(power.label(second, before + 1), '上周最高 350000');
  const next = power.record(second, 100000, before + 1);
  assert.deepEqual(next, { week:'2027-01-04', peak:100000, previous:350000 });
  assert.match(power.label(next,before+1), /未达上周最高/);
  assert.match(power.label(power.record(next,352100,before+1),before+1), /\+2100/);
  assert.equal(power.current(second,before+1+7*86400000),null);
});
test('invalid samples cannot affect weekly peaks', () => {
  for (const value of [0, -1, 1000.2, 1e7, Infinity, NaN, '1111', null]) {
    assert.throws(() => power.record(null, value));
    assert.equal(power.current({ week:power.weekStart(), peak:value }), null);
  }
});
test('peaks are isolated by role and unchanged readings skip disk writes', () => {
  const qq = '12345678';
  let saved = [{id:'a',qq,zoneId:'1'}, {id:'b',qq,zoneId:'2'}, {id:'c',qq,zoneId:''}];
  const vault = {read:() => structuredClone(saved), write:data => { saved = structuredClone(data); }};
  const accounts = new Accounts(vault);
  const week = power.weekStart();
  accounts.recordPower('a','1',123400,week);
  accounts.recordPower('a','1',150000,week);
  accounts.recordPower('b','2',300000,week);
  const restart = new Accounts(vault);
  assert.equal(restart.find('a').weeklyPower.peak,150000);
  assert.equal(restart.find('b').weeklyPower.peak,300000);
  assert.throws(() => restart.recordPower('c','',1000,week));
  assert.throws(() => restart.recordPower('a','2',1000,week));
  assert.throws(() => restart.recordPower('a','1',1000,'2020-01-01'));
  restart.recordPower('a','1',null,week);
  assert.equal(restart.find('a').weeklyPower, undefined);
  const write = vault.write;
  vault.write = () => { throw Error('disk full'); };
  assert.equal(restart.recordPower('b','2',290000,week),false);
  assert.throws(() => restart.recordPower('b','2',999999,week),/disk full/);
  assert.equal(restart.find('b').weeklyPower.peak,300000);
  vault.write = write;
  restart.save({id:'b',zoneId:'3'});
  assert.equal(restart.find('b').weeklyPower, undefined);
});

test('cards display peaks only for bound roles with samples', () => {
  const fs = require('fs'), vm = require('vm');
  const context = {window:{}};
  for (const file of ['shared/weekly-power','renderer/account-cards']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../app/src/' + file),'utf8'), context);
  }
  const cards = context.window.EasyAccountCards;
  const card = {id:'abc',zoneId:'1'};
  assert.doesNotMatch(cards.html([card]),/data-power-id/);
  const sampled = {...card, weeklyPower:power.record(power.record(null,500000),470000)};
  assert.match(cards.html([sampled]), /本周最高 500000/);
  assert.doesNotMatch(cards.html([{...sampled,zoneId:''}]),/data-power-id/);
});

function fixture() {
  const vm = require('node:vm');
  const { characterKey } = require('../app/src/main/combat-power-log');
  const state = {
    href:'https://game.huoying.qq.com/main.html?zone_id=17&extra=ignored#ignored',
    raw:'12345678:350000', actions:[], reads:0
  };
  const movie = {easyCombatPower(action) { state.actions.push(action); return state.raw; }};
  state.movies = [movie];
  state.controller = {
    readyContexts:new Set([5]),
    combatPowerKey(uin,url) {
      state.url=url;
      return characterKey(uin,url)==='12345678-17区' ? '12345678-17区' : '';
    },
    api:{ async sendCommand(method,options) {
      state.reads++;
      assert.equal(method,'Runtime.evaluate');
      assert.equal(options.contextId,5);
      const value=vm.runInNewContext(options.expression,{
        URL, location:{href:state.href}, document:{querySelectorAll:()=>state.movies}
      });
      await state.afterSample?.();
      return {result:{value}};
    }}
  };
  return state;
}

test('weekly samples reuse the Flash bridge without starting the gain watcher or reading pixels',async()=>{
  const f=fixture();
  assert.equal(await readWeeklyPower(f.controller),350000);
  assert.deepEqual(f.actions,['weekly']);
  assert.equal(f.url,'https://game.huoying.qq.com/main.html?sServerID=17');
  f.raw='12345678:425000';
  assert.equal(await readWeeklyPower(f.controller),425000);
  f.movies.push(f.movies[0]);
  assert.equal(await readWeeklyPower(f.controller),null);
  f.movies=[];
  assert.equal(await readWeeklyPower(f.controller),null);
});

test('ignore missing, invalid, ambiguous or mismatched Flash readings',async()=>{
  const f=fixture();
  for(const raw of ['',null,'unknown','12345678:0','12345678:1.2','12345678:1e5','12345678:10000000',
    '12345678:400000:1','87654321:500000']){
    f.raw=raw;
    assert.equal(await readWeeklyPower(f.controller),null);
  }
  f.raw='12345678:350000';
  for(const href of ['https://game.huoying.qq.com/main.html?sServerID=18',
    'https://example.org/main.html?sServerID=17','https://game.huoying.qq.com/main.html']){
    f.href=href;
    assert.equal(await readWeeklyPower(f.controller),null);
  }
  f.href='https://game.huoying.qq.com/main.html?sServerID=17';
  f.controller.readyContexts.add(6);
  assert.equal(await readWeeklyPower(f.controller),null);
  f.controller.readyContexts.delete(6);
  f.afterSample=()=>{f.controller.readyContexts=new Set([6]);};
  assert.equal(await readWeeklyPower(f.controller),null);
});

test('first sample is eligible immediately; discard in-flight reads at week, focus and role boundaries',async()=>{
  const f=fixture(),saved=[];
  let poll,active=true,now=Date.parse('2027-01-03T15:59:59.999Z');
  const stop=startPowerMonitor({controller:f.controller,now:()=>now,eligible:()=>active,
    schedule:fn=>{poll=fn;},save:(value,week)=>saved.push([value,week])});
  await poll();
  assert.deepEqual(saved,[[350000,'2026-12-28']]);
  f.afterSample=()=>{now++;};
  await poll();
  f.afterSample=null;
  await poll();
  assert.deepEqual(saved,[[350000,'2026-12-28'],[350000,'2027-01-04']]);
  f.afterSample=()=>{active=false;};
  await poll();
  await poll();
  assert.equal(f.reads,4);
  active=true;
  f.afterSample=stop;
  await poll();
  await poll();
  assert.equal(f.reads,5);
  assert.equal(saved.length,2);
});

test('unavailable Flash, transient failures and missing battle samples never erase a saved peak',async()=>{
  const f=fixture();
  let poll,fail=true,peak=null;
  const stop=startPowerMonitor({controller:f.controller,eligible:()=>true,schedule:fn=>{poll=fn;},
    save:value=>{
      if(fail){fail=false;throw Error('disk full');}
      peak=power.record(peak,value);
    }});
  await poll();
  assert.equal(peak,null);
  await poll();
  assert.equal(peak.peak,350000);
  f.afterSample=()=>{throw Error('frame detached');};
  await poll();
  f.afterSample=null;
  f.raw='';
  await poll();
  f.raw='12345678:320000';
  await poll();
  assert.equal(peak.peak,350000);
  f.raw='12345678:500000';
  await poll();
  assert.equal(peak.peak,500000);
  stop();
});

test('the packaged #71 bridge matches the checked-in weekly reader',()=>{
  const source=require('node:fs').readFileSync(require.resolve('../scripts/combat-power/EasyCombatPower.as'),'utf8');
  const built=require('../app/src/main/combat-power-bridge.json');
  const hash=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
  assert.ok([hash(source),hash(source.replace(/\r?\n/g,'\r\n'))].includes(built.source));
  const bytes=Buffer.from(built.abc,'base64');
  for(const name of ['easyCombatPower','weekly','battlePower','isBattling'])assert.ok(bytes.includes(name));
});

test('40 background roles use at most one sampler, with clean stop, hot toggle and role replacement',()=>{
  const {foregroundPower}=require('../app/src/main/power-monitor');
  const events=[];
  let id=null;
  const power=foregroundPower(()=>id,({guest})=>{
    events.push(guest.id);
    return ()=>events.push(-guest.id);
  });
  const unbind=Array.from({length:40},(_,i)=>power.bind({guest:{id:i+1}}));
  assert.deepEqual(events,[]);
  id=7;power.sync();power.sync();
  id=30;power.sync();
  unbind[6]();
  const last=power.bind({guest:{id:30}});
  unbind[29]();
  id=null;power.sync();
  id=30;power.sync();last();
  assert.deepEqual(events,[7,-7,30,-30,30,-30,30,-30]);
});

test('prefixed UIN passes the same role check, mismatches and invalid prefixes fail',async()=>{
 const f=fixture();
 for(const prefix of ['o','O00']){
  f.raw=prefix+'12345678:410000';
  assert.equal(await readWeeklyPower(f.controller),410000);
 }
 for(const raw of ['o87654321:410000','oo12345678:410000']){
  f.raw=raw;
  assert.equal(await readWeeklyPower(f.controller),null);
 }
});
test('timeout discards late results, logs once per failure streak and keeps polling',async()=>{
 const f=fixture(),logs=[],saved=[];
 let poll,release;
 f.controller.log=m=>logs.push(m);
 f.afterSample=()=>new Promise(resolve=>{release=resolve;});
 const stop=startPowerMonitor({controller:f.controller,eligible:()=>true,timeoutMs:10,
  schedule:fn=>{poll=fn;},save:v=>saved.push(v)});
 await poll();
 release();
 f.afterSample=()=>{throw Error('sensitive');};
 await poll();
 assert.equal(logs.length,1);
 assert.match(logs[0],/读取失败/);
 f.afterSample=null;
 await poll();
 assert.deepEqual(saved,[350000]);
 stop();
});
test('write errors are reported without exception details and sampling recovers',async()=>{
 const f=fixture(),logs=[];
 let poll,count=0;
 f.controller.log=m=>logs.push(m);
 const stop=startPowerMonitor({controller:f.controller,eligible:()=>true,
  schedule:fn=>{poll=fn;},save:async()=>{if(++count!==3)throw Error('sensitive');}});
 for(let i=0;i<4;i++)await poll();
 stop();
 assert.equal(logs.length,2);
 for(const log of logs){assert.match(log,/保存失败/);assert.doesNotMatch(log,/sensitive/);}
});
