'use strict';
const { createHash } = require('crypto');
const { activityClasses } = require('./activity-classes');
const { jigsawBindings, jigsawOwner, jigsawItem, jigsawHelper } = require('./jigsaw-view');
const { missionBindings, missionOwner, missionDependencies, merchant, missionHelper } = require('./mission-cards-view');
const { tag, MAX_MOVIE } = require('./visibility-swf');
const zlib = require('zlib');

const prefix = 'com.tencent.morefun.naruto.plugin.operatingActivity.activitys.';
const targets = new Map();
targets.set(missionOwner, 'm');
for (const dependency of missionDependencies) targets.set(dependency, null);
targets.set(jigsawOwner, 'j');
targets.set(jigsawItem, null);
targets.set(prefix + 'carnival_2017.Carnival_2017Page3View', 'c');
for (const suffix of ['', '2']) {
  targets.set(prefix + 'ninjaPropsTraining' + suffix + '.NinjaPropsTrainingView' + suffix, 'w');
}
for (const variant of ['daMoTiaoZhan', 'yuanDanJi']) {
  targets.set(prefix + variant + '.pageView.daMo.DaMoGame', 'd');
  targets.set(prefix + variant + '.pageView.daMo.CylinderView', null);
}

// Complete contracts only. An incompatible view must not disable unrelated views.
function bindings(abc, owner, feature, original) {
  if (feature === 'm') return missionBindings(abc, !!original);
  if (feature === 'j') return jigsawBindings(abc);
  const members = abc.classes.get(owner);
  const calls = [];
  const helper = {w:'EasyWeaponTraining', d:'EasyDamo', c:'EasyCarnivalOdds'}[feature];
  function method(name, signature) {
    const field = members.get(name);
    const body = field?.kind === 1 && abc.methods.get(field.value);
    return body && body.signature?.join(',') === signature ? body : null;
  }
  function call(name, signature, action, fields, before = false) {
    const body = method(name, signature);
    if (!body || !body.locals) return false;
    // Without decoding branch targets, reject ambiguous bytes too. A missed
    // optimization is preferable to a hook that fires only on some exits.
    if (!before && body.code.indexOf(0x47) !== body.code.length-1) return false;
    calls.push({body, helper, action, fields:fields.map(key => key === null ? 0 : members.get(key).id), before});
    return true;
  }
  if (feature === 'c') {
    const ui = members.get('_ui'), response = members.get('_rsp');
    const uiType = ui?.kind === 2 ? abc.signatures[ui.value]?.join(',') : ui?.kind === 0 && ui.type;
    if (uiType !== 'Carnival_2017Page3UI' ||
        response?.kind !== 0 || response.type !== 'ProtoSuperCarnivalLotteryRsp') return null;
    // refreshUI has early exits. Schedule one paint at the end of the frame.
    // Pass the page itself (local 0) so cleanup never has to invoke its getter.
    if (!call('refreshUI','void','refresh',[null,'_ui','_rsp'],true) ||
        !call('hidden','void','clear',[null],true) ||
        !call('destroy','void','clear',[null],true)) return null;
    return calls;
  }
  const fields = feature === 'w' ? {
    _ui:'MovieClip', _startBtn:'MovieClipButton', _rsp:'ProtoNinjaPropsTrainRsp',
    _pauseThumb:'Boolean', _lockTarget:'Boolean'
  } : {
    view:'MovieClip', _progress:'ProgressView', _isStart:'Boolean', _isGameOver:'Boolean', _hitCount:'int', _cylinders:'Vector<CylinderView>'
  };
  for (const [key, type] of Object.entries(fields)) {
    const member = members.get(key);
    if (member?.kind !== 0 || member.type !== type) return null;
  }
  if (feature === 'w') {
    if (!call('initUI','void','bind',['_ui','_startBtn']) ||
        !call('refresh','void','refresh',['_ui','_rsp']) ||
        !call('gameLoop','void,Event','tick',['_ui','_lockTarget','_pauseThumb']) ||
        !call('gameEnd','void','finish',['_ui'],true) ||
        !call('destroy','void','unbind',['_ui'],true)) return null;
  } else {
    const cylinder = abc.classes.get(owner.replace(/DaMoGame$/, 'CylinderView'));
    const floor = cylinder?.get('floor');
    if (floor?.kind !== 0 || floor.type !== 'int') return null;
    for (const key of ['topGlobal','bottomGlobal']) {
      const field = cylinder.get(key);
      if (field?.kind !== 2 || abc.signatures[field.value]?.join(',') !== 'Point') return null;
    }
    if (!method('onHammerHit','void,Point') ||
        !call('onLoop','void,Event','onActivityFrame',
          ['view','_isStart','_isGameOver','_hitCount','_cylinders','_progress','onHammerHit'],true) ||
        !call('dispose','void','onActivityClose',['view'],true)) return null;
  }
  return calls;
}

// The verified legacy package already supplies the training helper. Only use
// that single known implementation, never a helper from the incoming movie.
function trainingHelper(profiles) {
  for (const profile of Object.values(profiles || {})) {
    const encoded = profile?.variants?.w?.[2]?.[0];
    if (typeof encoded !== 'string' || encoded.length > 4096) continue;
    const helper = Buffer.from(encoded,'base64');
    if (createHash('sha256').update(helper).digest('hex') ===
      'e545cf562b5204e0fd64b184829a80175334c1aeac34261120e615b764ec578b') return helper;
  }
  return null;
}

function patchViews(movie, features, training, damo, extendBase = false, original = null) {
  if (!movie || !/[cdjmw]/.test(features) || movie.code.length > 128) return null;
  const append = extendBase && features === 'c';
  if (movie.code.some(({data}) =>
    (!append && data.toString('ascii',4,17) === 'EasyLauncher.') ||
    (features.includes('c') && data.includes('EasyCarnivalOdds')))) return null;
  const used = new Set(), output = [];
  let cursor = 0;
  for (const block of movie.code) {
    if (!block.data.includes('operatingActivity.activitys.')) continue;
    if (features === 'c' && !block.data.includes('Carnival_2017Page3View')) continue;
    if (features === 'j' && !block.data.includes('NinjaJigsawActivityView')) continue;
    let abc;
    try { abc = activityClasses(block.data, targets); } catch { continue; }
    if (!abc) continue;
    const calls = [], keys = new Set();
    for (const owner of abc.classes.keys()) {
      const key = targets.get(owner);
      if (!key || !features.includes(key) || (key === 'w' && !training)) continue;
      if (key === 'm' && (used.has('m') || block.data.includes('EasyMissionCards') || block.data.includes(merchant))) continue;
      if (key === 'j' && (block.data.includes('EasyJigsaw') || block.data.includes('easyJigsaw'))) continue;
      const group = bindings(abc, owner, key, original);
      if (!group) continue;
      calls.push(...group);
      keys.add(key);
    }
    if (!calls.length) continue;
    if (new Set(calls.map(c => c.body)).size !== calls.length) continue;
    const bytes = abc.assemble(calls);
    output.push(movie.body.subarray(cursor,block.offset));
    for (const key of keys) {
      if (!used.has(key)) {
        const data = key === 'c' ? Buffer.concat([Buffer.alloc(4), Buffer.from('EasyLauncher.carnivalOdds\0'),
          Buffer.from(require('./carnivalodds-adapter.json').abc,'base64')]) :
          key === 'm' ? (original && calls.some(c => c.action === 'attach' && c.helper === 'EasyMissionCards')
            ? original : missionHelper(calls.some(c => c.helper === merchant))) :
          key === 'j' ? jigsawHelper() : key === 'w' ? training : damo();
        output.push(tag(82, data));
      }
      used.add(key);
    }
    output.push(tag(82,bytes));
    cursor = block.end;
  }
  if (!cursor) return null;
  output.push(movie.body.subarray(cursor));
  const body = Buffer.concat(output);
  if (body.length + 8 > MAX_MOVIE) return null;
  const header = Buffer.from(movie.movie.subarray(0,8));
  header.write('CWS');
  header.writeUInt32LE(body.length+8,4);
  return { bytes:Buffer.concat([header,zlib.deflateSync(body,{level:1})]), applied:[...used].join('') };
}
module.exports = {patchViews, trainingHelper};
