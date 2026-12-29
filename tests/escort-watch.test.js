'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const {read, preferences, summarize} = require('../app/src/main/escort-watch');

const options = (list = '', exact = false, couponsOnly = false) => ({list, exact, couponsOnly});
const tag = (kind, path, y, value = '') => ({kind, path, y, value});
const quota = tag('quota', '1/', 10, '2/3');
const page = (tags, state = 'list') => JSON.stringify({state, tags});
const snapshot = (tags, input = options()) => summarize(page(tags), preferences(input));
function row(i, label, reward) {
  const branch = '1/8/' + (10+i) + '/';
  const y = 110*i;
  const tags = [tag('route', branch + '22/', y), tag('attack', branch + '23/', y-6)];
  if (label) tags.push(tag('role',branch + '21/', y+28, label));
  if (reward) tags.push(tag(reward, branch + '24/', y));
  return tags;
}
const list = [quota, ...row(3,'35区-白鹭','coupon'), ...row(1,'12区-小白龙','copper'), ...row(2,'28区-青石')];

test('劫掠只读 · 委托页、关闭、冲突和未适配都不产生名单结果', () => {
  for (const state of ['offer','panel']) {
    assert.deepEqual(summarize(page(list,state),options()),{state,remaining:2});
  }
  for (const state of ['busy','closed','other','multiple','limit','unavailable'])
    assert.deepEqual(summarize(state,options()),{state});
  for (const raw of ['<script>', '{}', page(null), page([quota], 'unknown'), page([null]), 'x'.repeat(16385),
    page([tag('role','1/',0,'a\nb')]), page([tag('other','1/',20)]), page(Array(97).fill(quota)),
    page([tag('role','',80,'小白')]), page([tag('route','1/',null)]), page([tag('quota','1/',0,'5/3')])])
    assert.deepEqual(summarize(raw,options()),{state:'invalid'});
});

test('劫掠只读 · 空名单也能核对本屏字段，结果里不返回角色文字', () => {
  const s = snapshot(list);
  assert.deepEqual(s.signals,{routes:3,controls:3,names:3,rewards:2});
  assert.equal(s.remaining,2);
  assert.equal(s.preferred,null);
  assert.deepEqual(s.rows.map(r => [r.zone,r.reward,r.match]),[[true,'copper',null],[true,'unknown',null],[true,'coupon',null]]);
  assert.doesNotMatch(JSON.stringify(s),/小白|青石|白鹭|12区|35区/);
});

test('劫掠只读 · 先按名单再按本屏上下顺序，部分命中和区服完整匹配分开', () => {
  const s = snapshot(list,options('白鹭，白鹭, 小白\n青石'));
  assert.equal(s.preferred,2);
  assert.deepEqual(s.rows.map(r => r.match), [2,3,1]);
  assert.equal(s.rows[0].partial,true);
  assert.equal(snapshot(list,options('小白',true)).preferred,null);
  assert.equal(snapshot(list,options('白')).preferred,0);
  assert.equal(snapshot(list,options('35区-白鹭',true)).preferred,2);
  assert.equal(snapshot(list,options('9区-白鹭',true)).preferred,null);
  const items = [quota, ...row(1,'２区-雨-Ａ'), ...row(2,'6区-雨-Ａ')];
  const partial = snapshot(items,options('雨- A'));
  assert.ok(partial.rows.every(r => r.match === 1 && r.ambiguous));
  assert.equal(partial.preferred,null);
  assert.equal(snapshot(items,options('雨')).preferred,null);
  assert.equal(snapshot(items,options('6区-雨')).preferred,1);
  assert.equal(snapshot(items,options('雨-Ａ',true)).rows[1].ambiguous,true);
  assert.equal(snapshot(items,options('雨-Ａ',true)).preferred,null);
  assert.equal(snapshot(items,options('6区-雨-Ａ',true)).preferred,1);
});

test('劫掠只读 · 包含模式把区服和角色名分开，19 区不会命中 119 区', () => {
  const people = [quota,...row(1,'119区-样本甲'),...row(2,'19区-样本乙'),...row(3,'1区-样本19')];
  for (const word of ['19区-样本','１９区－样本','19区—样本'])
    assert.deepEqual(snapshot(people, options(word)).rows.map(r=>r.match),[null,1,null]);
  assert.deepEqual(snapshot(people, options('19')).rows.map(r=>r.match),[null,null,1]);
  assert.deepEqual(snapshot(people, options('样本')).rows.map(r=>r.match),[1,1,1]);
  assert.equal(snapshot(people, options('19区-样本',true)).preferred,null);
  assert.equal(snapshot(people, options('19区-样本乙',true)).preferred,1);
});

test('劫掠只读 · 前缀从角色名开头匹配，按名单顺序并可指定区服', () => {
  const match = (str, ignoreDecorations = false) => snapshot([quota, ...row(1,'12区-新木叶'), ...row(2,'9区-木叶甲'), ...row(3,'194区-木叶乙')],
    {...options(str),prefix:true,ignoreDecorations});
  assert.deepEqual(match('木叶').rows.map(r => r.match), [null,1,1]);
  assert.equal(match('木叶').preferred,1);
  assert.equal(match('１９４区－木叶,新').preferred,2);
  assert.equal(match('194区—木叶').preferred,2);
  assert.equal(match('12').preferred,null);
  assert.equal(match('3区-木叶').preferred,null);
  assert.equal(match('叶').preferred,null);
  assert.equal(match('194区-木叶乙').rows[2].partial,false);
  assert.equal(match('新').rows[0].partial,true);
  assert.equal(snapshot(list,options('叶')).preferred,null);
  assert.equal(snapshot(list,options('白')).preferred,0);
});

test('劫掠只读 · 特殊前缀按文字比较，保留汉字、内嵌符号及不同表情组合', () => {
  const labels = [quota,...row(1,'19区-★Ａ丶星'),...row(2,'13区-☆A丶星'),...row(3,'8区-👩‍💻木叶')];
  const parse = (str, ignoreDecorations = false) => snapshot(labels,{...options(str),prefix:true,ignoreDecorations});
  assert.equal(parse('★').preferred,0);
  assert.equal(parse('★\uFE0F A').preferred,0);
  assert.equal(parse('☆\u200BＡ').preferred,1);
  assert.equal(parse('星',true).preferred,null);
  assert.equal(parse('Ａ星',true).preferred,null);
  assert.equal(parse('☆A丶',true).preferred,null);
  assert.deepEqual(parse('☆A',true).rows.map(r => r.ambiguous),[true,true,false]);
  assert.equal(parse('１３区-★A',true).preferred,1);
  assert.equal(parse('★木',true).preferred,2);
  assert.equal(parse('👩‍💻木').preferred,2);
  assert.equal(parse('👩💻木').preferred,null);
  assert.doesNotMatch(JSON.stringify(parse('★A')), /★|☆|木叶|19区|👩/);
  const a = [quota,...row(1,'3区-乄星河'), ...row(2,'4区-灬星河'), ...row(3,'9区-\uE012星河')];
  assert.equal(snapshot(a,{...options('星'),prefix:true,ignoreDecorations:true}).preferred,2);
  assert.equal(snapshot(a,{...options('乄'),prefix:true,ignoreDecorations:true}).preferred,0);
});

test('劫掠只读 · 忽略前缀装饰时包围符不能让同名目标绕过重名核对', () => {
  const panel = [quota,...row(1,'8区-目标'),...row(2,'9区-【目标】'),...row(3,'10区-目标☆甲')];
  const find = (list, ignoreDecorations = true) => snapshot(panel,{ ...options(list),prefix:true,ignoreDecorations });
  assert.equal(find('目标').preferred,null);
  assert.deepEqual(find('目标').rows.map(r => r.ambiguous),[true,true,false]);
  assert.equal(find('9区-目标').preferred,1);
  assert.equal(find('目标',false).preferred,0);
  assert.equal(find('目标☆甲').preferred,2);
});

test('劫掠只读 · 三个名单前缀可以混用包围装饰和普通字，区服及姓名内部仍要对齐', () => {
  const panel = [quota,...row(1,'8区-【风】甲'),...row(2,'9区-☆火☆乙'),...row(3,'10区-雷丙')];
  const find = (str, ignoreDecorations = true) => snapshot(panel,{ ...options(str),prefix:true,ignoreDecorations });
  assert.deepEqual(find('风、火、雷').rows.map(r => r.match), [1,2,3]);
  assert.deepEqual(find('风、火、雷',false).rows.map(r => r.match), [null,null,3]);
  assert.equal(find('★火★,风').preferred,1);
  assert.equal(find('【雷】,9区-风').preferred,2);
  assert.equal(find('风】甲').preferred,0);
  assert.equal(find('风甲').preferred,null);
  assert.equal(find('雷-').preferred,null);
  assert.equal(find('8区-火').preferred,null);
  assert.equal(find('丙').preferred,null);
});

test('劫掠只读 · 不让空前缀匹配全屏，未知奖励和同名仍然停止优先排序', () => {
  const strict = { ...options('★'), prefix:true, ignoreDecorations:true };
  for (const word of ['★','19区-★','19区-','☆\u200D','\u200B','!!!!','\uE123','名字\n★'])
    assert.equal(preferences({...strict,list:word}),null);
  for (const partial of [{ignoreDecorations:1},{prefix:'1'},{prefix:false},{exact:true}])
    assert.equal(preferences({...strict,list:'名字',...partial}),null);
  for (const word of ['\u200B','12区-','\uFE0F','\u200D'])
    assert.equal(preferences({...options(word),prefix:true}),null);
  assert.equal(snapshot(list,{...options(),prefix:true}).preferred,null);
  const filtered = snapshot(list,{...options('小,白',false,true),prefix:true});
  assert.deepEqual(filtered.rows.map(r => r.match),[null,null,2]);
  assert.equal(filtered.preferred,2);
  const uncertain = snapshot(list,{...options('青,白',false,true),prefix:true});
  assert.equal(uncertain.preferred,null);
  const dup = [quota,...row(1,'3区-★星河'),...row(2,'8区-★星河')];
  assert.equal(snapshot(dup,{...options('★'),prefix:true}).preferred,null);
  assert.equal(snapshot(dup,{...options('8区-★'),prefix:true}).preferred,1);
});

test('劫掠只读 · 角色缺失或范围不明确时，不用相邻镖车、面板标题或相近位置补行', () => {
  const tags = [quota, ...row(1, '12区-白鹭'), ...row(2), ...row(3,'11区-青石'),tag('role','1/33/',220,'3区-小白')];
  const s = snapshot(tags,options('小白,白鹭'));
  assert.equal(s.rows[1].name,false);
  assert.equal(s.rows[0].match,2);
  assert.equal(s.preferred,null);
  const duplicate = snapshot([...list,tag('role','1/8/12/',211,'9区-白鹭')],options('白鹭'));
  assert.equal(duplicate.rows[1].name,false);
  assert.equal(duplicate.preferred,null);
  for (const confusing of [[...list,...row(4,'11区-青石')],[quota],[...list,tag('target','1/21/',200),tag('route','1/21/',110)]])
    assert.equal(snapshot(confusing).state,'uncertain');
  assert.equal(snapshot([quota,tag('route','1/',5),tag('role','1/',6,'12区-青石')]).rows[0].name,false);
});

test('劫掠只读 · 次数、点券和消耗分别判断，未知奖励绝不当作点券', () => {
  assert.equal(snapshot(list,options('白鹭',true,true)).preferred,2);
  const opts = options('青石,白鹭',false,true);
  const result = snapshot(list,opts);
  assert.deepEqual(result.rows.map(r => r.match), [null,null,2]);
  assert.equal(result.preferred,null);
  const known = [...list,tag('coupon','1/8/12/24/',220),tag('cost','1/8/12/24/',220)];
  assert.equal(snapshot(known,opts).preferred,1);
  assert.equal(snapshot(known,opts).rows[1].cost,true);
  assert.equal(snapshot([...known,tag('copper','1/8/12/24/',200)],opts).rows[1].reward,'unknown');
  assert.equal(snapshot([...list,quota],opts).remaining,null);
  for (const q of [[],[tag('quota','1/',20,'0/3')]]) {
    const s = snapshot([...q,...row(1,'7区-白鹭')],options('白鹭'));
    assert.equal(s.preferred,null);
    assert.equal(s.remaining,q.length ? 0 : null);
  }
});

test('劫掠只读 · 限制名单输入，不将名单、页面输入或错误文本发回页面或界面', async () => {
  let calls = 0, fixed;
  const controller = {readyContexts:new Set([7]),api:{sendCommand:async (command,args) => {
    calls++;
    assert.equal(command,'Runtime.evaluate');
    assert.equal(args.contextId,7);
    assert.equal(args.returnByValue,true);
    assert.doesNotMatch(args.expression,/白鹭|小白|document\.body/);
    if (!fixed) fixed = args.expression;
    assert.equal(args.expression, fixed);
    const movie = new Proxy({}, {get:(_,key) => {
      assert.equal(key,'easyEscortWatch');
      return (...args) => {assert.equal(args.length,0); return page(list);};
    }});
    const document = Object.freeze({querySelectorAll:() => Object.freeze([movie])});
    const context = {document};
    const result = vm.runInNewContext(args.expression,context);
    assert.deepEqual(Object.keys(context),['document']);
    assert.equal(context.document,document);
    assert.deepEqual(Object.keys(movie),[]);
    return {result:{value:result}};
  }}};
  for (const input of [null, {},options('a'.repeat(49)),options('x'.repeat(1025)),
    options(Array.from({length:31},(_,i) => i).join(',')),options('x',1)])
    assert.equal((await read(controller,() => true,input)).state,'options');
  assert.equal((await read(controller,() => false,options())).state,'changed');
  assert.equal(calls,0);
  assert.equal((await read(controller,() => true,options())).state,'list');
  assert.equal((await read(controller,() => true,options('相似名称 1,山谷',true,true))).state,'list');
  const result = await read(controller,() => true,options('白鹭'));
  assert.equal(result.preferred,2);
  assert.equal(calls,3);
  assert.doesNotMatch(JSON.stringify(result),/白鹭|青石|小白/);
  controller.api.sendCommand = async () => { throw Error('私有错误'); };
  assert.deepEqual(await read(controller,() => true,options()),{state:'unavailable'});
});

test('劫掠只读 · 同时只查一次，切角色、导航、多个 Flash 上下文和迟到的结果一律不显示', async () => {
  let finish;
  const c = {readyContexts:new Set([1]),api:{sendCommand:() => new Promise(resolve => {finish=resolve;})}};
  let live = true;
  const call = () => read(c,() => live,options('青石'));
  const result = await Promise.all([0,1].map(async i => {
    if (!i) return call();
    const d = await call();
    live = false;
    finish({result:{value:page(list)}});
    return d;
  }));
  assert.deepEqual(result,[{state:'changed'},{state:'pending'}]);
  live = true;
  const stale = call();
  c.readyContexts = new Set([2]);
  finish({result:{value:page(list)}});
  assert.deepEqual(await stale,{state:'changed'});
  c.readyContexts.add(3);
  assert.equal((await call()).state,'unavailable');
});

test('劫掠只读 · 编译产物对应源文件，无点击、截图、定时器或游戏指令', () => {
  const source = fs.readFileSync(path.join(__dirname,'../scripts/activity/EasyEscortWatch.hx'));
  const adapter = require('../app/src/main/escortwatch-adapter.json');
  assert.equal(createHash('sha256').update(source).digest('hex'),adapter.source);
  const abc = Buffer.from(adapter.abc,'base64').toString('utf8');
  assert.match(abc,/easyEscortWatch/);
  assert.match(abc,/showingList/);
  assert.doesNotMatch(abc,/MouseEvent|dispatchEvent|addEventListener|sendRequest|sendCommand|setTimeout|setInterval|Timer|BitmapData/);
  for (const file of ['main/escort-watch.js','renderer/escort-watch-panel.js']) {
    const code = fs.readFileSync(path.join(__dirname,'../app/src/',file),'utf8');
    assert.doesNotMatch(code,/sendInputEvent|\.click\(|dispatchEvent|capturePage|setInterval|localStorage|console\./);
  }
});

test('劫掠只读 · 组件回调抛错与未注册分开提示，日志只接受固定来源和读取阶段', async () => {
  const c={readyContexts:new Set([7]),api:{sendCommand:async (_cmd,{expression}) => {
    const movie={easyEscortWatch(){throw Error('fixture-private-value');}};
    return {result:{value:vm.runInNewContext(expression,{document:{querySelectorAll:()=>[movie]}})}};
  }}};
  assert.deepEqual(await read(c,()=>true,options()),{state:'bridgeError'});
  for(const s of ['panelError','sceneError']) assert.deepEqual(summarize(s,preferences(options())),{state:s});
  const data={state:'list',tags:list,paging:{scroll:'unseen',refresh:'unseen'},
    evidence:{layout:'fallback',features:0,bound:0,renderers:0,origin:'fixture-private-value',fault:'fixture-private-value'}};
  const {diagnostic}=require('../app/src/main/escort-watch');
  const sanitized=summarize(JSON.stringify(data),preferences(options()));
  assert.doesNotMatch(JSON.stringify(sanitized)+diagnostic(sanitized),/fixture-private-value/);
  for (const input of ['fixture-private-value',true,-1,0,3.5,64,1000]) {
    const result=summarize(JSON.stringify({...data,evidence:{...data.evidence,issues:input,icons:input}}),preferences(options()));
    assert.doesNotMatch(diagnostic(result),/图标=|解析异常=|fixture-private-value/);
  }
  for (const skin of [null,'private-sentinel',true,0,-1,1.5,256]) {
    const result=summarize(JSON.stringify({...data,evidence:{...data.evidence,skin}}),preferences(options()));
    assert.doesNotMatch(diagnostic(result),/样式=|private-sentinel/);
  }
  data.evidence.fault='provider';
  assert.match(diagnostic(summarize(JSON.stringify(data),preferences(options()))),/降级阶段=provider/);
});

test('劫掠只读 · 单行时同级其他容器的奖励和消耗不属于这一行', () => {
  for (const slot of [0,undefined]) {
    const item=row(1,'12区-目标').map(t=>({...t,slot}));
    const others=[tag('coupon','1/8/12/14/',111),tag('free','1/8/12/15/',111)];
    const r=snapshot([quota,...item,...others],options('目标',true,true));
    assert.equal(r.preferred,null);
    assert.deepEqual(r.rows.map(x=>[x.name,x.reward,x.free,x.attack]),[[true,'unknown',false,'marker']]);
    const correct=snapshot([quota,...item,{...tag('coupon','1/8/11/15/',110),slot}],options('目标',true,true));
    assert.equal(correct.preferred,0);
  }
});

test('劫掠只读 · 已绑定的行不借用同一区域内缺少数据索引的图标', () => {
  const item=row(1,'12区-目标').map(t=>({...t,slot:0}));
  const r=snapshot([quota,...item,tag('coupon','1/8/11/14/',111)],options('目标',true,true));
  assert.equal(r.rows[0].reward,'unknown');
  assert.equal(r.preferred,null);
});

test('劫掠只读 · 脱敏日志不含原名、关键词、次数值和命中位置', () => {
  const {diagnostic} = require('../app/src/main/escort-watch');
  const one = snapshot(list,options('模拟,青石,白鹭'));
  const two = snapshot(list,options('小白龙'));
  assert.equal(diagnostic(one),diagnostic(two));
  assert.equal(diagnostic(one),'劫掠只读 list 次数字段=可读 路线=3 名称=3 奖励=2 攻击标记=3 已关联=3 含区服=3');
  assert.equal(diagnostic({state:'invalid'}),'劫掠只读 invalid 次数字段=未知');
  const partial = snapshot([quota,tag('role','1/6/',25,'1区-青石')],options('青石'));
  assert.equal(partial.state,'uncertain');
  assert.equal(partial.signals.names,1);
  assert.doesNotMatch(diagnostic(partial),/青石|2\/3/);
});

test('劫掠只读 · 按行区分文字、按钮和停用状态，拒绝任意控件值', () => {
  const {diagnostic} = require('../app/src/main/escort-watch');
  const data = list.map(t => t.kind === 'attack' ?
    {...t,value:t.y < 110 ? 'button' : t.y < 220 ? 'text' : 'disabled'} : t);
  const s = snapshot(data,options('青石'));
  assert.deepEqual(s.rows.map(r => r.attack),['button','text','disabled']);
  assert.match(diagnostic(s), /按钮=2 监听=0 停用=1 仅文字=1 重复=0$/);
  for (const value of ['未知内容','ready','click',null,7])
    assert.equal(snapshot([...data,tag('attack','1/8/11/',6,value)]).state,'invalid');
  const double = snapshot([...data.filter(t => t.kind !== 'attack' || t.y > 110),
    tag('attack','1/8/12/14/',185,'listener')]);
  assert.deepEqual(double.rows.map(r => r.attack),['unseen','multiple','disabled']);
  assert.doesNotMatch(diagnostic(double),/青石|白鹭/);
});

test('劫掠只读 · 只保留滚动位置和刷新标记，不回传控件名称或任意字段', () => {
  const {diagnostic} = require('../app/src/main/escort-watch');
  const parse = paging => summarize(JSON.stringify({state:'list',tags:list,paging}),preferences(options()));
  for (const paging of [null, {}, {scroll:'top',refresh:'模拟'}, {scroll:'__proto__',refresh:'text'},
    {scroll:2,refresh:'unseen'}, {scroll:'unseen',refresh:['text']}]) {
    assert.deepEqual(parse(paging), {state:'invalid'});
  }
  for (const scroll of ['top','middle','bottom','multiple','fixed','unseen','seen']) {
    for (const refresh of ['unseen','control','text']) {
      const result = parse({scroll,refresh,private:'模拟'});
      assert.deepEqual(result.paging,{scroll,refresh});
      assert.ok(diagnostic(result).endsWith('滚动条=' + scroll + ' 刷新=' + refresh));
      assert.doesNotMatch(JSON.stringify(result),/模拟|小白龙/);
    }
  }
  const sparse = summarize(JSON.stringify({state:'list', tags:[quota],paging:{scroll:'top',refresh:'text'}}),preferences(options()));
  assert.equal(sparse.state,'uncertain');
  assert.equal(sparse.paging.scroll,'top');
  assert.doesNotMatch(diagnostic({...sparse,paging:{scroll:'模拟',refresh:'text'}}),/模拟/);
});

test('劫掠只读 · 原始入口和已有其他适配的入口只增加一次只读回调', () => {
  const {tag:swfTag,injectBridge} = require('../app/src/main/visibility-swf');
  const marker = Buffer.from('EasyLauncher.escortWatch\0');
  const make = labels => {
    const body = Buffer.concat([Buffer.alloc(5), swfTag(69,Buffer.from([8,0,0,0])),
      ...labels.map(label => swfTag(82,Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.'+label+'\0')]))),Buffer.alloc(2)]);
    const header = Buffer.from('FWS\x0b\0\0\0\0','binary');
    header.writeUInt32LE(body.length+8,4);
    return Buffer.concat([header,body]);
  };
  for (const labels of [['original'], ['visibility','priority','chatCollapse','combatPower','awaken','breakAttrs','treasure','sealedResult']]) {
    const swf = injectBridge(make(labels),Buffer.from('test'));
    assert.ok(swf.indexOf(marker)>0);
    assert.equal(swf.lastIndexOf(marker),swf.indexOf(marker));
    assert.deepEqual(injectBridge(swf,Buffer.from('test')),swf);
  }
});

test('劫掠只读 · 异常帧和多个可调用实例不读取游戏对象', async () => {
  for (const count of [0,2]) {
    let calls=0;
    const c = {readyContexts:new Set([7]),api:{sendCommand:async (_cmd,{expression}) => {
      const movies=Array.from({length:count},()=>({easyEscortWatch(){calls++;return page(list);}}));
      return { result:{ value:vm.runInNewContext(expression,{document:{querySelectorAll:()=>movies}}) } };
    }}};
    assert.deepEqual(await read(c,()=>true,options()),{state:'unavailable'});
    assert.equal(calls,0);
  }
});

test('劫掠只读 · 总人数与本屏分开，四人列表首尾可重叠，矛盾位置不推断', () => {
  function readRows(total, slots, scroll = 'seen', extra = []) {
    const tags = [quota,...slots.flatMap((slot,i)=>row(i+1, '12区-样本' + i).map(t=>({...t,slot}))), ...extra];
    return summarize(JSON.stringify({state:'list',tags,paging:{total,scroll,refresh:'control'}}),preferences(options()));
  }
  assert.deepEqual(readRows(4,[0,1,2]).paging,{total:4,scroll:'top',refresh:'control',first:1});
  assert.deepEqual(readRows(4,[1,2,3]).paging,{total:4,scroll:'bottom',refresh:'control',first:2});
  assert.deepEqual(readRows(9,[3,4,5]).paging,{total:9,scroll:'middle',refresh:'control',first:4});
  for (const n of [1,2,3]) {
    const r=readRows(n,Array(n).fill(undefined));
    assert.deepEqual(r.paging,{total:n,scroll:'fixed',refresh:'control'});
    assert.equal(r.rows.length,n);
  }
  for(const slots of [[2,0,1],[1,1,2],[0,2,3],[2,3,4],[undefined,1,2]]) {
    assert.equal(readRows(4,slots).paging.total, undefined);
  }
  assert.equal(readRows(2,[0,1,2]).paging.total, undefined);
  assert.deepEqual(readRows(4,[0,1,2],'bottom').paging,{total:4,scroll:'seen',refresh:'control'});
  assert.equal(readRows(99,[undefined,undefined,undefined]).paging.total,99);
  const mismatch=readRows(4,[1,2,3],'seen',[{...tag('coupon','1/8/11/24/',110),slot:3}]);
  assert.equal(mismatch.rows[0].name,false);
  assert.equal(mismatch.rows[0].reward,'unknown');
  assert.equal(mismatch.paging.total,undefined);
  for (const n of [0,null,'4',1.25,1001,-1]) assert.equal(readRows(n,[0,1,2]).state,'invalid');
  for (const n of ['2',null,-1,1.25,1000]) assert.equal(readRows(3,[0,1,n]).state,'invalid');
});

test('劫掠只读 · 收费、明确免费和消耗未知都独立于点券，匹配后才标注过滤原因', () => {
  const reward = [...list,tag('free','1/8/13/30/',333),tag('cost','1/8/11/28/',111)];
  const all= snapshot(reward,options('青石、白鹭、小白龙',true,true));
  assert.deepEqual(all.rows.map(r=>[r.cost,r.free,r.reward,r.filtered,r.match]),[
    [true,false,'copper',true,null],[false,false,'unknown',true,null],[false,true,'coupon',false,2]
  ]);
  assert.equal(all.preferred,null);
  assert.equal(snapshot(reward,options('小白龙',true,true)).rows[1].filtered,false);
  const conflict=snapshot([...reward,tag('cost','1/8/13/30/',333)],options('白鹭',true,true)).rows[2];
  assert.deepEqual([conflict.cost,conflict.free,conflict.reward,conflict.match],[false,false,'coupon',1]);
  assert.equal(snapshot(reward,options('青石、白鹭')).rows[2].match,2);
});

test('劫掠只读 · 含外框和文字的攻击按钮只算一次，直接同级名称能关联', t => {
  const {spawnSync,execFileSync} = require('node:child_process');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  if ([python,'haxe'].some(tool => spawnSync(tool,['--version']).error?.code === 'ENOENT')) {
    t.skip('Requires Haxe and Python to exercise Flash controls');
    return;
  }
  const lines = execFileSync(python,[require.resolve('./escort-watch-controls.py')],{encoding:'utf8'}).trim().split(/\r?\n/);
  const {diagnostic} = require('../app/src/main/escort-watch');
  assert.equal(lines.length,64);
  assert.equal(lines.pop(),'limit');
  const variant=summarize(lines.pop(),preferences(options()));
  assert.equal(variant.evidence.nameRows,10);
  assert.equal(variant.evidence.zoneRows,10);
  assert.equal(variant.rows[1].reward,'copper');
  assert.equal(variant.evidence.skin&17,17);
  const extra=lines.splice(-7);
  assert.doesNotMatch(extra.join(' '),/private-sample|错位/);
  const expanded=extra.map(raw=>summarize(raw,preferences(options())));
  assert.deepEqual(expanded.slice(0,5).map(s=>[s.paging.first,s.evidence.nameRows,s.evidence.zoneRows]),
    [[1,10,10],[1,0,0],[8,10,10],[8,10,0],[8,9,9]]);
  assert.deepEqual(expanded[5].rows.slice(0,2).map(row=>row.reward),['coupon','unknown']);
  assert.deepEqual(expanded[6].rows.slice(0,2).map(row=>row.reward),['copper','unknown']);
  assert.match(diagnostic(expanded[0]),/全表名称=10 全表区服=10/);
  assert.doesNotMatch(diagnostic(expanded[0]),/样本|private-sample/);
  const currencies=lines.splice(-3).map(raw=>summarize(raw,preferences(options())));
  assert.deepEqual(currencies.map(r=>r.rows[2].reward),['unknown','copper','unknown']);
  const faults=lines.splice(-4).map(raw=>summarize(raw,preferences(options())));
  assert.deepEqual(faults.map(r=>r.evidence.issues),[1,2,4,7]);
  for (const result of faults) {
    assert.equal(result.paging.first,2);
    assert.equal(result.paging.total,4);
    assert.equal(result.paging.refresh,'control');
    assert.equal(result.rows.length,3);
    assert.equal(result.rows[2].attack,'disabled');
    assert.equal(result.rows[0].reward,'coupon');
    assert.equal(result.rows[1].reward,'copper');
    assert.equal(result.rows[2].free,!(result.evidence.issues&4));
    assert.equal(result.rows[2].reward,result.evidence.issues===7?'unknown':'coupon');
    assert.match(diagnostic(result),new RegExp('解析异常='+result.evidence.issues+'\\b'));
    assert.doesNotMatch(diagnostic(result),/private-sentinel/);
  }
  assert.equal(lines.pop(),'panelError');
  const normalOrFallback=lines.splice(-2).map(raw=>summarize(raw,preferences(options())));
  assert.equal(normalOrFallback[0].paging.total,4);
  const fallback=normalOrFallback[1];
  assert.equal(fallback.evidence.layout,'fallback');
  assert.equal(fallback.evidence.fault,'layout');
  assert.equal(fallback.rows.filter(r=>r.name).length,3);
  assert.deepEqual(fallback.paging,{scroll:'unseen',refresh:'unseen'});
  const bound = lines.splice(16).map(raw => summarize(raw,preferences(options('样本0',true,true))));
  assert.deepEqual(bound[0].paging, {scroll:'top',refresh:'control',total:4,first:1});
  assert.deepEqual(bound[0].rows.map(r=>[r.reward,r.cost,r.free]), [
    ['coupon',false,true], ['copper',true,false], ['unknown',false,false]
  ]);
  assert.equal(bound[1].rows[0].reward,'unknown');
  assert.equal(bound[1].paging.first, undefined);
  assert.deepEqual(bound[2].paging, {scroll:'bottom',refresh:'control',total:4,first:2});
  assert.equal(bound[3].rows[2].reward,'coupon');
  assert.equal(bound[4].paging.total,undefined);
  assert.equal(bound[4].rows[0].reward,'unknown');
  assert.equal(bound[4].evidence.layout,'absent');
  assert.deepEqual(bound[20].rows.map(r=>[r.reward,r.cost,r.free]), [
    ['coupon',false,true], ['copper',true,false], ['unknown',false,false]
  ]);
  assert.deepEqual(bound.slice(24).map(s=>[s.evidence.origin,s.paging.total,s.rows[2].reward]),[
    ['task',4,'copper'], ['task',undefined,'unknown'], [undefined,undefined,'unknown'],
    ['panel',4,'coupon'], [undefined,undefined,'unknown']
  ]);
  assert.equal(bound[27].rows[2].cost,false);
  assert.equal(bound[27].rows[2].free,false);
  assert.deepEqual(bound.slice(21,24).map(s=>[s.rows[2].reward,s.rows[2].cost,s.rows[2].free]),[
    ['unknown',false,false],['coupon',false,true],['copper',true,false]
  ]);
  assert.deepEqual(bound.slice(10,20).map(s=>s.evidence.layout), [
    'wrapped','grid','multiple','unverified','unverified','outside','grid','unlinked','missing','multiple'
  ]);
  for(const unsafe of [12,13,14,15,17,18,19])assert.equal(bound[unsafe].paging.total,undefined);
  for(const wrapped of [bound[5],bound[7],bound[10],bound[11],bound[16]]) {
    assert.deepEqual(wrapped.paging,{scroll:'bottom',refresh:'control',total:4,first:2});
    assert.equal(wrapped.evidence.bound,3);
    assert.deepEqual(wrapped.rows.map(r=>r.reward),['coupon','copper','unknown']);
  }
  assert.equal(bound[6].evidence.layout,'unlinked');
  assert.equal(bound[8].evidence.layout,'unsupported');
  for(const stale of [bound[6],bound[8],bound[9]]) {
    assert.equal(stale.paging.total,undefined);
    assert.equal(stale.rows[0].reward,'unknown');
  }
  const screens = lines.slice(0,3).map(raw => summarize(raw,preferences(options())));
  assert.deepEqual(screens.map(s => s.rows.map(r => r.attack)),[
    ['button','button','button'], ['text','text','text'], ['button','listener','disabled']
  ]);
  assert.match(require('../app/src/main/escort-watch').diagnostic(screens[2]), /按钮=3 监听=1 停用=1 仅文字=0 重复=0$/);
  const paging = lines.slice(2,9).map(raw => summarize(raw,preferences(options())).paging);
  const extended = lines.slice(9).map(raw => summarize(raw,preferences(options('样本0',true,true))));
  assert.deepEqual(extended.map(s => s.paging.scroll), ['seen','top','middle','bottom','seen','bottom','seen']);
  assert.ok(extended.every(s => s.paging.refresh === 'control'));
  assert.deepEqual(extended[5].rows.map(r => r.reward),['coupon','copper','unknown']);
  assert.equal(extended[5].signals.rewards,2);
  assert.deepEqual(extended[6].rows.map(r => r.reward),['unknown','unknown','unknown']);
  assert.deepEqual(paging,[
    {scroll:'top',refresh:'control'}, {scroll:'middle',refresh:'control'},
    {scroll:'bottom',refresh:'text'}, {scroll:'seen',refresh:'text'}, {scroll:'fixed',refresh:'text'},
    {scroll:'multiple',refresh:'text'}, {scroll:'unseen',refresh:'unseen'}
  ]);
  for (const raw of lines.slice(0,2)) {
    const s = summarize(raw,preferences(options('样本1',true)));
    assert.equal(s.state,'list');
    assert.equal(s.remaining,1);
    assert.equal(s.signals.controls,3);
    assert.equal(s.rows.length,3);
    assert.ok(s.rows.every(r => r.zone && r.name && r.control));
    assert.equal(s.preferred,1);
  }
  const source = [quota,...row(1,'12区-甲'),...row(2,'13区-乙').filter(t => t.kind !== 'attack')];
  assert.deepEqual(snapshot(source).rows.map(r => r.control),[true,false]);
});

test('劫掠只读 · 超时后只等原查询结束，切换上下文后旧请求不能释放新的读取', async () => {
  const source = fs.readFileSync(require.resolve('../app/src/main/escort-watch'),'utf8');
  let deadline;
  const sandbox = {module:{},setTimeout:fn => {deadline=fn;},clearTimeout:()=>{}};
  vm.runInNewContext(source,sandbox);
  const responses = [];
  const c = {readyContexts:new Set([7]),api:{sendCommand:() => new Promise(resolve => responses.push(resolve))}};
  const run = () => sandbox.module.exports.read(c,()=>true,options());
  const first = run();
  deadline();
  assert.equal((await first).state,'timeout');
  assert.equal((await run()).state,'pending');
  assert.equal(responses.length,1);
  c.readyContexts = new Set([8]);
  const next = run();
  responses[0]({result:{value:page(list)}});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await run()).state,'pending');
  responses[1]({result:{value:'closed'}});
  assert.equal((await next).state,'closed');
  const last = run();
  responses[2]({result:{value:'other'}});
  assert.equal((await last).state,'other');
});

test('劫掠只读 · 只读到文字时不把未确认的按钮显示为零个', () => {
  const code=fs.readFileSync(require.resolve('../app/src/renderer/escort-watch-panel'),'utf8');
  const render = code.slice(code.indexOf('  const messages'),code.indexOf('  function dismiss('))
    + code.slice(code.indexOf('    function clear(message)'),code.indexOf('    async function refresh()'));
  const element=()=>({append(){},appendChild(){}});
  function details(result){
    const detail=element();
    vm.runInNewContext(render+'\nrender(result);',{result,detail,rows:element(),title:{},remaining:{},
      document:{createElement:element},prefix:{},list:{value:''},coupons:{}});
    return detail.textContent;
  }
  const screen=snapshot(list);
  screen.paging={scroll:'unseen',refresh:'unseen'};
  screen.rows.forEach(r=>{r.attack='text';});
  assert.match(details(screen),/按钮未核实/);
  screen.evidence={layout:'fallback'};
  assert.doesNotMatch(details(screen),/0\/3|小白|青石|白鹭/);
  screen.rows.forEach(r=>{r.attack='listener';});
  delete screen.evidence;
  assert.match(details(screen),/传送攻击按钮 3\/3/);
});

test('劫掠只读 · 名单输入时保留空格，不吞其他角色所在窗口的快捷键', () => {
  const {EventEmitter} = require('node:events');
  const code = fs.readFileSync(require.resolve('../app/src/main/application'),'utf8');
  const hooks = code.slice(code.indexOf('  function shortcuts('),code.indexOf('  function updateRenderConfig('));
  const focus = code.slice(code.indexOf("    on('escort-watch-focus'"),code.indexOf("    handle('escort-watch'"));
  const shortcutKeys = require('../app/src/renderer/shortcut-keys');
  const wc = new EventEmitter(), guest = new EventEmitter(), win = {webContents:wc,isDestroyed:()=>false};
  const calls = [];
  wc.send = (...args) => calls.push(args);
  let hold;
  vm.runInNewContext(hooks + focus + '\nshortcuts(wc,win);shortcuts(guest,win);', {
    wc,win,guest,shortcutKeys,guests:new Map(),escortWatchFocus:new WeakSet(),forwardedEscape:new Set(),games:new Set([win]),
    settings:{get:()=>shortcutKeys.defaults},BrowserWindow:{fromWebContents:()=>win},
    on:(name,fn)=>{assert.equal(name,'escort-watch-focus');hold=fn;}
  });
  const space = target => target.emit('before-input-event',{preventDefault:()=>{}},{type:'keyDown',key:' '});
  hold({sender:guest},true);
  space(wc);
  hold({sender:wc},true);
  space(wc);
  assert.equal(calls.length,1);
  space(guest);
  assert.equal(calls.length,2);
  hold({sender:wc},false);
  space(wc);
  assert.equal(calls.length,3);
  hold({sender:wc},true);
  wc.emit('did-start-navigation',{},'about:blank',false,true);
  space(wc);
  assert.deepEqual(calls,Array(4).fill(['shortcut','toggle-speed']));
});
