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
  assert.equal(snapshot(items,options('雨- A')).preferred,0);
  assert.equal(snapshot(items,options('雨-Ａ',true)).rows[1].ambiguous,true);
  assert.equal(snapshot(items,options('雨-Ａ',true)).preferred,null);
  assert.equal(snapshot(items,options('6区-雨-Ａ',true)).preferred,1);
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
  let calls = 0;
  const controller = {readyContexts:new Set([7]),api:{sendCommand:async (command,args) => {
    calls++;
    assert.equal(command,'Runtime.evaluate');
    assert.equal(args.contextId,7);
    assert.equal(args.returnByValue,true);
    assert.doesNotMatch(args.expression,/白鹭|小白|document\.body/);
    const movie = new Proxy({}, {get:(_,key) => {
      assert.equal(key,'easyEscortWatch');
      return (...args) => {assert.equal(args.length,0); return page(list);};
    }});
    const result = vm.runInNewContext(args.expression,{document:{querySelectorAll:() => [movie]}});
    return {result:{value:result}};
  }}};
  for (const input of [null, {},options('a'.repeat(49)),options('x'.repeat(1025)),
    options(Array.from({length:31},(_,i) => i).join(',')),options('x',1)])
    assert.equal((await read(controller,() => true,input)).state,'options');
  assert.equal((await read(controller,() => false,options())).state,'changed');
  assert.equal(calls,0);
  const result = await read(controller,() => true,options('白鹭'));
  assert.equal(result.preferred,2);
  assert.equal(calls,1);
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
