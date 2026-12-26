'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {execFileSync,spawnSync}=require('node:child_process');
const {activityClasses}=require('../app/src/main/activity-classes');
const {readActivityCode,patchActivityViews}=require('../app/src/main/activity-code-swf');
const {jigsawOwner,jigsawItem,jigsawBindings}=require('../app/src/main/jigsaw-view');
const {combineActivityFallbacks}=require('../app/src/main/visibility-resource');
const {tag}=require('../app/src/main/visibility-swf');
const owners=new Set([jigsawOwner,jigsawItem]);

test('the opt-in puzzle helper matches its Haxe source and only drives panel controls',()=>{
  const {defaults}=require('../app/src/main/settings');
  assert.equal(defaults.autoNinjaJigsaw,false);
  const source=fs.readFileSync(require.resolve('../scripts/activity/EasyJigsaw.hx'),'utf8').replace(/\r\n/g,'\n');
  const compiled=require('../app/src/main/jigsaw-adapter.json');
  assert.equal(createHash('sha256').update(source).digest('hex'),compiled.source);
  const bytes=Buffer.from(compiled.abc,'base64');
  assert.equal(bytes.readUInt32LE(0),0x002e0010);
  for (const name of ['一键完成','easyJigsaw','gameBtn','recieveBtn','dispatchEvent'])assert.ok(bytes.includes(name));
  for (const name of ['ExternalInterface','NinjaJigsawRecieveCommand','URLLoader','sendCommand'])assert.ok(!bytes.includes(name));
});

test('Flash never casts native puzzle items or query results to Array',()=>{
  // The interpreter accepts ordinary arrays. AVM2 throws #1034 for both
  // Vector.<NinjaJigsawItem> and Vector.<NinjaJigsawActivityInfo>.
  const abc=Buffer.from(require('../app/src/main/jigsaw-adapter.json').abc,'base64');
  const {names}=activityClasses(Buffer.concat([Buffer.alloc(5),abc]),new Set(['.EasyJigsaw']));
  function operand(name){
    let id=names.findIndex(n=>n?.name===name);
    assert.ok(id>0,name);
    const bytes=[];
    while(id>=128){bytes.push((id&127)|128);id>>>=7;}
    return [...bytes,id];
  }
  const cast=Buffer.from([0x80,...operand('Array')]); // coerce Array
  for(const name of ['items','list']){
    const read=Buffer.from([0x66,...operand(name)]); // getproperty
    let offset=abc.indexOf(read);
    assert.ok(offset>=0,name);
    while(offset>=0){
      let end=offset+read.length;
      while(abc[end]===0x82)end++; // optional coerce_a
      assert.notDeepEqual(abc.subarray(end,end+cast.length),cast,name);
      offset=abc.indexOf(read,end);
    }
  }
});

test('the three puzzle difficulties progress only after the requested state changes',t=>{
  if(spawnSync('haxe',['--version']).error?.code==='ENOENT')return t.skip('requires Haxe');
  execFileSync('haxe',['-cp','scripts/activity','-main','JigsawTest','--interp']);
});

// A synthetic loop over the three native controls, with independent
// labels so short and long pool indices exercise the same validation.
function assignment(k,subscript,query,changed=''){
  const loop=[0x09,0xd0,0x66,k('_items'),0xd3,0x66,subscript,
    0xd0,0x66,k('_data'),0x66,k('list'),changed==='index'?0xd2:0xd3,0x66,subscript,
    0x61,k('data'),0xc2,3];
  const condition=[0xd3,0xd0,0x66,k('_items'),0x66,k('length')];
  const back=-(loop.length+condition.length+4);
  return [0xd1,0x66,k('currentTarget'),0x60,k(query),0x87,0x80,k(query),0xd6,
    0xd2,0x66,k('ecode'),0x24,0,0x13,1,0,0,0x47,
    0xd0,0xd2,0x68,k('_data'),0x24,0,0xd7,0x10,loop.length,0,0,
    ...loop,...condition,0x15,(back+(changed==='branch'?1:0))&255,255,255];
}

// A minimal two-class UI with synthetic indices. No game resources or logic.
function fixture({time='time',query='NinjaJigsawQueryCommand',play='startGameHandler',tail=4,locals=6,shift=0,changed=''}={}) {
  const b=(...items)=>Buffer.from(items.flat());
  const pkg=jigsawOwner.slice(0,jigsawOwner.lastIndexOf('.'));
  const namespaces=['',pkg,'cfgData.dataStruct','miniGame.cmds',pkg.split('.activitys')[0]];
  const keys=[...Array.from({length:shift},(_,i)=>'unused'+i),'NinjaJigsawActivityView','NinjaJigsawItem','_view','MovieClip','_items','Vector',
    '_data',query,'NinjaJigsawItemUI','NinjaJigsawActivityInfo','reload','queryCompleteHandler','recieveCompleteHandler',
    play,'dispose','recieveRewadsHandler','clickHandler','void','Event','MouseEvent','CommandEvent','currentTarget',
    'data','limit','Object','ActivityJigsawCFG','Const','NINJA_JIGSAW','StartupMiniGameCommand','difficulty','call','render',
    'ecode','list','length'];
  const names=[...namespaces,...keys,time];
  const k=name=>keys.indexOf(name)+1;
  const ns=name=>name.startsWith('Ninja')?2:name==='ActivityJigsawCFG'?3:name==='StartupMiniGameCommand'?4:name==='Const'?5:1;
  const slot=(key,type)=>[k(key),0,0,typeof type==='number'?type:k(type),0];
  const fn=(name,id)=>[k(name),1,0,id];
  const header=(name,n)=>[k(name),0,0,0,0,n];
  const method=arg=>arg?[1,k('void'),k(arg),0,0]:[0,k('void'),0,0];
  function body(id,n,code=[]){
    const ops=[0xd0,0x30,...code,0x47];
    return b(id,6,n,0,1,ops.length,ops,0,0);
  }
  const item=k('NinjaJigsawItem'),cmd=k('StartupMiniGameCommand');
  return Buffer.concat([
    b(0,0,0,0,0,16,0,46,0,1,1,1,names.length+1),
    ...names.map(name=>Buffer.concat([b(name.length),Buffer.from(name)])),
    b(namespaces.length+1,...namespaces.map((_,i)=>[22,i+1]),2,1,1,keys.length+3),
    ...keys.map((name,i)=>b(7,ns(name),i+namespaces.length+1)),b(29,k('Vector'),1,item,27,1),
    b(8,method(),method('CommandEvent'),method('CommandEvent'),method('Event'),method(),method('Event'),method('MouseEvent'),method()),
    b(0,2,header('NinjaJigsawActivityView',9),slot('_view','MovieClip'),slot('_data',query),slot('_items',keys.length+1),
      fn('reload',0),fn('queryCompleteHandler',1),fn('recieveCompleteHandler',2),fn(play,3),fn('dispose',4),fn('recieveRewadsHandler',5),
      header('NinjaJigsawItem',4),slot('_view','NinjaJigsawItemUI'),slot('_data','NinjaJigsawActivityInfo'),fn('clickHandler',6),fn('render',7),
      0,0,0,0,0,8),
    body(0,2,[0x5d,k(query),0x4a,k(query),0,0x80,k(query),0xd5]),
    body(1,4,assignment(k,keys.length+2,query,changed)),body(2,2,[0x47]),
    body(3,locals,[0x20,0x80,k('ActivityJigsawCFG'),0x63,5,0xd1,0x66,k('currentTarget'),0x60,item,0x87,0x80,item,0xd6,
      0x2c,names.length,0xd2,0x66,k('data'),0x66,k('limit'),0x55,1,0x80,k('Object'),0xd7,
      0x5d,cmd,0x60,k('Const'),0x66,k('NINJA_JIGSAW'),0xd0,0x66,k('reload'),0xd3,0xd2,0x66,k('data'),
      0x66,k('difficulty'),0x4a,cmd,tail,0x4f,k('call'),0]),
    body(4,1),body(5,2),body(6,2),body(7,1)
  ]);
}
function movie(data){
  const body=Buffer.concat([Buffer.alloc(5),tag(82,data),Buffer.alloc(2)]);
  const header=Buffer.from('FWS\x0b\0\0\0\0','binary');
  header.writeUInt32LE(body.length+8,4);
  return Buffer.concat([header,body]);
}

test('jigsaw works without Damo and keeps the original query, launch, claim and manual handlers',()=>{
  // With shift 62 the 'call' index is 0x5d, also the launch opcode.
  for (const shift of [0,11,62,63]){
    const src=fixture({shift}),input=movie(src);
    const original=activityClasses(src,owners);
    const hooks=jigsawBindings(original);
    assert.deepEqual(hooks.map(h=>h.action),['bind','reply','reward','prepare','close']);
    assert.equal(hooks.find(h=>h.action==='reply').before,false);
    const actual=combineActivityFallbacks(input,'j',readActivityCode(input),key=>assert.equal(key,'j'));
    const blocks=readActivityCode(actual).code;
    assert.equal(blocks.length,2);
    assert.deepEqual(blocks[0].data,Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.jigsaw\0'),
      Buffer.from(require('../app/src/main/jigsaw-adapter.json').abc,'base64')]));
    const updated=activityClasses(blocks[1].data,owners);
    for(const [id,before] of original.methods){
      const after=updated.methods.get(id);
      const hook=hooks.find(h=>h.body===before);
      if(!hook){assert.deepEqual(before.code,after.code);continue;}
      const split=hook.afterInit??(hook.before?2:before.code.length-1);
      assert.ok(after.code.length>before.code.length);
      assert.ok(after.stack>=hook.fields.length+1);
      assert.deepEqual(after.code.subarray(0,split),before.code.subarray(0,split));
      assert.deepEqual(after.code.subarray(split+after.code.length-before.code.length),before.code.subarray(split));
    }
    assert.equal(patchActivityViews(actual,'j'),null);
    assert.equal(patchActivityViews(input,'dw'),null);
  }
});

test('rejects unknown fields, launch arguments and partial puzzle panels',()=>{
  for(const options of [{time:'timer'},{play:'startNewGame'},{query:'NewQuery'},{tail:3},{locals:4},
    {changed:'index'},{changed:'branch'}]){
    assert.equal(patchActivityViews(movie(fixture(options)),'j'),null);
  }
});

test('a legacy training fallback cannot replace a working jigsaw panel',()=>{
  const patches={patchActivityWithJigsaw:()=>null,patchWeaponTraining:()=> 'training',
    patchActivityViews:(base,keys)=>base==='source' && keys.includes('j')?{bytes:'puzzle',applied:'j'}:null};
  assert.equal(combineActivityFallbacks('source','jw',null,key=>assert.equal(key,'j'),patches),'puzzle');
});
