'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
test('manual Flash panel isolates tabs, filters and ignores a late refresh after close',async()=>{
 class Node {
  constructor(){this.hidden=true;this.children=[];}
  set textContent(value){this.value=value;this.children=[];}
  get textContent(){return (this.value||'')+this.children.map(c=>c.textContent).join('');}
  get childElementCount(){return this.children.length;}
  appendChild(node){this.children.push(node);}
  focus(){this.focused=true;}
  setAttribute(){}
 }
 const nodes={},pending=[];
 const document={getElementById:id=>nodes[id]=new Node(),createElement:()=>new Node()};
 const window={easyIPC:{invoke(channel){
  assert.equal(channel,'flash-status');
  return new Promise(resolve=>pending.push(resolve));
 }}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../app/src/renderer/flash-panel'),'utf8'),{window,document});
 assert.equal(pending.length,0);
 const open=nodes.flashToggle.onclick();
 const snapshot={flashTabs:[{tab:1,monitor:'ready',gameLoading:[{event:'loadSlow'},{event:'loadTimeout'}],transferRecovery:[],resourceAdapters:{
  A:{status:'loaded'},B:{status:'unsupported',originalContinued:true}}},
  {tab:2,closed:true,monitor:'failed',transferRecovery:[],resourceAdapters:{C:{status:'failed',reason:'timeout'}}}]};
 pending.shift()(snapshot);
 await open;
 assert.match(nodes.flashSummary.textContent,/等待角色加载 → 角色加载超时/);
 assert.match(nodes.flashRows.textContent,/已加载A/);
 nodes.flashProblems.checked=true;
 nodes.flashProblems.onchange();
 assert.doesNotMatch(nodes.flashRows.textContent,/已加载/);
 assert.match(nodes.flashRows.textContent,/未适配B已放行原版/);
 nodes.flashTabs.children[0].onclick();
 assert.ok(nodes.flashTabs.children[0].focused);
 assert.match(nodes.flashRows.textContent,/加载失败C处理超时/);
 const late=nodes.flashRefresh.onclick();
 nodes.flashToggle.onclick();
 pending.shift()(snapshot);
 await late;
 assert.equal(nodes.flashRows.textContent,'');
});
