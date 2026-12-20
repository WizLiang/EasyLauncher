'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {activityClasses} = require('../app/src/main/activity-classes');
const {patchViews, trainingHelper} = require('../app/src/main/activity-views');
const {readActivityCode, patchActivityViews} = require('../app/src/main/activity-code-swf');
const {tag} = require('../app/src/main/visibility-swf');

const pkg = 'com.tencent.morefun.naruto.plugin.operatingActivity.activitys.daMoTiaoZhan.pageView.daMo';
const owner = pkg + '.DaMoGame';
// Minimal synthetic DoABC metadata with a vector field. No game code or assets.
function fixture(bad = false, missing = false) {
  const keys = ['DaMoGame','view','MovieClip','_isStart','_isGameOver','Boolean','_hitCount','int',
    '_cylinders','Vector','CylinderView','onLoop','onHammerHit','dispose','void','Event','Point','_progress','ProgressView','floor','topGlobal',missing?'changed':'bottomGlobal'];
  const names = [pkg,...keys];
  const b = (...values) => Buffer.from(values);
  const bytes = Buffer.concat([
    b(0,0,0,0,0,16,0,46,0,1,1,1,names.length+1),
    ...names.map(name=>Buffer.concat([b(name.length), Buffer.from(name)])),
    b(3,22,1,22,0,1,keys.length+2),
    ...keys.map((name,i)=>b(7,i===0||i===10?1:2,i+2)),
    b(29,10,1,11),
    b(4, 1,15,16,0,0, 1,15,bad?16:17,0,0, 0,15,0,0, 0,17,0,0),
    b(0, 2,1,0,0,0,0,9),
    b(2,0,1,3,0, 4,0,2,6,0, 5,0,3,6,0, 7,0,4,8,0, 9,0,5,23,0, 18,0,6,19,0),
    b(12,1,0,0, 13,1,0,1, 14,1,0,2),
    b(11,0,0,0,0,3, 20,0,1,8,0, 21,2,0,3, 22,2,0,3),
    b(0,0,0,0, 0, 3),
    ...[0,1,2].map(id=>b(id,1,2,0,1,3,0xd0,0x30,0x47,0,0))
  ]);
  return bytes;
}
function movie(...blocks) {
  const body = Buffer.concat([Buffer.alloc(5), ...blocks.map(data=>tag(82,data)),Buffer.alloc(2)]);
  const header = Buffer.from('FWS\x0b\0\0\0\0','binary');
  header.writeUInt32LE(body.length+8,4);
  return Buffer.concat([header,body]);
}

test('Damo requires the expected signatures, supports multiple ABC blocks and does not patch twice', () => {
  const unaffected = Buffer.from('other activity');
  const bytes = movie(unaffected, fixture());
  const output = patchActivityViews(bytes,'d');
  assert.equal(output.applied,'d');
  const blocks = readActivityCode(output.bytes).code;
  assert.equal(blocks.length,3);
  assert.deepEqual(blocks[0].data,unaffected);
  assert.ok(blocks[1].data.includes('onActivityFrame'));
  const parsed = activityClasses(blocks[2].data,new Set([owner]));
  assert.equal(parsed.methods.get(0).stack,8);
  assert.equal(parsed.methods.get(1).stack,1);
  assert.deepEqual(parsed.methods.get(1).code,Buffer.from([0xd0,0x30,0x47]));
  assert.equal(patchActivityViews(output.bytes,'d'),null);
  assert.equal(patchActivityViews(movie(fixture(true)),'d'),null);
  assert.equal(patchActivityViews(bytes,'jm'),null);
  assert.equal(patchActivityViews(movie(fixture(false,true)),'d'),null);
});

test('unsupported or incomplete activity blocks are left alone', () => {
  const bytes = fixture();
  for (const n of [10,100,bytes.length-1]) {
    assert.equal(patchActivityViews(movie(bytes.subarray(0,n)),'d'),null);
  }
  const input = readActivityCode(movie(bytes));
  assert.equal(trainingHelper({test:{variants:{w:['',[],['AAAA']]}}}),null);
  assert.equal(patchViews(input,'w',null,null),null);
});

function training(suffix = '', bad = false) {
  const pkgName = 'com.tencent.morefun.naruto.plugin.operatingActivity.activitys.ninjaPropsTraining' + suffix;
  const keys = ['NinjaPropsTrainingView'+suffix,'_ui','MovieClip','_startBtn','MovieClipButton',
    '_rsp','ProtoNinjaPropsTrainRsp','_lockTarget','Boolean','_pauseThumb','initUI','refresh',
    'gameLoop','gameEnd','destroy','void','Event'];
  const names = [pkgName, ...keys], b = (...values) => Buffer.from(values);
  return Buffer.concat([
    b(0,0,0,0,0,16,0,46,0,1,1,1,names.length+1),
    ...names.map(name=>Buffer.concat([b(name.length), Buffer.from(name)])),
    b(3,22,1,22,0,1,keys.length+1),
    ...keys.map((name,i)=>b(7,i===0?1:2,i+2)),
    b(5, 0,16,0,0, 0,16,0,0, 1,16,17,0,0, 0,16,0,0, 0,16,0,0),
    b(0,1,1,0,0,0,0,10),
    b(2,0,1,3,0, 4,0,2,5,0, 6,0,3,7,0, 8,0,4,9,0, 10,0,5,bad?5:9,0),
    b(11,1,0,0, 12,1,0,1, 13,1,0,2, 14,1,0,3, 15,1,0,4),
    b(0,0,0,5),
    ...[0,1,2,3,4].map(id=>b(id,1,2,0,1,3,0xd0,0x30,0x47,0,0))
  ]);
}

test('training variants share a helper, unrelated revisions stay unchanged', () => {
  const source = movie(training(),training('2'),fixture(true));
  const helper = Buffer.from('\0\0\0\0EasyLauncher.weaponTraining\0');
  const result = patchViews(readActivityCode(source),'dw',helper,()=>assert.fail('wrong helper'));
  assert.equal(result.applied,'w');
  const blocks = readActivityCode(result.bytes).code;
  assert.equal(blocks.length,4);
  assert.deepEqual(blocks[0].data,helper);
  assert.deepEqual(blocks[3].data,fixture(true));
  for (const {data} of blocks.slice(1,3)) {
    const abc = activityClasses(data,{has:()=>true});
    for (const id of [0,1,2,3,4]) assert.ok(abc.methods.get(id).code.length > 3);
    assert.equal(abc.methods.get(2).stack,4);
  }
  assert.equal(patchViews(readActivityCode(movie(training('',true))),'w',helper,null),null);
  assert.equal(patchViews(readActivityCode(source),'d',helper,null),null);
});

test('missing verified training asset cannot suppress compatible Damo', () => {
  const input = readActivityCode(movie(training(),fixture()));
  const result = patchViews(input,'dw',null,()=>Buffer.from('local test helper'));
  assert.equal(result.applied,'d');
  assert.deepEqual(readActivityCode(result.bytes).code[0].data,training());
});

test('control fallback can accompany training without duplicating either helper', () => {
  const markers = Buffer.from(['DaMoGame','MovePointUI','mc_progressBar','mc_perfect','mc_frist',
    'btn_start','container_cylinder','mc_mouse','topPoint','bottomPoint','plugin.operatingActivity.yuanDanJi'].join('\0'));
  const helper = Buffer.from('\0\0\0\0EasyLauncher.weaponTraining\0');
  const result = patchViews(readActivityCode(movie(training(),markers)),'dw',helper,null);
  const {attachDamoControls} = require('../app/src/main/activity-code-swf');
  const mixed = attachDamoControls(result.bytes,true);
  assert.equal(readActivityCode(mixed).code.length,4);
  assert.equal(attachDamoControls(mixed,true),null);
});

test('ambiguous training blocks leave valid siblings intact', () => {
  const source = training();
  const duplicate = Buffer.from(source);
  duplicate[duplicate.indexOf(Buffer.from([12,1,0,1,13,1]))+3]=0;
  const at = source.indexOf(Buffer.from([3,0xd0,0x30,0x47,0,0]));
  const early = Buffer.concat([source.subarray(0,at),Buffer.from([4,0xd0,0x30,0x47,0x47]),source.subarray(at+4)]);
  const input = readActivityCode(movie(fixture(),duplicate,early));
  const result = patchViews(input,'dw',Buffer.from('training'),()=>Buffer.from('damo'));
  assert.equal(result.applied,'d');
  assert.deepEqual(readActivityCode(result.bytes).code.slice(-2).map(b=>b.data),[duplicate,early]);
});

test('legacy bases compose with missing views and report exactly what applied', () => {
  const {combineActivityFallbacks} = require('../app/src/main/visibility-resource');
  const reports = [];
  const adapters = {
    patchMissionCards:(_,d,report)=>{report(d?'dm':'m');return 'mission';},
    patchActivityWithJigsaw:()=>null, patchWeaponTraining:()=> 'training',
    patchActivityViews:(base,keys)=>base==='mission' && keys==='w' ? {bytes:'both',applied:'w'} : null,
    attachDamoControls:base=>base==='training' ? 'mixed' : null
  };
  const run = features=>combineActivityFallbacks('original',features,null,k=>reports.push(k),adapters);
  assert.equal(run('dmw'),'both');
  assert.equal(run('djw'),'mixed');
  assert.equal(run('jw'),'training');
  assert.deepEqual(reports,['dmw','wd','w']);
});
