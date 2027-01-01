'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { activityClasses } = require('../app/src/main/activity-classes');
const { patchActivityViews, readActivityCode } = require('../app/src/main/activity-code-swf');
const { missionOwner, missionDependencies, missionHelper } = require('../app/src/main/mission-cards-view');
const { tag } = require('../app/src/main/visibility-swf');

// Empty synthetic methods and typed slots, no third-party code or resources.
function merchantMovie({missing='', recipient='ProtoPlayerKey', ambiguous=false, init=false, branch=false} = {}) {
  const root = 'com.tencent.morefun.naruto.plugin.operatingActivity.activitys.christmas';
  const strings = [root, root+'.item', root+'.command'], names = [], methods = [], classes = [];
  const b = (...values) => Buffer.from(values);
  function name(value,ns=4) {
    const id = strings.push(value);
    return names.push(b(7,ns,id));
  }
  function method(types) {
    const [result,...args] = types;
    return methods.push(b(args.length, result ? name(result) : 0, ...args.map(t=>name(t)),0,0))-1;
  }
  function owner(ns,key,fields,functions={},args=[]) {
    const traits = Object.entries(fields).map(([property,type],i)=>b(name(property),0,i+1,name(type),0));
    for (const [key,signature] of Object.entries(functions)) {
      traits.push(b(name(key === missing ? 'renamed' : key),key === 'data' ? 3 : 1,0,method(['void',...signature])));
    }
    classes.push(Buffer.concat([b(name(key,ns),0,0,0,method([null,...args]),traits.length),...traits]));
  }
  const publicName = init ? strings.push('') : 0;
  if (init) name('content');
  owner(2,'ChristmasTaskView',{m_layout:'EasyLayout'},{...(init ? {initUI:[]} : {}),updateData:['uint','Array'],dispose:[]});
  owner(2,'ChrisTaskItem',{}, {data:['Object'],_click:['MouseEvent'],conFirm:['int','Object','Boolean']});
  const firstReply = methods.length;
  owner(1,'ChristmasProtoExecuter',{}, {onGetTaskRet:['SocketProtocol'],deleteTaskRet:['SocketProtocol'],onSendTaskRet:['SocketProtocol']});
  owner(1,'ChristmasModel',{taskInfo:'Array',friArr:'Array',endTime:'uint'});
  owner(3,'DelteTaskCommand',{index:'int'}, {}, ['int']);
  owner(3,'ZengSongTaskCommand',{index:'int',name:'ProtoPlayerKey'}, {}, [recipient,'int']);
  const data = Buffer.concat([
    b(0,0,0,0,0,16,0,46,0,1,1,1,strings.length+1),
    ...strings.map(s=>Buffer.concat([b(s.length),Buffer.from(s)])),
    b(5,22,1,22,2,22,3,22,publicName,1,names.length+1),...names,
    b(methods.length),...methods,b(0,classes.length),...classes,
    ...classes.map(()=>b(0,0)),b(0,methods.length),
    ...methods.map((_,i)=>branch && i === firstReply ?
      b(i,1,4,0,1,9,0xd0,0x30,0x26,0x11,1,0,0,0x02,0x47,0,0) :
      ambiguous && i === firstReply ?
      b(i,1,4,0,1,4,0xd0,0x30,0x47,0x47,0,0) :
      b(i,1,4,0,1,3,0xd0,0x30,0x47,0,0))
  ]);
  const movie = Buffer.concat([Buffer.from('FWS\x0b','binary'),Buffer.alloc(9),tag(82,data),Buffer.alloc(2)]);
  movie.writeUInt32LE(movie.length,4);
  return movie;
}

test('mission merchant binds three distinct receipts after native processing and mounts once', () => {
  const original = merchantMovie();
  const result = patchActivityViews(original,'m');
  assert.equal(result.applied,'m');
  const [helper,host] = readActivityCode(result.bytes).code;
  assert.deepEqual(helper.data,missionHelper(true));
  const abc = activityClasses(host.data,new Set([missionOwner,...missionDependencies]));
  const executor = [...abc.classes.keys()].find(n=>n.endsWith('.ChristmasProtoExecuter'));
  for (const name of ['onGetTaskRet','deleteTaskRet','onSendTaskRet']) {
    const body = abc.methods.get(abc.classes.get(executor).get(name).value);
    assert.deepEqual([...body.code.slice(0,3)],[0xd0,0x30,0x60]);
    assert.deepEqual([...body.code.slice(-5,-3)],[0xd1,0x4f]);
    assert.deepEqual([...body.code.slice(-2)],[1,0x47]);
    assert.ok(body.stack >= 2);
  }
  const update = abc.methods.get(abc.classes.get(missionOwner).get('updateData').value);
  assert.ok(update.code.includes(Buffer.from([0xd2,0xd1,0x4f])));
  assert.equal(update.stack,4);
  assert.equal(patchActivityViews(result.bytes,'m'),null);
  assert.equal(patchActivityViews(original,'d'),null);
});

test('incomplete contracts never expose paid batches or gifts', () => {
  for (const variant of [{missing:'onGetTaskRet'},{missing:'deleteTaskRet'},
    {missing:'onSendTaskRet'},{recipient:'String'},{ambiguous:true}]) {
    const output = patchActivityViews(merchantMovie(variant),'m');
    const [helper,host] = readActivityCode(output.bytes).code;
    assert.deepEqual(helper.data,missionHelper(false));
    assert.ok(!host.data.includes('EasyMissionMerchant'));
  }
});

test('mission merchant bytecode is traceable to its Haxe source and has no network or IPC bridge', () => {
  const source = readFileSync(require.resolve('../scripts/activity/EasyMissionMerchant.hx'),'utf8').replace(/\r\n/g,'\n');
  const {source:digest,abc} = require('../app/src/main/missionmerchant-adapter.json');
  assert.equal(createHash('sha256').update(source).digest('hex'),digest);
  const bytes = Buffer.from(abc,'base64');
  assert.equal(bytes.readUInt32LE(0),0x002e0010);
  for (const key of ['领取任务','一键领取筛选','停止领取筛选','全部赠送','5000','ShowTextBoxCommand','clientData']) {
    assert.ok(bytes.includes(key),key);
  }
  for (const key of ['tabEnabled','focusRect','KEY_DOWN','KEY_UP','FOCUS_OUT']) {
    assert.ok(bytes.includes(key),key);
  }
  for (const key of ['sendMessage','ExternalInterface','URLLoader','__string_rec','HIDE_CONFIRM_ALERT']) {
    assert.ok(!bytes.includes(key),key);
  }
});

test('merchant verifies each receipt, stops on stale cards and protects gifted or completed cards', t => {
  if (spawnSync('haxe',['--version']).error?.code === 'ENOENT') return t.skip('requires Haxe');
  execFileSync('haxe',['-cp','scripts/activity','-main','MissionMerchantTest','--interp']);
});

test('merchant filtering runs without Haxe Boot extensions in the Flash host', () => {
  const {abc} = require('../app/src/main/missionmerchant-adapter.json');
  const bytes = Buffer.from(abc,'base64');
  // Short ABC string constants use a single length byte. Match exact names
  // so native removeChild and removeEventListener remain allowed.
  for (const name of ['copy','remove']) {
    assert.equal(bytes.includes(Buffer.from(String.fromCharCode(name.length)+name)),false,name);
  }
});

test('original merchant attaches to content once and handles full list before the native claim reply', () => {
  const {missionBindings, originalMerchant} = require('../app/src/main/mission-cards-view');
  const owners = new Set([missionOwner,...missionDependencies]);
  const read = init => activityClasses(readActivityCode(merchantMovie({init})).code[0].data,owners);
  assert.equal(originalMerchant({bad:{variants:{m:[0,0,['A'.repeat(18732)]]}}}),null);
  assert.equal(missionBindings(read(false),true)[0].helper,'EasyMissionMerchant');
  const abc = read(true);
  const calls = missionBindings(abc,true);
  assert.deepEqual(calls.map(c=>c.action),['attach','reply','reply','reply']);
  assert.equal(abc.names[calls[0].fields[1]].name,'content');
  const patched = activityClasses(abc.assemble(calls),owners);
  const body = (owner,name) => patched.methods.get(patched.classes.get(owner).get(name).value);
  const publicId = key => patched.names.findIndex(n => n?.name === key && n.ns?.kind === 22 && n.ns.name === '');
  assert.deepEqual([...body(missionOwner,'initUI').code],[
    0xd0,0x30,0x60,publicId('EasyMissionCards'),0xd0,0xd0,0x66,publicId('content'),
    0x4f,publicId('attach'),2,0x47
  ]);
  assert.equal(body(missionOwner,'updateData').code.length,3);
  const proto = missionDependencies.find(n=>n.endsWith('.ChristmasProtoExecuter'));
  for (const name of ['onGetTaskRet','deleteTaskRet','onSendTaskRet']) {
    const code = body(proto,name).code;
    assert.equal(code.includes(Buffer.from([0x12,1,0,0,0x47])),name==='onGetTaskRet');
    assert.deepEqual([...code.slice(-2)],[1,0x47]);
  }
});

// Opt in locally with an existing installation. CI never needs original assets.
if (process.env.EASY_MERCHANT_TEST_RESOURCES) test('imported helper is the only merchant in the patched movie', t => {
  const assets = require('../app/src/main/flash-assets');
  const source = assets.createAssets(process.env.EASY_MERCHANT_TEST_RESOURCES,()=>{});
  t.mock.method(assets,'optional',source.optional);
  const bytes = patchActivityViews(merchantMovie({init:true}),'m').bytes;
  const [helper,host,...extra] = readActivityCode(bytes).code;
  assert.equal(extra.length,0);
  assert.equal(createHash('sha256').update(helper.data).digest('hex'),
    '3e670c509c1abe012d021af4725d6828b3805be7388c95178c70cb6b40503864');
  assert.ok(host.data.includes('consumeFull'));
  const fallback = patchActivityViews(merchantMovie(),'m');
  assert.deepEqual(readActivityCode(fallback.bytes).code[0].data,missionHelper(true));
});

test('claim reply retains native branch to the final return through the reply hook', () => {
  const {missionBindings} = require('../app/src/main/mission-cards-view');
  const owners = new Set([missionOwner,...missionDependencies]);
  const input = readActivityCode(merchantMovie({init:true,branch:true})).code[0].data;
  const abc = activityClasses(input,owners);
  const patched = activityClasses(abc.assemble(missionBindings(abc,true)),owners);
  const proto = missionDependencies.find(n=>n.endsWith('.ChristmasProtoExecuter'));
  const {code} = patched.methods.get(patched.classes.get(proto).get('onGetTaskRet').value);
  const start = code.indexOf(Buffer.from([0x26,0x11,1,0,0,0x02]));
  assert.ok(start > 2);
  const target = start + 5 + code.readIntLE(start+2,3);
  assert.equal(code[target],0x60);
  assert.equal(patched.names[code[target+1]].name,'EasyMissionCards');
  assert.equal(patched.names[code[target+4]].name,'reply');
  assert.equal(code[target+6],0x47);
});

test('activity patch selects only the verified original helper and falls back without initUI', t => {
  const view = require('../app/src/main/mission-cards-view');
  // Simulate the output of the verified local loader with a distinct marker.
  const marker = Buffer.from('local-merchant-fixture');
  t.mock.method(view,'originalMerchant',()=>marker);
  for (const init of [true,false]) {
    const input = merchantMovie({init});
    const result = patchActivityViews(input,'m');
    const [helper,host,...extra] = readActivityCode(result.bytes).code;
    assert.equal(extra.length,0);
    assert.deepEqual(helper.data,init ? marker : missionHelper(true));
    assert.equal(host.data.includes('consumeFull'),init);
    assert.equal(host.data.includes('EasyMissionMerchant'),!init);
  }
});
