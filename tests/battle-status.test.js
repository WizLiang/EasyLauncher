'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {activityClasses}=require('../app/src/main/activity-classes');
const {adapter,upgradePanel}=require('../app/src/main/battle-status-view');
const {createCatalog,valid}=require('../app/src/main/battle-status-catalog');

const parse=bytes=>activityClasses(bytes,new Set(['.EasyBattleUnitDetails']));
function fixture(method='conditions',arg='Array') {
  // Synthetic class with one static display method, no game code.
  const strings=['','EasyBattleUnitDetails',method,'String',arg];
  const b=(...items)=>Buffer.from(items);
  return Buffer.concat([
    b(0,0,0,0,0,16,0,46,0,1,1,1,strings.length+1),
    ...strings.map(s=>Buffer.concat([b(s.length),Buffer.from(s)])),
    b(2,22,1,1,5),...strings.slice(1).map((_,i)=>b(7,1,i+2)),
    b(2,0,0,0,0, 1,3,4,0,0),
    b(0,1,1,0,0,0,0,0, 0,1,2,1,0,1, 0,2),
    b(0,1,1,0,1,3,0xd0,0x30,0x47,0,0),
    b(1,1,2,0,1,4,0xd0,0x30,0x20,0x48,0,0)
  ]);
}
function folder(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'easy-status-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}

test('the display adapter is built from the current source and needs no input or network access',()=>{
  const artifact=require('../app/src/main/battlestatus-adapter.json');
  const source=fs.readFileSync(path.resolve(__dirname,'../scripts/activity/EasyBattleStatus.hx'));
  assert.equal(artifact.source,createHash('sha256').update(source).digest('hex'));
  assert.ok(activityClasses(adapter,new Set(['.EasyBattleStatus'])).classes.has('.EasyBattleStatus'));
  for(const name of ['group','buffId','id','buffIdValue','layer','layers','overlay','Dictionary'])assert.ok(adapter.includes(name));
  for(const name of ['ExternalInterface','URLLoader','sendCommand','dispatchEvent','MouseEvent'])assert.ok(!adapter.includes(name));
});

test('only the private display input is replaced, and only for the expected signature',()=>{
  const original=fixture();
  const panel=parse(upgradePanel(original,null));
  const body=panel.conditions;
  const code=body.code;
  assert.equal(body.stack,2);
  assert.equal(body.locals,2);
  assert.deepEqual([...code],[0xd0,0x30,0x60,5,0xd1,0x46,6,1,0xd5,0x20,0x48]);
  assert.equal(panel.names[5].name,'EasyBattleStatus');
  assert.equal(panel.names[5].ns.name,'');
  assert.equal(panel.names[6].name,'group');
  assert.deepEqual(panel.methods.get(0).code,parse(original).methods.get(0).code);
  assert.equal(upgradePanel(fixture('statusLines'),null),null);
  assert.equal(upgradePanel(fixture('conditions','Object'),null),null);
  assert.deepEqual(upgradePanel(original,Buffer.from('bad')),upgradePanel(original,null));
});

test('missing, replaced and truncated catalog sources leave the local file intact',t=>{
  const root=folder(t), logs=[];
  const file=path.join(root,'battle-status-catalog.json');
  assert.equal(createCatalog(root,m=>logs.push(m)).get(),null);
  assert.equal(logs.length,0);
  fs.writeFileSync(file,Buffer.alloc(146690));
  const catalog=createCatalog(root,m=>logs.push(m));
  assert.equal(catalog.get(),null);
  assert.equal(catalog.get(),null);
  assert.equal(logs.length,1);
  assert.ok(!logs[0].includes(root));
  const json=path.join(root,'invalid.json');
  fs.writeFileSync(json,Buffer.alloc(155364));
  const archive=path.join(root,'app.asar');
  fs.mkdirSync(path.join(archive,'src','flash'),{recursive:true});
  fs.writeFileSync(path.join(archive,'src','flash','battle-unit-details.abc'),Buffer.alloc(156882));
  for(const source of [file,archive,json,path.join(root,'missing.json')])assert.throws(()=>catalog.install(source));
  assert.deepEqual(fs.readFileSync(file),Buffer.alloc(146690));
  assert.equal(valid(Buffer.alloc(146690)),false);
});

// Optional end-to-end import, using only the tester's private local fixtures.
if(process.env.BATTLE_MOVIE && process.env.BATTLE_RESOURCES && process.env.BATTLE_STATUS_SOURCE) {
  test('verified status data refreshes the cached panel without changing game or cleanup code',t=>{
    const assets=require('../app/src/main/flash-assets');
    const {setStatusCatalog,patchBattleUnitDetails}=require('../app/src/main/battle-unit-details-swf');
    const {readActivityCode}=require('../app/src/main/activity-code-swf');
    assets.configure(process.env.BATTLE_RESOURCES,()=>{},null);
    const input=fs.readFileSync(process.env.BATTLE_MOVIE);
    const root=folder(t);
    const catalog=createCatalog(root,assert.fail);
    setStatusCatalog(catalog);
    t.after(()=>setStatusCatalog(null));
    const original=readActivityCode(patchBattleUnitDetails(input,true)).code;
    catalog.install(process.env.BATTLE_STATUS_SOURCE);
    const bytes=catalog.get();
    assert.ok(valid(bytes));
    const data=Object.values(JSON.parse(bytes.toString('utf8')));
    assert.equal(data.length,1734);
    assert.equal(data.filter(s=>s[3]).length,1490);
    assert.deepEqual(createCatalog(root,assert.fail).get(),bytes);
    assert.throws(()=>catalog.install(path.join(root,'unsupported.json')));
    assert.equal(catalog.get(),bytes);
    const upgraded=readActivityCode(patchBattleUnitDetails(input,true)).code;
    assert.equal(upgraded.length,original.length);
    for(let i=0;i<original.length;i++) {
      if(i!==1)assert.deepEqual(upgraded[i].data,original[i].data);
    }
    assert.ok(!original[1].data.includes(bytes));
    assert.ok(upgraded[1].data.includes(bytes));
    assert.deepEqual(parse(upgraded[1].data).conditions.code,parse(original[1].data).conditions.code);
    setStatusCatalog({get:()=>assert.fail('disabled panel read status data')});
    const cleanup=patchBattleUnitDetails(input,false);
    assert.ok(cleanup);
    assert.ok(!readActivityCode(cleanup).body.includes('EasyBattleStatus'));
  });
}
