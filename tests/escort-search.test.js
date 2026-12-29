'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const vm = require('node:vm');
const {browseBridge, EscortSearch} = require('../app/src/main/escort-search');
const {searchPlan} = require('../app/src/main/escort-search-plan');

const options = {list:'目标', exact:false, couponsOnly:false};
const first = ['青松','白鹭','黄沙'];
const samples = [...first, '秋日','小舟','纸伞','雨燕','晚霞'];
function screen(labels, offset = 0, overrides = {}) {
  const tags = [{kind:'quota',path:'1/',y:8,value:'3/3'}];
  labels.slice(offset,offset+3).forEach((value,i) => {
    const {role = value, reward = 'coupon', fee = ''} = typeof value === 'string' ? {} : value;
    const tag = (kind, v = '') => tags.push({kind,path:'1/2/'+(4+i)+'/',y:100+100*i,slot:offset+i,value:v});
    tag('route');
    tag('attack','listener');
    if (role) tag('role',role.includes('区-') ? role : '11区-'+role);
    if (reward) tag(reward);
    if (fee) tag(fee);
  });
  return {state:'list',tags,paging:{scroll:'unseen',refresh:'control',total:labels.length,...overrides}};
}

// Only the synthetic object below ever receives evaluate(). Do not use a
// browser, network, player profile or real server when running this suite.
function fixture(labels = first) {
  const env = {
    now:10000, id:1, view:1, batch:1, revision:0, here:true, controls:{scroll:true,refresh:'ready'},
    url:'https://game.huoying.qq.com/main.html?sServerID=42', frames:[], sent:[], calls:[],
    data:screen(labels), output:'sent', binding:{key:'fixture:42'}
  };
  const host = new EscortSearch(() => env.now);
  const movie = {
    easyEscortBrowse(gate,action,version,deadline) {
      env.frames.push([gate,action,version,deadline]);
      if (action !== 'look') {
        env.sent.push([action,env.now]);
        return env.output;
      }
      const frame = {view:env.view, batch:env.batch, revision:++env.revision, raw:env.data, ...env.controls};
      return env.bad ?? JSON.stringify(frame);
    }
  };
  env.movies = [movie];
  const controller = env.controller = {contents:{}, readyContexts:new Set([19]), officialGameContexts:new Set([19]),
    api:{async sendCommand(method,params) {
      env.calls.push({method,...params});
      const result = vm.runInNewContext(params.expression, {
        document:{querySelectorAll:() => env.movies}, location:{href:env.url}, URL
      });
      if (env.intercept) await env.intercept();
      if (env.fail) throw Error('untrusted message');
      return {result:{value:result}};
    }}
  };
  env.adapter = browseBridge(controller.contents);
  env.host = host;
  env.run = (action, opts, id = env.id) => host.run(controller,env.binding,() => env.here,{action,id,options:opts});
  env.start = (opts = options) => env.run('start',opts);
  env.step = (ms = 200) => { env.now+=ms; return env.run('step'); };
  env.repeat = async (ms = 200) => { await env.step(ms); return env.step(); };
  env.stable = async opts => { await env.start(opts); return env.step(); };
  env.untilStop = async () => {
    for (let i=0; i<90; i++) {
      const r = await env.step();
      if (r.state !== 'waiting') return r;
    }
    assert.fail('search never stopped');
  };
  env.moves = () => env.sent.map(([action]) => action);
  return env;
}

test('劫掠查找 · 入口中两个组件各一份，测试版仍禁止通用输入和委托操作', () => {
  const source = fs.readFileSync(require.resolve('../scripts/activity/EasyEscortBrowse.hx'));
  const adapter = require('../app/src/main/escortbrowse-adapter.json');
  assert.equal(adapter.source,createHash('sha256').update(source).digest('hex'));
  const abc = Buffer.from(adapter.abc,'base64');
  assert.doesNotMatch(abc.toString(),/sendCommand|sendRequest|sendInputEvent|接受委托|取消委托|元宝|paidOnce|confirmCost|情报书/);
  assert.match(abc.toString(),/刷新列表/);
  const {tag,injectBridge} = require('../app/src/main/visibility-swf');
  const body = Buffer.concat([Buffer.alloc(5),tag(69,Buffer.from([8,0,0,0])),
    tag(82, Buffer.concat([Buffer.alloc(4),Buffer.from('original\0')])),Buffer.alloc(2)]);
  const header = Buffer.from('FWS\x0b\0\0\0\0','binary');
  header.writeUInt32LE(body.length+8,4);
  const contents = {};
  const bytes = injectBridge(Buffer.concat([header,body]), Buffer.from('fixture'),contents);
  for (const name of ['escortWatch','escortBrowse']) {
    const marker = Buffer.from('EasyLauncher.'+name+'\0');
    assert.ok(bytes.indexOf(marker)>0);
    assert.equal(bytes.indexOf(marker),bytes.lastIndexOf(marker));
  }
  assert.equal(bytes.includes('EASY_LIST_0000000000000000000000'),false);
  assert.deepEqual(injectBridge(bytes,Buffer.from('fixture'),contents),bytes);
  assert.notDeepEqual(browseBridge({}),browseBridge({}));
});

test('劫掠查找 · 六行列表按位置翻页，换用另一种控件后要重新稳定两次', async () => {
  for (const mode of ['index','percent']) {
    const labels=samples.slice(0,6);
    const e=fixture(labels);
    const logs=[];
    e.controller.log=s=>logs.push(s);
    Object.assign(e.controls,{mode,listState:'mouse',buttonState:'disabled',refresh:'disabled'});
    const opts={...options,list:labels[5]};
    await e.start(opts);
    e.controls.mode='wheel';
    assert.equal((await e.step()).reason,'settling');
    assert.deepEqual(e.moves(),[]);
    e.controls.mode=mode;
    assert.equal((await e.step()).reason,'settling');
    assert.deepEqual(e.moves(),[]);
    assert.equal((await e.step()).reason,'down');
    e.data=screen(labels,3);
    const reply=await e.repeat();
    assert.deepEqual([reply.state,reply.row],['found',3]);
    assert.deepEqual(e.moves(),['down']);
    assert.ok(logs[0].includes('导航='+mode));
    assert.match(logs[0],/列表控件=mouse 刷新控件=disabled/);
    assert.doesNotMatch(logs.join(' '),/纸伞|青松|11区/);
  }
});

test('劫掠查找 · 每种操作仅首次确认后记一次状态，未移动不报告成功',async () => {
  const e=fixture(samples), logs=[];
  e.controller.log=s=>logs.push(s);
  await e.stable();
  assert.equal(logs.length,1);
  e.data=screen(samples,3);
  assert.equal((await e.repeat()).reason,'down');
  e.data=screen(samples,5);
  assert.equal((await e.repeat()).reason,'refresh');
  assert.deepEqual(logs.slice(1),['劫掠查找 回读=down 状态=confirmed']);
  e.data=screen(['未记录的目标',...samples]);
  e.batch++;
  await e.step(1000);
  assert.equal(logs.length,2);
  assert.equal((await e.step()).state,'found');
  assert.deepEqual(logs.slice(2),['劫掠查找 回读=refresh 状态=confirmed']);
  assert.doesNotMatch(logs.join(' '),/名单|命中|目标|青松|纸伞|未记录|found/);
  const stale=fixture(samples), failure=[];
  stale.controller.log=s=>failure.push(s);
  await stale.start();
  await stale.untilStop();
  assert.deepEqual(failure.slice(1),['劫掠查找 回读=down 状态=unconfirmed']);
  assert.deepEqual(stale.moves(),['down']);
});

test('劫掠查找 · 区分列表本身和外层禁用，不能把未知状态写入日志',async()=>{
  for (const [source,expected] of [['parent','parent'],['children','children'],['rows','rows'],
    ['disabled','disabled'],['panel','panel'],['covered','covered'],['coveredESPVNUH','coveredESPVNUH'],['coveredSecret','unknown'],['modal','modal'],['outer','outer'],['noHits','noHits'],['intercept','intercept'],['mock-string','unknown']]) {
    const e=fixture(samples), logs=[];
    e.controller.log=s=>logs.push(s);
    e.bad=JSON.stringify({blocked:'inactive', raw:e.data, listState:source, buttonState:'disabled'});
    assert.equal((await e.stable()).reason,'inactive');
    assert.deepEqual(e.moves(),[]);
    assert.ok(logs[0].includes('列表控件='+expected+' 刷新控件=disabled'));
    assert.doesNotMatch(logs[0],/mock-string/);
  }
});

test('劫掠查找 · 导航日志仅接受已知状态，拒绝任意字段文本', async () => {
  const e=fixture(samples);
  const logs=[];
  e.controller.log=s=>logs.push(s);
  Object.assign(e.controls,{mode:'private-sentinel',flags:'private-sentinel',listState:'private-sentinel',buttonState:'private-sentinel'});
  await e.start();
  assert.match(logs[0],/导航=wheel .*列表控件=unknown 刷新控件=unknown/);
  assert.doesNotMatch(logs.join(' '),/private-sentinel/);
  assert.deepEqual(e.moves(),[]);
});

test('劫掠查找 · 首屏命中就停止，先比名单项，再比行号，名单和角色文字都不跨边界', async () => {
  const e=fixture(['风一','【花】乙','✿花✿丙','目标']);
  const result=await e.stable({...options,list:'花、风、只在本机',prefix:true,ignoreDecorations:true});
  assert.equal(result.state,'found');
  assert.equal(result.reason,'partial');
  assert.equal(result.row,2);
  assert.equal(result.result.rows[1].match,1);
  assert.deepEqual(e.moves(),[]);
  assert.equal((await e.step()).state,'stopped');
  assert.equal(e.frames.length,2);
  const [gate]=e.frames[0];
  assert.ok(e.adapter.includes(gate));
  assert.equal(e.host.jobs.has(e.controller),false);
  for (const c of e.calls) {
    assert.equal(c.method,'Runtime.evaluate');
    assert.equal(c.contextId,19);
    assert.doesNotMatch(c.expression,/风|花|只在本机|fixture|传送攻击|sendInputEvent/);
  }
  assert.doesNotMatch(JSON.stringify(result),/风|花|只在本机|gate|tags|11区/);
});

test('劫掠查找 · 4 至 8 人的重叠滚动不会跳过行，少于六人也能命中', async () => {
  for (let count=4;count<=8;count++) {
    const rows=[...samples.slice(0,count-1),'目标'];
    const e=fixture(rows);
    let response=await e.stable();
    for (let i=3;i<count;i+=3) {
      assert.equal(response.reason,'down');
      e.data=screen(rows,Math.min(i,count-3));
      response=await e.repeat();
    }
    assert.equal(response.state,'found');
    assert.equal(response.row,3);
    assert.equal(response.result.paging.total,count);
    assert.equal(response.result.paging.first,count-2);
    assert.deepEqual(e.moves(),Array(Math.ceil(count/3)-1).fill('down'));
  }
});

test('劫掠查找 · 9 人中途开始，刷新后 10 人保留滚动位置，回顶再扫到第 10 人',async()=>{
  const nine=[...samples,'纸船'];
  const ten=[...nine,{role:'【目标】末行',reward:'coupon'}];
  const e=fixture(nine);
  e.data=screen(nine,5);
  const opts={...options,prefix:true,ignoreDecorations:true,couponsOnly:true};
  assert.equal((await e.stable(opts)).reason,'up');
  for(const [start,next] of [[2,'up'],[0,'down'],[3,'down'],[6,'refresh']]){
    e.data=screen(nine,start);
    assert.equal((await e.repeat()).reason,next);
  }
  assert.deepEqual(e.moves(),['up','up','down','down','refresh']);
  e.batch++;
  // The refreshed list kept the old first visible index. It must not
  // skip earlier rows or confuse rows 8 and 9 with the new last row.
  for(const [start,next,delay] of [[6,'up',1000],[3,'up'],[0,'down'],[3,'down'],[6,'down']]){
    e.data=screen(ten,start);
    assert.equal((await e.repeat(delay)).reason,next);
  }
  e.data=screen(ten,7);
  const hit=await e.repeat();
  assert.deepEqual([hit.state,hit.row,hit.result.paging.first,hit.result.paging.total],['found',3,8,10]);
  assert.deepEqual(e.moves(),['up','up','down','down','refresh','up','up','down','down','down']);
  assert.doesNotMatch(JSON.stringify(hit),/目标|末行|纸船|11区/);
});

test('劫掠查找 · 从底部开始时先回首屏，首屏即使名单项靠后也先提醒', async () => {
  const labels=['首屏命中',...first,'末屏命中'];
  const e=fixture(labels);
  e.data=screen(labels,2);
  assert.equal((await e.stable({...options,list:'末屏命中,首屏命中'})).reason,'up');
  e.data=screen(labels,0);
  assert.equal((await e.repeat()).row,1);
  assert.deepEqual(e.moves(),['up']);
});

test('劫掠查找 · 只有滚动条和总数不能替代可见角色的行号，仍能提醒本屏命中', async () => {
  for (const [labels,scroll] of [[samples,'top'],[first,'fixed']]) {
    const e=fixture(labels);
    e.data.paging.scroll=scroll;
    for (const t of e.data.tags) delete t.slot;
    await e.start();
    const stopped=await e.untilStop();
    assert.equal(stopped.state,'stopped');
    assert.deepEqual(e.moves(),[]);
    const hit=await e.stable({...options,list:labels[1]});
    assert.deepEqual([hit.state,hit.row],['found',2]);
    assert.deepEqual(e.moves(),[]);
  }
});

test('劫掠查找 · 单屏名单变化后需重新连续核对，不能用前一屏的次数刷新', async () => {
  const e=fixture();
  assert.equal((await e.stable()).reason,'probe');
  assert.equal((await e.step()).reason,'probe');
  e.data=screen(['替换', ...first.slice(1)]);
  assert.equal((await e.step()).reason,'settling');
  assert.equal((await e.step()).reason,'probe');
  assert.equal((await e.step()).reason,'probe');
  assert.deepEqual(e.moves(),[]);
  assert.equal((await e.step()).reason,'refresh');
  assert.deepEqual(e.moves(),['refresh']);
});

test('劫掠查找 · 返回顶部后再向下翻仍要验证行号，不能把顶部皮肤当作完整绑定', () => {
  const observe=searchPlan();
  const result={state:'list',remaining:3,signals:{names:3},paging:{scroll:'top',total:6,refresh:'control'},
    rows:first.map(()=>({name:true,match:null}))};
  const frame={at:1,stable:true,result,controls:{view:1,batch:1,scroll:true,refresh:'ready'}};
  assert.equal(observe(frame).reason,'scroll');
});

test('劫掠查找 · 两屏扫完才刷新，至少一秒后核对新一批，同名列表也可继续等人',async () => {
  const labels=samples.slice(0,6), e=fixture(labels);
  for (let round=1;round<=3; round++) {
    const head=round===1 ? await e.stable() : await e.repeat();
    assert.equal(head.reason,'down');
    assert.equal(head.round,round);
    e.data=screen(labels,3);
    const last=await e.repeat();
    assert.equal(last.reason,'refresh');
    assert.equal(last.delay,1000);
    assert.equal(last.result,undefined);
    const before=e.calls.length;
    assert.equal((await e.step(999)).delay,1);
    assert.equal(e.calls.length,before);
    assert.equal((await e.step(1)).reason,'settling');
    assert.equal((await e.step()).reason,'oldList');
    e.data=screen(round===3 ? [...first.slice(0,2),'目标'] : labels);
    e.batch++;
  }
  const done=await e.repeat();
  assert.equal(done.round,4);
  assert.equal(done.row,3);
  assert.deepEqual(e.moves(),['down','refresh','down','refresh','down','refresh']);
});

test('劫掠查找 · 已确认空列表和 1 至 3 人时都连续三次核对再刷新',async () => {
  for (const count of [0,1,2,3]) {
    const e=fixture(first.slice(0,count));
    assert.equal((await e.stable()).reason,'probe');
    assert.equal((await e.step()).reason,'probe');
    assert.deepEqual(e.moves(),[]);
    assert.equal((await e.step()).reason,'refresh');
    assert.deepEqual(e.moves(),['refresh']);
    e.batch++;
    e.data=screen(['目标']);
    assert.equal((await e.repeat(1000)).row,1);
  }
});

test('劫掠查找 · 名字没加载、残留行或没有总数时，不能按空列表刷新', async () => {
  for (const data of [
    screen([],0,{total:undefined}), screen(first,0,{total:0}), screen([],0,{refresh:'text'}),
    screen([],0,{scroll:'middle'}), screen([],0,{scroll:'multiple'}), screen([],0,{total:3})
  ]) {
    const e=fixture();
    e.data=data;
    assert.equal((await e.start()).state,'stopped');
    assert.deepEqual(e.moves(),[]);
  }
  const stale=fixture([]);
  await stale.start();
  assert.equal((await stale.untilStop()).reason,'noProgress');
  assert.deepEqual(stale.moves(),['refresh']);
});

test('劫掠查找 · 点券是奖励字段，免费、收费和消耗未知都能独立命中',async () => {
  const prefs={...options,couponsOnly:true};
  for (const fee of ['free','cost','']) {
    const e=fixture([{role:'目标甲',fee:'cost',reward:'copper'},{role:'目标乙',fee}]);
    const r=await e.stable(prefs);
    assert.equal(r.row,2);
    assert.equal(r.result.rows[1].cost,fee==='cost');
    assert.equal(r.result.rows[1].free,fee==='free');
    assert.deepEqual(e.moves(),[]);
  }
  const e=fixture([{role:'目标未知',reward:null,fee:'cost'},...first]);
  assert.equal((await e.stable(prefs)).reason,'reward');
  assert.deepEqual(e.moves(),[]);
});

test('劫掠查找 · 非目标行奖励未知时，已确认点券目标仍会停在该行', async () => {
  const e=fixture([{role:'别的玩家',reward:''},{role:'目标',reward:'coupon',fee:'cost'},'青松','后排']);
  const r=await e.stable({...options,couponsOnly:true});
  assert.deepEqual([r.state,r.row],['found',2]);
  assert.deepEqual(e.moves(),[]);
  assert.equal(r.result.rows[1].cost,true);
  const f=fixture([{role:'目标甲',reward:''},{role:'目标乙',reward:'coupon'},'青松','后排']);
  assert.equal((await f.stable({...options,couponsOnly:true})).reason,'reward');
  assert.deepEqual(f.moves(),[]);
});

test('劫掠查找 · 同名、缺行、次数变动和空名单只停不翻', async () => {
  for (const list of ['', '  ，、\n', '\u200B','星'.repeat(49)]) {
    const e=fixture();
    assert.equal((await e.start({...options,list})).reason,'options');
    assert.equal(e.calls.length,0);
  }
  for(const [labels,reason] of [[['1区-目标','2区-目标'],'ambiguous'],[[{role:null},...first],'incomplete']]) {
    const e=fixture(labels);
    assert.equal((await e.stable()).reason,reason);
    assert.deepEqual(e.moves(),[]);
  }
  for (const remaining of ['0/3','2/3',null]) {
    const e=fixture(samples);
    await e.start();
    if (remaining) e.data.tags[0].value=remaining;
    else e.data.tags.shift();
    assert.equal((await e.step()).reason,remaining==='0/3'?'empty':'quota');
    assert.deepEqual(e.moves(),[]);
  }
});

test('劫掠查找 · 翻页后行号先变、旧文字滞留时不漏掉最后一人',async()=>{
  for (const n of [4,5,6]) {
    const labels=[...samples.slice(0,n-1),'目标'];
    const e=fixture(labels);
    const stale=screen(labels,n-3);
    const old=e.data.tags.filter(t=>t.kind==='role');
    stale.tags.filter(t=>t.kind==='role').forEach((t,i)=>{t.value=old[i].value;});
    assert.equal((await e.stable()).reason,'down');
    e.data=stale;
    await e.repeat();
    assert.deepEqual(e.moves(),['down']);
    e.data=screen(labels,n-3);
    const result=await e.repeat();
    assert.deepEqual([result.state,result.row],['found',3]);
    assert.deepEqual(e.moves(),['down']);
    assert.doesNotMatch(JSON.stringify(result),/青松|白鹭|纸伞|目标|11区/);
  }
});

test('劫掠查找 · 翻页后重叠行发生变化或单行旧名被复用时不刷新',async()=>{
  for(const [n,at] of [[4,0],[6,2]]) {
    const labels=samples.slice(0,n);
    const e=fixture(labels);
    assert.equal((await e.stable()).reason,'down');
    e.data=screen(labels,n-3);
    e.data.tags.filter(t=>t.kind==='role')[at].value=n===4?'11区-变更':'11区-'+labels[2];
    const end=await e.untilStop();
    assert.deepEqual([end.state,end.reason],['stopped','noProgress']);
    assert.deepEqual(e.moves(),['down']);
  }
});

test('劫掠查找 · 翻页进行中切换角色、替换批次或按停止均不再滚动刷新',async()=>{
  for (const cancel of ['role','refresh','stop']) {
    const e=fixture(samples);
    assert.equal((await e.stable()).reason,'down');
    e.data=screen(samples,3);
    if(cancel==='role') e.binding={key:'fixture:72'};
    if(cancel==='refresh')e.batch++;
    if(cancel==='stop')await e.run('stop');
    assert.equal((await e.step()).state,'stopped');
    assert.deepEqual(e.moves(),['down']);
    assert.equal(e.host.jobs.has(e.controller),false);
  }
});

test('劫掠查找 · 等旧列表、滚动停滞、翻越未读区域和延迟回执都不重复操作',async()=>{
  for (const [labels,move] of [[first,'refresh'],[samples,'down']]) {
    const e=fixture(labels);
    await e.start();
    assert.equal((await e.untilStop()).reason,'noProgress');
    assert.deepEqual(e.moves(),[move]);
  }
  const gap=fixture(samples);
  await gap.stable();
  gap.data=screen(samples,5);
  assert.equal((await gap.repeat()).reason,'gap');
  assert.deepEqual(gap.moves(),['down']);
  const rejected=fixture(samples);
  rejected.output='';
  assert.equal((await rejected.stable()).reason,'unconfirmed');
  assert.equal((await rejected.step()).state,'stopped');
  assert.deepEqual(rejected.moves(),['down']);
});

test('劫掠查找 · 滚轮和刷新必须可用，不能把未知总数当成只有三人',async()=>{
  const cooldown=fixture();
  cooldown.controls.refresh='disabled';
  await cooldown.stable();await cooldown.step();assert.equal((await cooldown.step()).reason,'cooldown');
  assert.equal((await cooldown.step(5200)).reason,'cooldown');
  assert.deepEqual(cooldown.moves(),[]);
  cooldown.controls.refresh='ready';
  assert.equal((await cooldown.repeat(400)).reason,'refresh');
  await cooldown.run('stop');
  for(const [items,change,reason] of [
    [samples,e=>{e.controls.scroll=false;},'scroll'],
    [first,e=>{delete e.data.paging.total;},'scroll'],
    [first,e=>{e.data.paging.scroll='top';},'scroll'],
    [first,e=>{e.data.paging.scroll='multiple';},'scroll'],
    [first,e=>{e.data.paging.scroll='multiple';delete e.data.paging.total;},'scroll'],
    [samples,e=>{for(const t of e.data.tags)delete t.slot;},'scroll'],
    [first,e=>{e.data.paging.refresh='text';},'refresh'],
    [first,e=>{e.controls.refresh='missing';},'refresh'],
    [first,e=>{e.controls.refresh='disabled';},'noProgress']
  ]) {
    const e=fixture(items);
    change(e);
    await e.start();
    assert.equal((await e.untilStop()).reason,reason);
    assert.deepEqual(e.moves(),[]);
  }
});

test('劫掠查找 · 页面、角色、标签、适配版本或上下文变化立即丢弃已读内容',async()=>{
  for (const change of [
    e=>e.here=false, e=>e.view++, e=>e.batch++, e=>e.controller.readyContexts.add(32),
    e=>e.controller.officialGameContexts.clear(), e=>e.controller.readyContexts.clear(),
    e=>browseBridge(e.controller.contents), e=>e.host.cancel(e.controller),
    e=>e.url='https://invalid.example/main.html?sServerID=42',
    e=>e.url='https://game.huoying.qq.com/main.html?sServerID=3',
    e=>e.movies.push(e.movies[0]), e=>e.movies.length=0
  ]) {
    const e=fixture(samples);
    await e.start();
    change(e);
    const r=await e.step();
    assert.equal(r.state,'stopped');
    assert.deepEqual(e.moves(),[]);
    assert.equal(e.host.jobs.has(e.controller),false);
  }
  const e=fixture(samples);
  await e.start();
  e.binding={key:'fixture:42'};
  assert.equal((await e.step()).state,'stopped');
  assert.equal(e.host.jobs.has(e.controller),false);
  assert.deepEqual(e.moves(),[]);
});

test('劫掠查找 · 不能通过 IPC 指定翻页或按钮，重复请求和读到一半按停止均不再发动作',async()=>{
  for(const action of ['down','up','refresh','attack','paidOnce1','transfer0','startNow','step','manual']) {
    const e=fixture();
    assert.equal((await e.run(action)).state,'stopped');
    assert.equal(e.calls.length,0);
  }
  for(const interrupt of ['stop','duplicate','lost','newMovie']){
    const e=fixture(samples);
    await e.start();
    let release;
    e.intercept=()=>new Promise(resolve=>{release=resolve;});
    const pending=e.step();
    if(interrupt==='stop') {
      await e.run('stop');
      assert.equal((await e.run('start',options,2)).reason,'pending');
    }
    if(interrupt==='duplicate') assert.equal((await e.step()).reason,'pending');
    if(interrupt==='lost') e.here=false;
    if(interrupt==='newMovie') browseBridge(e.controller.contents);
    release();
    assert.equal((await pending).state,'stopped');
    assert.equal((await e.step()).state,'stopped');
    assert.deepEqual(e.moves(),[]);
  }
  const e=fixture(['目标']);
  await e.start();
  assert.equal((await e.run('start',options,2)).reason,'busy');
  await e.run('stop',null,2);
  assert.equal((await e.step()).row,1);
});

test('劫掠查找 · 主进程验证窗口、可见角色、面板焦点和日常活动，迟到的结果不能翻页', async () => {
  const app = fs.readFileSync(require.resolve('../app/src/main/application'),'utf8');
  const js = app.slice(app.indexOf('    function escortPanel('),app.indexOf("    handle('escort-watch'"));
  function open() {
    const e=fixture(samples);
    const webContents={}, guest={id:81,isDestroyed:()=>false};
    const win={webContents, isFocused:()=>true, isVisible:()=>true,isMinimized:()=>false,isDestroyed:()=>false};
    const priority = e.binding.priority={pending:new Map(), live:()=>true, foreground:()=>true};
    const queue=e.controller.dailyQueue={priority,services:{escort:{active:false}}};
    e.controller.meowQuiz={state:()=>({starting:e.quizStarting})};
    const slots={
      BrowserWindow:{fromWebContents:()=>win}, games:new Set([win]), guests:new Map([[win,new Set([guest])]]),
      visibilityControllers:new Map([[guest,e.controller]]), activities:{bindings:new Map([[e.controller,e.binding]]),
        busy:require('../app/src/main/timed-activities').Activities.prototype.busy},
      selectedGuests:new Map([[win,guest.id]]),visibleGuests:new Map([[win,guest.id]]),escortWatchFocus:new WeakSet(),
      escortSearch:e.host,handle(name,fn){assert.equal(name,'escort-search');e.runPanel=fn;},
      on(name,fn){assert.equal(name,'escort-watch-focus');e.focus=held=>fn({sender:webContents},held);}
    };
    vm.runInNewContext(js,slots);
    e.panel=(action,sender=webContents,id=guest.id)=>e.runPanel({sender},id,{action,id:1,options});
    e.focus(true);
    return Object.assign(e,{slots,win,priority,guest,queue});
  }
  const ok=open();
  assert.equal((await ok.panel('start',ok.guest)).state,'stopped');
  assert.equal((await ok.panel('start',undefined,82)).state,'stopped');
  assert.equal(ok.calls.length,0);
  assert.equal((await ok.panel('start')).state,'waiting');
  ok.now+=200;
  assert.equal((await ok.panel('step')).reason,'down');
  ok.focus(false);
  assert.equal(ok.host.jobs.has(ok.controller),false);
  for (const change of [
    e=>e.win.isFocused=()=>false, e=>e.win.isMinimized=()=>true, e=>e.win.isVisible=()=>false,
    e=>e.win.isDestroyed=()=>true, e=>e.slots.selectedGuests.set(e.win,99),
    e=>e.slots.visibleGuests.delete(e.win), e=>e.slots.activities.bindings.delete(e.controller),
    e=>e.priority.foreground=()=>false, e=>e.priority.live=()=>false,
    e=>e.priority.owner={}, e=>e.priority.pending.set('war',{}), e=>e.priority.pass={},
    e=>e.priority.closed=true, e=>e.queue.active=true, e=>e.queue.stopping=true,
    e=>e.queue.services.escort.active=true, e=>e.queue.services.escort.stopCount=1, e=>e.quizStarting=true,
    e=>{e.focus(false);e.focus(true);}
  ]) {
    const e=open();
    await e.panel('start');
    e.now+=200;
    e.intercept=()=>change(e);
    assert.equal((await e.panel('step')).state,'stopped');
    assert.equal(e.host.jobs.has(e.controller),false);
    assert.deepEqual(e.moves(),[]);
  }
});

test('劫掠查找 · 异常响应、重放、时钟回拨均停止，不回传原始错误', async () => {
  for (const bad of ['','not json','{}','x'.repeat(32769),JSON.stringify({view:1,batch:1,refresh:'ready',scroll:1,raw:screen(first)})]) {
    const e=fixture();
    e.bad=bad;
    assert.deepEqual(await e.start(),{state:'stopped',reason:'unavailable'});
  }
  const fail=fixture();
  fail.fail=true;
  assert.deepEqual(await fail.start(),{state:'stopped',reason:'unavailable'});
  const replay=fixture(samples);
  await replay.start();
  replay.revision=0;
  assert.equal((await replay.step()).reason,'unavailable');
  assert.deepEqual(replay.moves(),[]);
  for (const elapsed of [-2000,10000]) {
    const e=fixture(samples);
    await e.start();
    assert.equal((await e.step(elapsed)).reason,'clock');
    assert.equal(e.calls.length,1);
    assert.equal(e.host.jobs.has(e.controller),false);
  }
  for (const elapsed of [-20,1900]) {
    const e=fixture(samples);
    await e.start();
    e.intercept=()=>{e.now+=elapsed;};
    assert.equal((await e.step()).reason,'clock');
    assert.deepEqual(e.moves(),[]);
  }
  const plan=searchPlan();
  const base={at:100,controls:{view:1,batch:1},result:{state:'list',paging:{},remaining:2}};
  assert.equal(plan(base).state,'waiting');
  assert.equal(plan({...base,at:1}).reason,'clock');
  assert.equal(plan(base).state,'ended');
});

test('劫掠查找 · 列表控件缺失时仍能稳定匹配本屏，不以不可信的导航字段翻页', async () => {
  for (const blocked of ['provider','unbound','layout','owner','entries','controls','inactive']) {
    const e=fixture(['【风】甲',...first]);
    const lines=[];
    e.controller.log=s=>lines.push(s);
    e.bad=JSON.stringify({blocked, raw:e.data, view:2, batch:1, revision:9, scroll:true, refresh:'ready'});
    const found=await e.stable({...options,list:'风、雨',prefix:true,ignoreDecorations:true});
    assert.equal(found.state,'found');
    assert.equal(found.row,1);
    assert.equal(lines.length,1);
    assert.doesNotMatch(lines[0],/风|甲|雨|命中|3\/3/);
    assert.deepEqual(e.moves(),[]);
    const miss=fixture(samples);
    delete miss.data.paging.total;
    miss.data.paging.scroll='seen';
    miss.bad=JSON.stringify({blocked,raw:miss.data});
    const result=await miss.stable();
    assert.equal(result.state,'stopped');
    assert.equal(result.reason,blocked);
    assert.equal(result.result.rows.length,3);
    assert.deepEqual(miss.moves(),[]);
    assert.equal(miss.host.jobs.has(miss.controller),false);
  }
});

test('劫掠查找 · 只读结果不确认翻页，不接管旧操作，也不能误报点券行', async () => {
  const unknown=fixture([{role:'目标',reward:''}]);
  unknown.bad=JSON.stringify({blocked:'provider',raw:unknown.data});
  assert.equal((await unknown.stable({...options,couponsOnly:true})).reason,'reward');
  assert.deepEqual(unknown.moves(),[]);
  const stale=fixture(samples);
  assert.equal((await stale.stable()).reason,'down');
  stale.bad=JSON.stringify({blocked:'layout',raw:screen(['目标'])});
  assert.equal((await stale.step()).reason,'changed');
  assert.deepEqual(stale.moves(),['down']);
  const mixed=fixture(samples);
  mixed.bad=JSON.stringify({blocked:'entries',raw:mixed.data});
  assert.equal((await mixed.start()).state,'waiting');
  mixed.bad=null;
  assert.equal((await mixed.step()).reason,'changed');
  assert.deepEqual(mixed.moves(),[]);
  const spoof=fixture(samples);
  const lines=[];
  spoof.controller.log=s=>lines.push(s);
  spoof.bad=JSON.stringify({blocked:'任意文字',raw:spoof.data});
  assert.equal((await spoof.start()).reason,'unavailable');
  assert.doesNotMatch(lines.join(''),/任意文字/);
});

test('劫掠查找 · 诊断只接收固定的列表状态和数量，丢弃额外内容', async () => {
  const e=fixture(samples), records=[];
  e.controller.log=s=>records.push(s);
  e.data.evidence={layout:'bound',bound:3,renderers:3,features:7,extra:'不应输出'};
  const r=await e.start();
  assert.equal(records.length,1);
  assert.match(records[0],/布局=bound 数据行=3 已绑定=3 字段=7 总行=8/);
  assert.doesNotMatch(JSON.stringify([r,records]),/不应输出|青松|名单|目标/);
  await e.run('stop');
  for(const key of ['layout','renderers','features','bound']){
    e.data.evidence[key]='不应输出';
    const result=await e.start();
    assert.equal(result.result.evidence,undefined);
    assert.doesNotMatch(records.at(-1),/不应输出|布局=/);
    await e.run('stop');
    e.data.evidence[key]=key==='layout'?'bound':3;
  }
});

test('劫掠查找 · 初次遮挡只重读，原屏恢复后重新稳定两次才翻页', async()=>{
 const e=fixture(samples);
 e.bad=JSON.stringify({blocked:'inactive',listState:'covered',buttonState:'covered',raw:e.data});
 assert.equal((await e.start()).reason,'covered');
 await e.step(400);
 assert.deepEqual(e.moves(),[]);
 e.bad=null;
 assert.equal((await e.step(400)).reason,'settling');
 assert.deepEqual(e.moves(),[]);
 assert.equal((await e.step()).reason,'down');
 assert.deepEqual(e.moves(),['down']);
 await e.run('stop');
});
test('劫掠查找 · 遮挡期间换名单、持续遮挡和翻页后遮挡均停止',async()=>{
 for(const phase of ['changed','persistent','after']){
  const e=fixture(samples);
  if(phase==='after')await e.stable();
  e.bad=JSON.stringify({blocked:'inactive',listState:'covered',buttonState:'covered',raw:e.data});
  if(phase!=='after')await e.start();
  if(phase==='changed'){e.bad=null;e.data=screen(['目标']);}
  const out=await e.untilStop();
  assert.equal(out.state,'stopped');
  assert.equal(out.reason,phase==='persistent'?'inactive':'changed');
  if(phase==='persistent'){
   assert.equal(out.round,1);
   assert.equal(out.result.rows.length,3);
  }
  assert.deepEqual(e.moves(),phase==='after'?['down']:[]);
 }
});

test('劫掠查找 · 六人刷新成四人，回顶后等原生滚动条同步，不误发滚轮',async()=>{
  for (const recover of [true,false]) {
    const six=samples.slice(0,6), four=[...first,'目标'];
    const e=fixture(six);
    Object.assign(e.controls,{mode:'percent',flags:191});
    assert.equal((await e.stable()).reason,'down');
    e.data=screen(six,3);
    assert.equal((await e.repeat()).reason,'refresh');
    e.batch++;
    e.data=screen(four,1);
    assert.equal((await e.repeat(1000)).reason,'up');
    e.controls.mode='wheel';
    e.data=screen(four);
    assert.equal((await e.repeat()).state,'waiting');
    assert.deepEqual(e.moves(),['down','refresh','up']);
    if (!recover) {
      assert.equal((await e.untilStop()).reason,'scroll');
      assert.deepEqual(e.moves(),['down','refresh','up']);
      continue;
    }
    e.controls.mode='percent';
    assert.equal((await e.step()).reason,'settling');
    assert.equal((await e.step()).reason,'down');
    e.data=screen(four,1);
    assert.equal((await e.repeat()).state,'found');
    assert.deepEqual(e.moves(),['down','refresh','up','down']);
  }
});

test('劫掠查找 · 翻页后连续出现第四个角色标签时，停止并提示未对应到行', async () => {
  const labels=[...first, '秋日', '小舟', '目标'];
  const e=fixture(labels);
  assert.equal((await e.stable(options)).reason,'down');
  e.data=screen(labels,3);
  e.data.tags.push({...e.data.tags.find(t=>t.kind==='role'),value:'11区-额外角色'});
  const r=await e.repeat();
  assert.equal(r.state,'stopped');
  assert.equal(r.reason,'incomplete');
  assert.deepEqual(e.moves(),['down']);
});

test('劫掠测试 · 仅本次完整区服名称、明确免费和奖励可读时发一次，未确认不重试', async () => {
  const prefs={...options,list:'11区-目标',exact:true,transferOnce:true};
  for (const [changes,fee,reward,output,want] of [
    [{},'free','coupon','sent','sent'],[{},'free','coupon','','uncertain'],
    [{},'free','coupon','manual','manual'],
    [{transferOnce:false},'free','coupon','sent',undefined],
    [{exact:false},'free','coupon','sent',undefined],
    [{list:'目标'},'free','coupon','sent','manual'],
    [{},'cost','coupon','sent',undefined],[{},'','coupon','sent',undefined],
    [{},'free','','sent','manual']
  ]) {
    const e=fixture(['甲',{role:'目标',fee,reward},'乙']);
    e.output=output;
    const r=await e.stable({...prefs,...changes});
    assert.equal(r.state,'found');
    assert.equal(r.transfer,want);
    await e.step();
    const requested=['sent','uncertain'].includes(want) || output === 'manual';
    assert.deepEqual(e.moves(),requested ? ['transfer1'] : []);
  }
  const changed=fixture([{role:'目标',fee:'free'},'甲','乙']);
  await changed.start(prefs);
  changed.data=screen(first);
  await changed.step();
  assert.deepEqual(changed.moves(),[]);
});

test('劫掠 · 收费或免费标记冲突时命中仅通知，即使请求夹带付费选项也不点击',async()=>{
  for(const conflict of [false,true]){
    const e=fixture(['甲',{role:'目标',fee:'cost'},'乙']);
    if(conflict)e.data.tags.push({...e.data.tags.find(t=>t.kind==='cost'),kind:'free'});
    const r=await e.stable({...options,list:'11区-目标',exact:true,transferOnce:true,allowCost:true});
    assert.equal(r.state,'found');
    assert.equal(r.row,2);
    assert.equal(r.transfer,undefined);
    assert.equal(r.result.rows[1].free,false);
    await e.step();
    assert.deepEqual(e.moves(),[]);
  }
});
