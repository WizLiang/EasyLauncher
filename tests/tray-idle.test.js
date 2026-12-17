'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {EventEmitter}=require('node:events');

function fixture(wine=true){
 const tray=new EventEmitter(),ipcMain=new EventEmitter(),windows=[],timers=new Set(),actions=[];
 function schedule(cb,ms){
  const timer={cb,ms,unref(){}};
  timers.add(timer);
  return timer;
 }
 class Panel extends EventEmitter{
  constructor(options){
   super();windows.push(this);
   this.visible=options.show!==false;
   this.webContents=Object.assign(new EventEmitter(),{
    isDestroyed:()=>!!this.dead,send(){},invalidate(){},isLoading:()=>false
   });
  }
  setMenu(){}
  setPosition(){}
  loadFile(){}
  moveTop(){}
  focus(){}
  show(){this.showCount=(this.showCount||0)+1;this.visible=true;}
  hide(){this.visible=false;}
  isVisible(){return this.visible;}
  isDestroyed(){return !!this.dead;}
  destroy(){assert.ok(!this.dead);this.dead=true;this.visible=false;this.emit('closed');}
 }
 const context={module:{},__dirname,setTimeout:schedule,clearTimeout:t=>timers.delete(t),
  require:name=>name==='electron'?{BrowserWindow:Panel,ipcMain}:name==='./wine-compat'?{runningInWine:wine}:require(name)};
 vm.runInNewContext(fs.readFileSync(require.resolve('../app/src/main/tray-menu'),'utf8'),context);
 tray.getBounds=()=>({x:4,y:5,width:20,height:20});
 const screen={getCursorScreenPoint:()=>({x:1,y:1}),getDisplayNearestPoint:()=>({workArea:{x:0,y:40,width:1000,height:800}})};
 const menu=context.module.exports({tray,screen,colors:()=>({}),openLauncher:()=>{actions.push('home');},quit:()=>actions.push('quit')});
 function open(ready=true){
  const before=windows.length;
  tray.emit('right-click');
  const panel=windows[windows.length-1];
  if(ready&&windows.length!==before)panel.webContents.emit('did-finish-load');
  return panel;
 }
 function idle(){
  assert.equal(timers.size,1);
  const timer=[...timers][0];timers.delete(timer);
  assert.equal(timer.ms,30000);timer.cb();
 }
 return {open,idle,menu,timers,tray,actions,dispatch:(p,value)=>ipcMain.emit('tray-menu-action',{sender:p.webContents},value)};
}

test('an idle tray menu releases its renderer; fast reopens reuse it and cancel disposal',()=>{
 for(const wine of [false,true]){
  const {open,idle,menu,timers,dispatch,actions}=fixture(wine);
  const first=open();
  assert.ok(first.isVisible());
  first.emit('blur');
  assert.equal(timers.size,1);
  assert.equal(first.isVisible(),false);
  assert.equal(open(),first);
  assert.ok(first.isVisible());
  assert.equal(timers.size,0);
  dispatch(first,'hide');idle();
  assert.ok(first.isDestroyed());
  const next=open();
  assert.notEqual(first,next);
  assert.ok(next.isVisible());
  dispatch(first,'quit');
  assert.deepEqual(actions,[]);
  dispatch(next,'open');
  assert.deepEqual(actions,['home']);
  menu.destroy();
  assert.equal(timers.size,0);
  assert.ok(next.isDestroyed());
 }
});

test('repeated hides and a tray click keep the original idle deadline',()=>{
 const {open,idle,menu,timers,tray}=fixture();
 const panel=open();
 panel.emit('blur');
 const [original]=timers;
 menu.hide();
 tray.emit('click');
 assert.ok(timers.has(original));
 idle();
 assert.equal(panel.isDestroyed(),true);
 menu.destroy();
});

test('hiding during initial load must not reopen a stale tray or affect the next one',()=>{
 const {open,idle,menu,timers,tray}=fixture();
 const first=open(false);
 tray.emit('click');
 first.webContents.emit('did-finish-load');
 assert.equal(first.isVisible(),false);
 idle();
 const second=open(false);
 menu.hide();idle();
 const third=open();
 assert.equal(third.showCount,1);
 second.webContents.emit('did-finish-load');
 second.emit('blur');
 assert.equal(third.showCount,1);
 assert.ok(third.isVisible());
 assert.equal(timers.size,0);
 menu.destroy();
 assert.equal(tray.listenerCount('right-click'),0);
});
