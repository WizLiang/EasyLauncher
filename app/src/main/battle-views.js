'use strict';
const {createHash} = require('crypto');
const {activityClasses} = require('./activity-classes');
const {readMovieCode} = require('./activity-code-swf');
const {tag,MAX_MOVIE} = require('./visibility-swf');

// The verified 1.4.1 JSON deltas already contain the launcher's own DoABC.
// The first two bytes of the tag were unchanged. Restore only the shared
// string fragments omitted by the delta, never copy bytes from a new movie.
function helper(manifest, panel) {
  const gaps = ['', 'com.tencent.morefun.', 'naruto.plugin.motion.',
    '\x10addEventListener', '\x13removeEventListener', '\x11defaultTextFormat', " color='#FFFFFF'>"];
  const count = panel ? 7 : 3;
  const expected = panel ? 'c4a062b9349b605c5a915d0a63e385c4e425d31cbe5662bacdb55aedcaf8239a'
    : 'b11050087d2d5a02e4993de3880952b2652de1b74f813fec7afb704742d23aa3';
  if (!manifest || manifest.edits.length < count) return null;
  let end = manifest.edits[0][0];
  const parts = [];
  for (let i=0; i<count; i++) {
    const [offset,remove,insert] = manifest.edits[i];
    if (offset-end !== gaps[i].length) return null;
    parts.push(Buffer.from(gaps[i]),Buffer.from(insert,'base64'));
    end = offset+remove;
  }
  const bytes = Buffer.concat(parts);
  if (bytes.length < 4) return null;
  const data = bytes.subarray(4,4+bytes.readUInt32LE(0));
  return createHash('sha256').update(data).digest('hex') === expected ? data : null;
}

const prefix = 'com.tencent.morefun.naruto.plugin.';
const scene = 'motion.manager.scene.SceneManager';
const ninja = 'motion.manager.ninja.Ninja';
const manager = 'motion.manager.ninja.NinjaManager';
const view = 'battle.view.BattleView';
const effects = 'motion.manager.effect.EffectManager';
const owners = new Set([scene,ninja,manager,view,effects].map(name=>prefix+name));

function plan(abc, details) {
  function call(owner, name, signature, action, registers, field, type, tail=false) {
    const members = abc.classes.get(prefix+owner);
    const method = members?.get(name);
    const body = method?.kind===1 && abc.methods.get(method.value);
    const slot = field && members?.get(field);
    if (!body || !body.signature || body.signature.join(',')!==signature ||
        registers.some(i=>i>=body.locals) || (field && (slot?.kind!==0 || slot.type!==type)) ||
        (tail && body.code.indexOf(0x47)!==body.code.length-1)) return null;
    const fields = registers.map(()=>0);
    if (field) fields[fields.length-1]=slot.id;
    return {body,registers,fields,action,before:!tail,
      helper:owner===effects?'EasyBattleEffectCleanup':'EasyBattleUnitDetails'};
  }
  const cleanup = call(effects,'destroy','void','releaseOptimizedEffects',[0],'domainMap','Dictionary');
  const panel = details ? [
    call(scene,'$init','','bind',[0,0],'_itemDisplayList','Array',true),
    call(scene,'destroy','void','unbind',[0]),
    ...['addBuff','removeBuff','closeBuff'].map(name=>call(ninja,name,
      name==='closeBuff'?'void,BuffInfo,BuffInfoCfg':'void,BuffInfo','buffChanged',[0,0],'buffInfoList','Array',true)),
    call(manager,'updateNinjaAttackOrder','void,uint,int','action',[0,1,2]),
    call(view,'addRoundCount','void,int','nextRound',[1])
  ] : [];
  const unique = new Set(panel.map(c=>c?.body));
  return {cleanup,panel:panel.every(Boolean) && unique.size===panel.length && !unique.has(cleanup?.body) ? panel : []};
}

function patchBattleViews(movie,body,details,libraryFor) {
  const input = readMovieCode(movie,body);
  if (!input || input.code.length>128) return null;
  let panel, cleanup;
  for (const block of input.code) {
    if (block.data.toString('ascii',4,23)==='EasyLauncher.battle' ||
        block.data.includes('EasyBattleUnitDetails') || block.data.includes('EasyBattleEffectCleanup')) return null;
    if (!block.data.includes(prefix)) continue;
    let abc;
    try { abc = activityClasses(block.data,owners); }
    catch { continue; }
    if (!abc) continue;
    const result = plan(abc,details);
    if (result.panel.length) {
      if (panel) return null;
      panel = {block,abc,calls:result.panel};
    }
    if (result.cleanup) {
      if (cleanup) return null;
      cleanup = {block,abc,calls:[result.cleanup]};
    }
  }
  // The details component defines both helper classes. Install only once.
  let library = panel && libraryFor(true);
  if (!library) {
    panel = null;
    library = cleanup && libraryFor(false);
  }
  if (!library) return null;
  const edits = new Map();
  for (const item of [panel,cleanup].filter(Boolean)) {
    const existing = edits.get(item.block);
    if (existing) existing.calls.push(...item.calls);
    else edits.set(item.block,item);
  }
  let cursor=0;
  const parts=[];
  for (const block of input.code) {
    const item=edits.get(block);
    if (!item) continue;
    parts.push(body.subarray(cursor,block.offset));
    if (!cursor) parts.push(tag(82,library));
    parts.push(tag(82,item.abc.assemble(item.calls)));
    cursor=block.end;
  }
  parts.push(body.subarray(cursor));
  const output=Buffer.concat(parts);
  return output.length+8>MAX_MOVIE ? null : {body:output,panel:!!panel,cleanup:!!cleanup};
}
module.exports={patchBattleViews,plan,helper};
