'use strict';
const {createHash} = require('crypto');
const zlib = require('zlib');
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

// Only walk ambiguous methods. Skip operands of known AVM2 instructions;
// when the layout is unknown, leave that panel alone.
function singleExit(code) {
  const end=code.length-1;
  if (code[end]!==0x47) return false;
  if (code.indexOf(0x47)===end) return true;
  let pos=0;
  function operand() {
    for (let i=0;i<5 && pos<end;i++) if (!(code[pos++]&128)) return true;
    return false;
  }
  while (pos<end) {
    const op=code[pos++];
    if (op===0x47 || op===0x48) return false;
    if (op>=0x0c && op<=0x1a) pos+=3;
    else if (op===0x24 || op===0x65) pos++;
    else if ([0x43,0x44,0x45,0x46,0x4a,0x4c,0x4e,0x4f].includes(op)) {
      if (!operand() || !operand()) return false;
    } else if ([4,5,8,0x25,0x2c,0x2d,0x2e,0x2f,0x31,0x40,0x41,0x42,0x49,0x53,
      0x55,0x56,0x58,0x59,0x5a,0x5d,0x5e,0x5f,0x60,0x61,0x62,0x63,0x66,0x68,
      0x6a,0x6c,0x6d,0x80,0x86,0xb2,0xf0,0xf1].includes(op)) {
      if (!operand()) return false;
    } else if (!(op>=0xd0 && op<=0xd7) && !(op>=0xa0 && op<=0xb1) &&
      ![2,9,0x1d,0x20,0x21,0x26,0x27,0x28,0x29,0x2a,0x2b,0x30,0x57,0x64,
        0x70,0x73,0x74,0x75,0x76,0x77,0x82,0x85,0x87,0x90,0x91,0x93,0x96,0x97].includes(op)) return false;
  }
  return pos===end;
}

function plan(abc, details) {
  function call(owner, name, signature, action, registers, field, type, tail=false) {
    const members = abc.classes.get(prefix+owner);
    const method = members?.get(name);
    const body = method?.kind===1 && (abc.methods.get(method.value) ||
      (owner===effects && abc.guardedMethods?.get(method.value)));
    const slot = field && members?.get(field);
    if (!body || !body.signature || body.signature.join(',')!==signature ||
        registers.some(i=>i>=body.locals) || (field && (slot?.kind!==0 || slot.type!==type)) ||
        (tail && !singleExit(body.code))) return null;
    const fields = registers.map(()=>0);
    if (field) fields[fields.length-1]=slot.id;
    return {body,registers,fields,action,before:!tail,
      helper:owner===effects?'EasyBattleEffectCleanup':'EasyBattleUnitDetails'};
  }
  const cleanup = call(effects,'destroy','void','releaseOptimizedEffects',[0],'domainMap','Dictionary');
  if (cleanup) cleanup.optionalCleanup = true;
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

// Try smaller displays only when needed. Reuse the game edits and always
// start with the verified original helper, never an already patched copy.
function* panelOptions(library,catalog) {
  for (const data of catalog ? [catalog,null] : [null]) {
    try {
      const {adapter,upgradePanel} = require('./battle-status-view');
      const upgraded = upgradePanel(library,data);
      if (!upgraded || (data && !upgraded.includes(data))) continue;
      yield {library:upgraded,adapter,fallback:catalog && !data ? 'names' : null};
    } catch { /* the next option does not depend on this upgrade */ }
  }
  yield {library,fallback:'layers'};
}

function assembleViews(parts,library,panel,catalog) {
  const options = panel ? panelOptions(library,catalog) : [{library}];
  const size = parts.reduce((total,part)=>total+part.length,8);
  for (const option of options) {
    const helpers = [tag(82,option.library)];
    if (option.adapter) helpers.unshift(tag(82,option.adapter));
    if (helpers.reduce((total,part)=>total+part.length,size)>MAX_MOVIE) continue;
    const body = Buffer.concat([parts[0],...helpers,...parts.slice(1)]);
    const compressed = zlib.deflateSync(body,{level:1});
    if (compressed.length+8<=MAX_MOVIE) return {body,compressed,fallback:option.fallback};
  }
  return null;
}

function patchBattleViews(movie,body,details,libraryFor,catalog) {
  const input = readMovieCode(movie,body);
  if (!input || input.code.length>128) return null;
  let panel, cleanup;
  for (const block of input.code) {
    if (block.data.toString('ascii',4,23)==='EasyLauncher.battle' ||
        block.data.includes('EasyBattleUnitDetails') || block.data.includes('EasyBattleStatus') ||
        block.data.includes('EasyBattleEffectCleanup')) return null;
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
    parts.push(tag(82,item.abc.assemble(item.calls)));
    cursor=block.end;
  }
  parts.push(body.subarray(cursor));
  const result=assembleViews(parts,library,!!panel,catalog);
  if (result) return {...result,panel:!!panel,cleanup:!!cleanup};
  // Even the original panel did not fit. Only install cleanup hooks.
  if (!panel || !cleanup) return null;
  const minimal=patchBattleViews(movie,body,false,libraryFor);
  return minimal && {...minimal,fallback:'panel'};
}
module.exports={patchBattleViews,assembleViews,plan,helper};
