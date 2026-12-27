'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {activityClasses}=require('../app/src/main/activity-classes');
const {readActivityCode}=require('../app/src/main/activity-code-swf');
const {plan,helper,patchBattleViews}=require('../app/src/main/battle-views');
const {patchBattleUnitDetails}=require('../app/src/main/battle-unit-details-swf');
const assets=require('../app/src/main/flash-assets');
const {tag}=require('../app/src/main/visibility-swf');
const prefix='com.tencent.morefun.naruto.plugin.';
const hash=b=>createHash('sha256').update(b).digest('hex');

function fixture(){
  const classes=new Map(),methods=new Map();
  function define(owner,fields,actions){
    const members=new Map();
    classes.set(prefix+owner,members);
    for(const [key,type] of Object.entries(fields)) members.set(key,{kind:0,type,id:12});
    for(const [key,signature] of Object.entries(actions)){
      const value=methods.size;
      members.set(key,{kind:1,value});
      methods.set(value,{signature,code:Buffer.from([208,48,71]),locals:signature.length});
    }
    return members;
  }
  const scene=define('motion.manager.scene.SceneManager',{_itemDisplayList:'Array'},{$init:[undefined],destroy:['void']});
  const ninja=define('motion.manager.ninja.Ninja',{buffInfoList:'Array'},{
    addBuff:['void','BuffInfo'],removeBuff:['void','BuffInfo'],closeBuff:['void','BuffInfo','BuffInfoCfg']});
  define('motion.manager.ninja.NinjaManager',{},{updateNinjaAttackOrder:['void','uint','int']});
  define('battle.view.BattleView',{},{addRoundCount:['void','int']});
  const effects=define('motion.manager.effect.EffectManager',{domainMap:'Dictionary'},{destroy:['void']});
  return {classes,methods,scene,ninja,effects};
}

test('complete status contract, independent cleanup and correct argument registers',()=>{
  const abc=fixture();
  const {panel,cleanup}=plan(abc,true);
  assert.deepEqual(panel.map(c=>c.action),['bind','unbind','buffChanged','buffChanged','buffChanged','action','nextRound']);
  assert.deepEqual(panel[0].fields,[0,12]);
  assert.deepEqual(panel[5].registers,[0,1,2]);
  assert.deepEqual(panel[6].registers,[1]);
  assert.deepEqual(cleanup.fields,[12]);
  assert.equal(plan(abc,false).panel.length,0);
  abc.methods.get(0).code=Buffer.from([208,48,0x24,0x47,0x29,0x47]);
  assert.equal(plan(abc,true).panel.length,7);
  abc.effects.get('domainMap').type='Object';
  assert.equal(plan(abc,true).cleanup,null);
  assert.equal(plan(abc,true).panel.length,7);
});

test('one incompatible panel hook rejects the whole panel but preserves cleanup',()=>{
  for(const change of [
    a=>a.scene.delete('$init'),
    a=>a.ninja.delete('buffInfoList'),
    a=>{a.methods.get(2).signature=['void','int'];},
    a=>{a.methods.get(5).locals=2;},
    a=>{a.methods.get(0).code=Buffer.from([208,48,71,71]);},
    a=>a.ninja.set('removeBuff',a.ninja.get('addBuff'))
  ]){
    const abc=fixture();
    change(abc);
    assert.deepEqual(plan(abc,true).panel,[]);
    assert.ok(plan(abc,true).cleanup);
  }
  assert.equal(helper(null,true),null);
  assert.equal(helper({edits:[[0,1,''],[21,0,''],[42,0,'']]},false),null);
});

test('even an exact legacy match cannot replay an unguarded delta',t=>{
  const body=Buffer.concat([Buffer.alloc(5),tag(82,Buffer.from('test')),Buffer.alloc(2)]);
  const header=Buffer.from('4657530b00000000','hex');
  header.writeUInt32LE(8+body.length,4);
  const bytes=Buffer.concat([header,body]);
  const expected=Buffer.from(body);
  const offset=body.indexOf('test');
  expected[offset]=0x42;
  const manifest={original:hash(body),patched:hash(expected),edits:[[offset,1,'Qg==']]};
  t.mock.method(assets,'optional',()=>manifest);
  assert.equal(patchBattleUnitDetails(bytes,true,()=>assert.fail('unexpected legacy patch')),null);
  assert.equal(patchBattleViews(header,body,true,()=>null),null);
});

// Optional offline integration. Never commit game files or installed components.
if(process.env.BATTLE_MOVIE && process.env.BATTLE_RESOURCES){
  test('local battle movie keeps unrelated code intact in both modes',()=>{
    assets.configure(process.env.BATTLE_RESOURCES,()=>{},null);
    const input=fs.readFileSync(process.env.BATTLE_MOVIE);
    const original=readActivityCode(input);
    const inspect=block=>activityClasses(block.data,{has:()=>true});
    for(const details of [true,false]){
      let status;
      const result=patchBattleUnitDetails(input,details,r=>{status=r;});
      assert.deepEqual(status,{panel:details,cleanup:true,structural:true});
      const {code}=readActivityCode(result);
      assert.equal(code.length,original.code.length+(details?2:1));
      if(details) assert.ok(inspect(code[0]).classes.has('.EasyBattleStatus'));
      const lib=inspect(code[details?1:0]);
      assert.equal(lib.classes.has('.EasyBattleUnitDetails'),details);
      assert.ok(lib.classes.has('.EasyBattleEffectCleanup'));
      const before=inspect(original.code[0]),after=inspect(code[details?2:1]);
      const {panel,cleanup}=plan(before,details);
      const changes=new Map([...panel,cleanup].map(c=>[c.body,c]));
      for(const [id,b] of before.methods){
        if (b===cleanup.body) {
          const patched=after.guardedMethods.get(id);
          assert.deepEqual(patched.code.subarray(-b.code.length),b.code);
          assert.equal(patched.handlers.length,2);
          continue;
        }
        const output=after.methods.get(id).code;
        const change=changes.get(b);
        if (!change) assert.deepEqual(output,b.code);
        else {
          const at=change.before?2:b.code.length-1;
          assert.ok(output.length>b.code.length);
          const inserted=output.subarray(at,at+output.length-b.code.length);
          let i=0;
          function u30(){
            let n=0;
            for(let shift=0;shift<=28;shift+=7){
              assert.ok(i<inserted.length);
              const byte=inserted[i++];
              n|=(byte&127)<<shift;
              if(!(byte&128)) return n;
            }
            assert.fail('invalid operand');
          }
          assert.equal(inserted[i++],0x60);
          assert.equal(after.names[u30()].name,change.helper);
          for(const [arg,reg] of change.registers.entries()){
            assert.equal(inserted[i++],0xd0+reg);
            if(change.fields[arg]){
              assert.equal(inserted[i++],0x66);
              assert.equal(u30(),change.fields[arg]);
            }
          }
          assert.equal(inserted[i++],0x4f);
          assert.equal(after.names[u30()].name,change.action);
          assert.equal(u30(),change.fields.length);
          assert.equal(i,inserted.length);
          assert.deepEqual(Buffer.concat([output.subarray(0,at),output.subarray(at+output.length-b.code.length)]),b.code);
        }
      }
      assert.equal(patchBattleUnitDetails(result,details),null);
    }
    const manifest=assets.read('battle-unit-details.json');
    assert.equal(helper({...manifest,edits:manifest.edits.map(([a,b,c],i)=>[a,b,i===2?'AAAA':c])},true),null);
    const partial=patchBattleViews(original.movie,original.body,true,d=>d?null:helper(assets.read('battle-effect-cleanup.json'),false));
    assert.equal(partial.panel,false);
    assert.equal(partial.cleanup,true);
  });
}

for (const existing of [false,true]) test('guarded cleanup preserves native handlers and siblings, existing='+existing,()=>{
  const owner=prefix+'motion.manager.effect';
  const names=[owner,'EffectManager','domainMap','Dictionary','destroy','void','other'];
  const b=(...items)=>Buffer.from(items);
  const abc=Buffer.concat([
    b(0,0,0,0,0,16,0,46,0,1,1,1,names.length+1),
    ...names.map(s=>Buffer.concat([b(s.length),Buffer.from(s)])),
    b(3,22,1,22,0,1,7),
    ...names.slice(1).map((_,i)=>b(7,i?2:1,i+2)),
    b(3,0,0,0,0, 0,5,0,0, 0,5,0,0),
    b(0,1,1,0,0,0,0,3, 2,0,1,3,0, 4,1,0,1, 6,1,0,2),
    b(0,0,0,3),
    ...[0,1,2].map(id=>id===1 && existing
      ? b(id,1,1,0,1,7,0xd0,0x30,0x20,0x03,0x29,0x02,0x47,1,0,4,4,0,0,0)
      : b(id,1,1,0,1,4,0xd0,0x30,0x02,0x47,0,0))
  ]);
  const bad=Buffer.from('unsupported '+prefix);
  const body=Buffer.concat([Buffer.alloc(5),tag(82,bad),tag(82,abc),b(0,0)]);
  const header=Buffer.from('4657530b00000000','hex');
  const library=Buffer.from('\x01\0\0\0EasyLauncher.battleEffectCleanup\0');
  const result=patchBattleViews(header,body,true,panel=>panel?null:library);
  assert.equal(result.cleanup,true);
  assert.equal(result.panel,false);
  header.writeUInt32LE(result.body.length+8,4);
  const blocks=readActivityCode(Buffer.concat([header,result.body])).code;
  assert.deepEqual(blocks[0].data,bad);
  assert.deepEqual(blocks[1].data,library);
  const {methods,guardedMethods,names:pool}=activityClasses(blocks[2].data,new Set([owner+'.EffectManager']));
  for(const id of [7,8]) assert.deepEqual(pool[id].ns,{kind:22,name:''});
  assert.equal(methods.has(1),false);
  const {code,handlers}=guardedMethods.get(1);
  const original=existing?b(0xd0,0x30,0x20,0x03,0x29,0x02,0x47):b(0xd0,0x30,0x02,0x47);
  const shift=code.length-original.length;
  assert.deepEqual(code.subarray(shift),original);
  assert.equal(handlers.length,existing?3:2);
  if(existing) assert.deepEqual(handlers[0],{from:shift,to:shift+4,target:shift+4,type:0,name:0});
  const [cleanup,logging]=handlers.slice(-2);
  assert.deepEqual(code.subarray(cleanup.from,cleanup.to),b(0x60,7,0xd0,0x66,2,0x4f,8,1));
  assert.equal(cleanup.target,cleanup.to+5);
  assert.equal(logging.from,cleanup.target+3);
  assert.equal(logging.target,shift-1);
  assert.equal(code[logging.target],0x29);
  assert.ok(blocks[2].data.includes('EasyLauncher:effect-cleanup-failed'));
  for(const entry of [cleanup,logging]){
    assert.deepEqual(code.subarray(entry.to,entry.to+2),b(0x1d,0x10));
    assert.equal(entry.to+5+code.readIntLE(entry.to+2,3),shift);
  }
  assert.deepEqual(methods.get(2).code,b(0xd0,0x30,0x02,0x47));
  assert.equal(patchBattleViews(header,result.body,true,()=>library),null);
});
