'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {adapter,enterBoss,foxDelay,captureBlocker}=require('../app/src/main/boss-entry');

test('only a current guild booking or an existing capture scene admits the job',async()=>{
 for(const [state,reason] of [['open',/未确认/],['closed',/未开启/],['ended',/已结束/],
  ['planned',/没到开场/],['missing',/未确认/],['unknown',/未确认/],['busy',/空闲/],
  ['inside:0',/未确认/],['booked',/^$/],['inside:71',/^$/]]){
  const calls=[];
  assert.match(await captureBlocker(async action=>{calls.push(action);return state;},assert.fail),reason);
  assert.deepEqual(calls,['booking']);
 }
});
test('one booking request, bounded read-only polling, never dispatch or retry on timeout',async()=>{
 for(const reply of ['booked','closed','pending']){
  const calls=[];
  const result=await captureBlocker(async action=>{
   calls.push(action);
   return action==='booking'?'pending':reply;
  },async()=>{});
  assert.equal(!result,reply==='booked');
  assert.deepEqual(calls,['booking',...Array(reply==='pending'?22:1).fill('booking-result')]);
 }
});
test('a hung Flash evaluation cannot keep a booking check pending',async()=>{
 for(const stop of ['booking','booking-result']){
  const calls=[];
  const reason=await captureBlocker(action=>{
   calls.push(action);
   return action===stop?new Promise(()=>{}):'pending';
  },async()=>{},15);
  assert.match(reason,/未确认/);
  assert.equal(calls.at(-1),stop);
 }
});
test('a scene change during booking and expiry during formation never reserve a capture',async()=>{
 const readyContexts=new Set([1]);
 const api={async sendCommand(){return {result:{value:'pending'}};}};
 const call=adapter({readyContexts,api},'beast',()=>{});
 await assert.rejects(captureBlocker(call,async()=>readyContexts.clear()),/页面已变化/);
 for(const state of ['unverified','ended','closed','planned']){
  const calls=[];
  const result=await enterBoss({kind:'beast',formation:2,now:()=>0,notify:assert.fail,
   reserve:assert.fail,sleep:assert.fail,call:async action=>{
    calls.push(action);
    return ['open','ready',state][calls.length-1];
   }});
  assert.ok(result.message);
  assert.deepEqual(calls,['state','formation:2','state']);
 }
});

test('manual scene arrival during formation never dispatches another entry',async()=>{
 for(const replies of [['open','inside:12'],['open','sent','inside:12'],['open','ready','inside:12']]){
  let reservations=0;
  const result=await enterBoss({kind:'beast',formation:2,now:()=>0,sleep:async()=>{},
   call:async action=>{assert.notEqual(action,'enter');return replies.shift();},
   notify:assert.fail,reserve:()=>reservations++});
  assert.deepEqual(result,{scene:12});
  assert.equal(reservations,1);
 }
});
test('only an explicit non-dispatch releases the same attempt, never an ambiguous result',async()=>{
 for(const response of ['unverified','closed','planned','ended','busy','moving','unknown','missing','inside:7','exception']){
  const actions=[];
  const result=enterBoss({kind:'beast',now:()=>0,sleep:assert.fail,notify(){},
   reserve(){actions.push('reserve');return ()=>actions.push('undo');},
   call:async action=>{
    actions.push(action);
    if(action==='state')return 'open';
    if(response==='exception')throw Error('页面丢失');
    return response;
   }});
  if(response==='exception')await assert.rejects(result,/页面丢失/);
  else if(response==='inside:7')assert.deepEqual(await result,{scene:7});
  else assert.ok((await result).message);
  const keep=['unknown','missing','inside:7','exception'].includes(response);
  assert.deepEqual(actions,['state','reserve','enter',...(keep?[]:['undo'])]);
 }
});
function simulate(states,kind='beast'){
 let time=0;
 const calls=[];
 const call=async action=>{
  calls.push(action);
  if(action==='enter')return 'sent';
  return states.length>1?states.shift():states[0];
 };
 return {calls,run:()=>enterBoss({kind,call,now:()=>time,wallTime:()=>Date.parse('2026-12-17T12:20:00Z')+time,sleep:async ms=>{time+=ms;},notify(){}})};
}
test('enter only once, including delayed map transitions and timeouts',async()=>{
 const s=simulate(['loading','open','open','moving','inside:17']);
 assert.deepEqual(await s.run(),{scene:17});
 assert.equal(s.calls.filter(a=>a==='enter').length,1);
 const stuck=simulate(['open']);
 assert.match((await stuck.run()).message,/组织通灵兽地图.*不会重复/);
 assert.equal(stuck.calls.filter(a=>a==='enter').length,1);
});
test('closed, busy, already inside or missing bridge never dispatch entry',async()=>{
 for(const state of ['closed','busy','inside:18','missing','inside:0']){
  const s=simulate([state]);
  const result=await s.run();
  assert.ok(result.message||result.scene===18);
  assert.ok(!s.calls.includes('enter'));
 }
 const fox=simulate(['closed'],'fox');
 assert.match((await fox.run()).message,/未确认九尾开放/);
 assert.equal(fox.calls.filter(k=>k==='query').length,1);
 assert.ok(!fox.calls.includes('enter'));
});
test('fox waits through preparation for a real open state or manual entry, with bounded queries',async()=>{
 for(const way of ['manual','late','closed']){
  let elapsed=0,queries=0,entered=0;
  const notices=[];
  const result=await enterBoss({kind:'fox',preparation:600000,now:()=>elapsed,wallTime:()=>Date.parse('2026-12-17T12:10:00Z')+elapsed,
   sleep:async ms=>{elapsed+=ms;},notify:message=>notices.push(message),call:async action=>{
    if(action==='query'){queries++;return 'closed';}
    if(action==='enter'){entered++;return 'sent';}
    if(way==='closed'||elapsed<630000)return 'closed';
    if(way==='late'&&!entered)return 'open';
    return 'inside:83';
   }});
  assert.equal(entered,way==='late'?1:0);
  assert.ok(queries<=2&&notices[0].includes('手动进场'));
  assert.ok(elapsed>=630000&&elapsed<691000);
  if(way==='closed')assert.match(result.message,/未确认九尾/);
  else assert.equal(result.scene,83);
 }
 const slow=simulate(['missing','closed','moving','inside:78'],'fox');
 assert.equal((await slow.run()).scene,78);
 assert.ok(!slow.calls.includes('enter'));
 const sent=simulate(['open','closed'],'fox');
 assert.match((await sent.run()).message,/不会重复进场/);
 assert.equal(sent.calls.filter(c=>c==='enter').length,1);
 assert.equal(sent.calls.includes('query'),false);
});
test('delayed open or a clock change during notification cannot start a fox entry after 21:00',async()=>{
 for(const edge of ['read','notify']){
  const calls=[];
  let at=Date.parse('2026-12-17T12:59:59.990Z');
  const result=await enterBoss({kind:'fox',now:()=>0,wallTime:()=>at,sleep:async()=>assert.fail(),
   notify:()=>{if(edge==='notify')at+=20;},call:async action=>{
    calls.push(action);
    if(edge==='read')at+=20;
    return 'open';
   }});
  assert.match(result.message,/时间已结束/);
  assert.deepEqual(calls,['state']);
 }
});
test('Beijing Thursday: allow entry at 20:10 and wait until 20:20',()=>{
 const at=t=>foxDelay(Date.parse('2026-12-17T'+t+'Z'));
 assert.equal(at('12:09:59'),null);
 assert.equal(at('12:10:00'),600000);
 assert.equal(at('12:19:59.500'),500);
 assert.equal(at('12:20:00'),0);
 assert.equal(at('13:00:00'),null);
 assert.equal(foxDelay(Date.parse('2026-12-18T12:20:00Z')),null);
});
test('context changes and focus loss invalidate an in-flight result',async()=>{
 for(const lose of ['context','focus']){
  let valid=true;
  const readyContexts=new Set([1]);
  const api={async sendCommand(){
   if(lose==='context')readyContexts.add(2);
   else valid=false;
   return {result:{value:'inside:2'}};
  }};
  const call=adapter({readyContexts,api},'beast',()=>assert.ok(valid));
  await assert.rejects(call('state'));
 }
});
test('compiled adapter tracks the checked-in source',()=>{
 const source=require('node:fs').readFileSync(require.resolve('../scripts/activity/EasyBoss.hx'),'utf8').replace(/\r\n/g,'\n');
 const built=require('../app/src/main/boss-adapter.json');
 assert.equal(require('node:crypto').createHash('sha256').update(source).digest('hex'),built.source);
 assert.equal(Buffer.from(built.abc,'base64').readUInt32LE(),0x002e0010);
});
test('reserve once before entry, never when closed or when reservation fails',async()=>{
 for(const state of ['open','closed','inside:12']){
  const actions=[];
  const opts={kind:'beast',now:()=>0,notify(){},sleep:async()=>{},
   call:async action=>{actions.push(action);return action==='enter'?'sent':actions.includes('enter')?'inside:12':state;},
   reserve:()=>actions.push('reserve')};
  await enterBoss(opts);
  assert.deepEqual(actions,state==='open'?['state','reserve','enter','state']:state==='closed'?['state']:['state','reserve']);
  actions.length=0;
  if(state==='open'){
   await assert.rejects(enterBoss({...opts,reserve(){throw Error('已启动');}}),/已启动/);
   assert.deepEqual(actions,['state']);
  }
 }
});

test('control lookup rejects covered movies, invalid positions and unrelated fox controls',async()=>{
 const vm=require('node:vm');
 let response='fight:600:450:800:600',covered=false;
 const movie={easyBossActivity:()=>response,getBoundingClientRect:()=>({left:20,top:30,width:800,height:600})};
 const document={querySelectorAll:()=>[movie],elementFromPoint:()=>covered?{}:movie};
 const window={document,innerWidth:860,innerHeight:700};
 window.top=window;
 const api={sendCommand:async(_,params)=>({result:{value:vm.runInNewContext(params.expression,{document,window})}})};
 const call=adapter({readyContexts:new Set([1]),api},'fox',()=>{});
 assert.equal((await call('controls')).x,620);
 response='foxOff2:1600:1200;700:310';
 const toggle=await call('controls');
 assert.deepEqual([toggle.view,toggle.x,toggle.y],['foxOff2',370,185]);
 response='foxOff2:1600:1200;700:310;710:320';
 assert.equal(await call('controls'),'unknown');
 response='foxOff2:1600:1200;700:310';
 const beast=adapter({readyContexts:new Set([1]),api},'beast',()=>{});
 assert.equal(await beast('controls'),'unknown');
 for(const reason of ['confirm-covered','confirm-dialog','confirm-child','confirm-disabled',
  'reward-covered','reward-dialog','reward-child','reward-disabled']){
  response=reason;
  assert.equal((await beast('controls')).reason,reason);
  assert.equal(await call('controls'),'unknown');
 }
 response='portrait21-layout-ancestor';
 assert.equal((await beast('controls')).reason,response);
 response='portrait21-layout-untrusted';
 assert.equal(await beast('controls'),'unknown');
 response='direct-click-map2:1600:1200;700:310';
 assert.equal((await beast('controls')).direct,'click');
 response='direct-click-fight:1600:1200;700:310';
 assert.equal((await beast('controls')).view,'fight');
 assert.equal(await call('controls'),'unknown');
 response='direct-mouseDown-map2:1600:1200;700:310';
 assert.equal((await beast('controls')).direct,'mouseDown');
 assert.equal(await call('controls'),'unknown');
 covered=true;
 assert.equal((await beast('controls')).reason,'page-covered');
 response='flash-click-confirm';
 assert.equal((await beast('controls')).flash,'click');
 assert.equal((await call('controls')).view,'confirm');
 response='flash-click-reward';
 assert.equal(await call('controls'),'unknown');
 response='flash-click-foxOff2';
 assert.equal(await beast('controls'),'unknown');
 covered=false;
 response='fox0';
 assert.equal((await call('controls')).view,'fox0');
 assert.equal(await beast('controls'),'unknown');
 response='foxOn1:1600:1200;700:310';
 covered=true;
 assert.equal((await call('controls')).reason,'page-covered');
 covered=false;
 for(response of ['foxOff0:1:1:800:600','foxOn3:1:1:800:600','fight:801:1:800:600','confirm:1:NaN:800:600','map0','map2:1:1:800:600','reward:1:1:800:600'])
  assert.equal(await call('controls'),'unknown');
 response='fight:1:1:800:400';
 assert.equal((await call('controls')).reason,'aspect');
 response='no-portrait';
 assert.equal((await call('controls')).reason,'no-portrait');
});

test('only Flash-verified points may clear an overlay, including in an outer frame',async()=>{
 const vm=require('node:vm');
 let response='map1:800:600;400:250;360:250;440:250';
 const movie={easyBossActivity:()=>response,getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
 const document={querySelectorAll:()=>[movie],elementFromPoint:x=>x===400?{}:movie};
 const frame={clientLeft:0,clientTop:0,offsetWidth:800,offsetHeight:600,
  getBoundingClientRect:()=>({left:10,top:20,width:800,height:600})};
 const top={innerWidth:1000,innerHeight:900,document:{elementFromPoint:x=>x===370?{}:frame}};
 top.top=top;
 const window={document,innerWidth:800,innerHeight:600,frameElement:frame,parent:top,top};
 const api={sendCommand:async(_,params)=>({result:{value:vm.runInNewContext(params.expression,{document,window})}})};
 const call=adapter({readyContexts:new Set([1]),api},'beast',()=>{});
 const hit=await call('controls');
 assert.deepEqual([hit.view,hit.x,hit.y],['map1',450,270]);
 response='map1:800:600;400:250;360:250';
 assert.equal((await call('controls')).reason,'page-covered');
 response='covered';
 assert.equal((await call('controls')).reason,'covered');
 for(const reason of ['portrait-blocked','portrait-empty']){
  response=reason;
  assert.equal((await call('controls')).reason,reason);
 }
 response='fight:800:600;400:250;NaN:200';
 assert.equal(await call('controls'),'unknown');
});

function runHaxe(t,file){
 const {spawnSync,execFileSync}=require('node:child_process');
 const python=process.platform==='win32'?'python':'python3';
 if(spawnSync('haxe',['--version']).error?.code==='ENOENT'||spawnSync(python,['--version']).error?.code==='ENOENT'){
  t.skip('Requires Haxe and Python 3 to run the Flash harness');
  return;
 }
 execFileSync(python,[require.resolve(file)],{stdio:'pipe'});
}
test('Haxe controls handles display trees, split counts, overlays and retreat',t=>runHaxe(t,'./boss-controls.py'));
test('Haxe post-beast travel requires a verified exit, idle landing and one home command',t=>runHaxe(t,'./boss-return.py'));
test('Haxe booking cache expires on the game clock and rejects late callbacks',t=>runHaxe(t,'./boss-booking.py'));
