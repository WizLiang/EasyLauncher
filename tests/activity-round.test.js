'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {oneRound,inspect,ActivityRounds}=require('../app/src/main/activity-round');
const recorder=require('../app/src/main/operation-recorder');
const idle={scene:42,contextId:9,battling:false,fighting:false};
const battle={...idle,battling:true,fighting:true,type:21};
function simulation(change={}){
 let time=0;
 const replayed=[];
 const options={enter:idle,leave:battle,valid:()=>true,now:()=>time,
  sleep:async n=>{time+=n;},read:async()=>time>=1000?battle:idle,
  replay:async(tap,check)=>{check();replayed.push([tap,time]);},...change};
 return {run:()=>oneRound(options),replayed,now:options.now};
}
test('one user gesture per phase; timer begins after both battle flags',async()=>{
 const s=simulation();
 await s.run();
 assert.deepEqual(s.replayed,[[idle,0],[battle,4000]]);
 const native=simulation({enter:null});
 await native.run();
 assert.deepEqual(native.replayed,[[battle,4000]]);
});
test('no repeat, retreat or reward when context is lost, battle ends or entry stalls',async()=>{
 for(const bad of [{scene:11},{contextId:10},{type:22}]){
  const s=simulation({read:async()=>s.now()===0?idle:{...battle,...bad}});
  await assert.rejects(s.run());assert.equal(s.replayed.length,1);
 }
 const lost=simulation({valid:()=>lost.now()<4000});
 await assert.rejects(lost.run());assert.equal(lost.replayed.length,1);
 const ended=simulation({read:async()=>ended.now()>0&&ended.now()<3000?battle:idle});
 assert.match(await ended.run(),/已结束/);assert.equal(ended.replayed.length,1);
 const timeout=simulation({read:async()=>idle});
 await assert.rejects(timeout.run(),/超时/);assert.equal(timeout.replayed.length,1);
 const busy=simulation({read:async()=>battle});
 await assert.rejects(busy.run());assert.equal(busy.replayed.length,0);
});
function mock(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'el-activity-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'taps.json');
 const guest=new EventEmitter();
 const api=guest.debugger=new EventEmitter();
 const sent=[];
 const flags={...idle};
 const movie={easyBossActivity:()=>'inside:42',easySealedNinja:()=>JSON.stringify({...flags,status:'ok',moving:false,village:false}),
  easyBattleReplay:()=>JSON.stringify({...flags,status:'ok',replay:false})};
 api.sendCommand=async(method,args)=>{
  if(method==='Runtime.evaluate'&&args.returnByValue){
   const value=vm.runInNewContext(args.expression,{document:{querySelectorAll:()=>[movie]}});
   return {result:{value}};
  }
  if(method==='Page.getFrameTree')return {frameTree:{frame:{url:'https://huoying.qq.com/'}}};
  if(method==='Page.createIsolatedWorld')return {executionContextId:12};
  if(method==='Input.dispatchMouseEvent')sent.push(args.type);
  return {};
 };
 guest.isDestroyed=()=>false;
 guest.executeJavaScript=async()=>({width:1200,height:800});
 guest.getZoomFactor=()=>1;
 const service=recorder(dir,()=>true,()=>{});
 const controller={readyContexts:new Set([9]),api};
 const runner=new ActivityRounds(file);
 const args={controller,binding:{key:'example'},guest,service,valid:()=>true,kind:'beast'};
 const learn=async (action,before=()=>{})=>runner.run({...args,action,notify:()=>{
  before();
  for(const kind of ['down','up'])api.emit('message',{},'Runtime.bindingCalled',
   {name:'easyLauncherRecordMouse',executionContextId:12,payload:JSON.stringify({kind,x:.5,y:.6,dx:0,dy:0})});
 }});
 return {args,runner,learn,flags,sent,file,dir,movie};
}
test('beast can use a legacy map and retreat, then the native reward, from a background tab',async t=>{
 const {args,runner,flags,movie,sent}=mock(t);
 let view='map1';
 const commands=[],messages=[];
 movie.easyBossActivity=(kind,action)=>{
  assert.equal(kind,'beast');
  if(action==='state')return 'inside:42';
  if(action==='inspect:42')return view==='reward'?'native:reward:':view==='map0'?'map0':'unavailable';
  if(action==='controls'){
   if(view==='reward')return 'covered';
   return view==='map0'?'map0':'flash-click-'+view;
  }
  if(action==='return-state:42')return 'village';
  commands.push(action);
  if(action==='leave:42'){assert.equal(view,'map0');return 'sent';}
  if(view==='reward'){
   assert.equal(action,'activate:42:reward');
   view='map0';
  }else{
   assert.equal(action,'press-'+view+'-click:42');
   view={map1:'fight',fight:'confirm',confirm:'reward'}[view];
   Object.assign(flags,view==='reward'?idle:battle);
  }
  return 'sent';
 };
 const result=await runner.run({...args,action:'auto',backgroundFlash:true,focused:()=>false,notify:m=>messages.push(m)});
 assert.match(result,/剩余攻击次数为 0/);
 assert.deepEqual(commands,['press-map1-click:42','press-fight-click:42','press-confirm-click:42','activate:42:reward','leave:42']);
 assert.match(result,/已返回木叶村/);
 assert.deepEqual(sent,[]);
 assert.equal(messages.filter(m=>m.includes('核对剩余攻击次数')).length,1);
 assert.equal(runner.jobs.size,0);
});
test('recorded taps are isolated by activity, role, dimensions and scene',async t=>{
 const {args,runner,learn,flags,sent,file,dir}=mock(t);
 await learn('enter');Object.assign(flags,battle);await learn('leave');
 assert.ok(fs.existsSync(file));assert.equal(fs.existsSync(path.join(dir,'operations.json')),false);
 Object.assign(flags,idle);
 const run=options=>runner.run({...args,action:'once',notify(){},...options});
 await assert.rejects(run({kind:'fox'}),/录制/);
 await assert.rejects(run({binding:{key:'other'}}),/录制/);
 flags.scene=15;await assert.rejects(run(),/地图/);flags.scene=42;
 args.guest.getZoomFactor=()=>2;await assert.rejects(run(),/缩放/);
 assert.deepEqual(sent,[]);
 args.guest.getZoomFactor=()=>1;
 const pending=run();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(sent,['mousePressed','mouseReleased']);
 args.guest.emit('did-start-navigation');
 await assert.rejects(pending,/停止/);
 assert.equal(runner.jobs.size,0);
 assert.equal(args.guest.listenerCount('destroyed'),0);
 assert.equal(args.service.state(args.guest).mode,'idle');
});
test('ignore replays and ambiguous Flash contexts',async t=>{
 const {args,movie}=mock(t);
 args.controller.readyContexts.add(10);
 await assert.rejects(inspect(args.controller),/唯一/);
 args.controller.readyContexts.delete(10);
 movie.easyBattleReplay=()=>JSON.stringify({status:'ok',replay:true});
 await assert.rejects(inspect(args.controller),/无法确认/);
});

test('real recorder on a fake guest replays exactly two gestures, with at least three seconds between',async t=>{
 const {args,runner,learn,flags,sent,file}=mock(t);
 await learn('enter');Object.assign(flags,battle);await learn('leave');
 Object.assign(flags,idle);
 const marks=[];
 const api=args.guest.debugger,send=api.sendCommand;
 api.sendCommand=async(method,params)=>{
  if(method==='Input.dispatchMouseEvent'&&params.type==='mousePressed'){
   marks.push(performance.now());
   Object.assign(flags,battle);
  }
  return send(method,params);
 };
 const restored=new ActivityRounds(file);
 await restored.run({...args,action:'once',notify(){}});
 assert.deepEqual(sent,['mousePressed','mouseReleased','mousePressed','mouseReleased']);
 assert.ok(marks[1]-marks[0]>=3000);
 assert.equal(restored.jobs.size,0);
});

test('same-map approach waits through position changes before starting the timer',async()=>{
 const s=simulation({read:async()=>s.now()<5500?{...idle,x:s.now(),moving:false}:battle});
 await s.run();
 assert.deepEqual(s.replayed,[[idle,0],[battle,8500]]);
});
test('a different destination map is not ordinary walking',async t=>{
 const {args,movie}=mock(t);
 movie.easySealedNinja=()=>JSON.stringify({...idle,status:'ok',moving:true,village:false});
 await assert.rejects(inspect(args.controller),/无法确认/);
});
test('recording rejects stale scene, battle type and post-battle clicks before saving',async t=>{
 const {learn,flags,file}=mock(t);
 for(const changed of [idle,{type:2},{scene:43}]){
  Object.assign(flags,battle);
  await assert.rejects(learn('leave',()=>Object.assign(flags,changed)),/录制期间/);
  assert.equal(fs.existsSync(file),false);
 }
});
test('waiting capture cancels on battle end even without a click',async t=>{
 const {args,runner,flags,file}=mock(t);
 Object.assign(flags,battle);
 await assert.rejects(runner.run({...args,action:'leave',notify:()=>Object.assign(flags,idle)}),/录制期间/);
 assert.equal(args.service.state(args.guest).mode,'idle');
 assert.equal(fs.existsSync(file),false);
});
test('resize or zoom during capture cannot replace an earlier tap',async t=>{
 for(const change of [{width:1600},{height:900},{zoom:1.25}]){
  const {args,learn,file}=mock(t);
  await learn('enter');
  const before=fs.readFileSync(file,'utf8');
  await assert.rejects(learn('enter',()=>{
   args.guest.executeJavaScript=async()=>({width:1200,height:800,...change});
   args.guest.getZoomFactor=()=>change.zoom||1;
  }),/尺寸或缩放/);
  assert.equal(fs.readFileSync(file,'utf8'),before);
  assert.equal(args.service.state(args.guest).mode,'idle');
 }
});

test('automatic beast on a 3:2 viewport needs no screenshots or recorded taps',async t=>{
 const {args,runner,sent,file,movie}=mock(t);
 movie.easyBossActivity=(_,action)=>action==='controls'?'map0':'inside:42';
 assert.match(await runner.run({...args,action:'auto',notify(){}}),/为 0/);
 assert.equal(fs.existsSync(file),false);
 assert.deepEqual(sent,[]);
 assert.equal(runner.jobs.size,0);
});

test('fox requires explicit retreat and positive activity identity before touching a battle',async t=>{
 const {args,runner,movie,flags}=mock(t);
 t.mock.method(Date,'now',()=>Date.parse('2026-12-17T12:21:00Z'));
 Object.assign(flags,battle,{type:9999});
 const clicks=[];
 args.guest.sendInputEvent=e=>clicks.push(e);
 args.guest.executeJavaScript=async()=>({width:1440,height:810});
 const run=retreat=>runner.run({...args,action:'auto',kind:'fox',retreat,notify(){}});
 movie.easyBossActivity=()=>'busy';
 assert.match(await run(true),/已跳过/);
 movie.easyBossActivity=()=>'inside:42';
 assert.match(await run(false),/不会自动撤退/);
 movie.easyBossActivity=()=>'inside:43';
 await assert.rejects(run(true),/未确认活动地图/);
 assert.deepEqual(clicks,[]);
});

test('beast ignores subframe navigation but still stops on main frame navigation',async t=>{
 const {args,runner}=mock(t);
 const pending=runner.run({...args,action:'auto',focused:()=>false});
 args.guest.emit('did-start-navigation',{},'about:blank',false,false);
 args.guest.emit('did-start-navigation',{},'about:blank',false,true);
 await assert.rejects(pending,/游戏页面正在跳转/);
 assert.equal(args.guest.listenerCount('did-start-navigation'),0);
});
test('transient focus loss waits for the selected beast tab and does not send input',async t=>{
 const {args,runner,movie}=mock(t);
 let active=false,waited=false;
 movie.easyBossActivity=(_,action)=>{
  assert.ok(active);
  return action==='controls'?'map0':'inside:42';
 };
 args.guest.sendInputEvent=()=>assert.fail('unexpected click');
 const result=await runner.run({...args,action:'auto',focused:()=>active,notify:msg=>{
  if(msg.includes('前台')){
   waited=true;
   args.guest.emit('did-start-navigation',{},'about:blank',false,false);
   setTimeout(()=>{active=true;},20);
  }
 }});
 assert.ok(waited);
 assert.match(result,/剩余攻击次数为 0/);
});
test('beast uses the movie offset, stage scale and Electron zoom on a 3:2 viewport',async t=>{
 const {args,runner,movie}=mock(t);
 movie.easyBossActivity=(_,action)=>action==='controls'?'map1:400:120:2000:1400':'inside:42';
 movie.getBoundingClientRect=()=>({left:80,top:50,width:1000,height:700});
 const document={querySelectorAll:()=>[movie],elementFromPoint:()=>movie};
 const window={innerWidth:1200,innerHeight:800,document};
 window.top=window;
 args.controller.api.sendCommand=async(_,params)=>({result:{value:vm.runInNewContext(params.expression,{document,window})}});
 args.guest.getZoomFactor=()=>1.25;
 const clicks=[];
 args.guest.sendInputEvent=e=>{clicks.push(e);if(e.type==='mouseUp')runner.cancel(args.guest);};
 await assert.rejects(runner.run({...args,action:'auto',notify(){}}),/停止/);
 assert.deepEqual(clicks,['mouseDown','mouseUp'].map(type=>({type,x:350,y:138,button:'left',clickCount:1})));
});

test('background beast capture checks Flash without focus or pointer input',async t=>{
 const {args,runner,movie}=mock(t);
 movie.easyBossActivity=(_,action)=>action==='state'?'inside:42':'map0';
 args.guest.sendInputEvent=()=>assert.fail('background mouse input');
 const result=await runner.run({...args,action:'auto',backgroundFlash:true,focused:()=>false,notify(){}});
 assert.match(result,/剩余攻击次数为 0/);
});
test('background auto fallback dispatches only the verified original movie control',async t=>{
 const {args,runner,movie}=mock(t);
 const sent=[];
 args.guest.sendInputEvent=()=>assert.fail('background mouse input');
 movie.easyBossActivity=(_,action)=>{
  if(action==='controls')return 'flash-click-map1';
  if(action.startsWith('press-')){sent.push(action);runner.cancel(args.guest);return 'sent';}
  return 'inside:42';
 };
 await assert.rejects(runner.run({...args,action:'auto',backgroundFlash:true,focused:()=>false,notify(){}}),/停止/);
 assert.deepEqual(sent,['press-map1-click:42']);
});
