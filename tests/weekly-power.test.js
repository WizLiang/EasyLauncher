'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const power = require('../app/src/shared/weekly-power');
const { Accounts } = require('../app/src/main/accounts');
const { readHud } = require('../app/src/main/power-hud');
const { startPowerMonitor, capturePower } = require('../app/src/main/power-monitor');

test('compare weekly peaks across a Beijing Monday, including New Year and gaps', () => {
  const before = Date.parse('2027-01-03T15:59:59.999Z');
  const first = power.record(null, 300000, before);
  assert.equal(first.week, '2026-12-28');
  assert.match(power.label(first,before), /暂无对比/);
  const second = power.record(first, 350000, before);
  assert.equal(power.record(second,275000,before).peak,350000);
  assert.equal(power.label(second, before + 1), '上周最高 350000');
  const next = power.record(second, 100000, before + 1);
  assert.deepEqual(next, { week:'2027-01-04', peak:100000, previous:350000 });
  assert.match(power.label(next,before+1), /未达上周最高/);
  assert.match(power.label(power.record(next,352100,before+1),before+1), /\+2100/);
  assert.equal(power.current(second,before+1+7*86400000),null);
});
test('invalid samples cannot affect weekly peaks', () => {
  for (const value of [0, -1, 1000.2, 1e7, Infinity, NaN, '1111', null]) {
    assert.throws(() => power.record(null, value));
    assert.equal(power.current({ week:power.weekStart(), peak:value }), null);
  }
});
test('peaks are isolated by role and unchanged readings skip disk writes', () => {
  const qq = '12345678';
  let saved = [{id:'a',qq,zoneId:'1'}, {id:'b',qq,zoneId:'2'}, {id:'c',qq,zoneId:''}];
  const vault = {read:() => structuredClone(saved), write:data => { saved = structuredClone(data); }};
  const accounts = new Accounts(vault);
  const week = power.weekStart();
  accounts.recordPower('a','1',123400,week);
  accounts.recordPower('a','1',150000,week);
  accounts.recordPower('b','2',300000,week);
  const restart = new Accounts(vault);
  assert.equal(restart.find('a').weeklyPower.peak,150000);
  assert.equal(restart.find('b').weeklyPower.peak,300000);
  assert.throws(() => restart.recordPower('c','',1000,week));
  assert.throws(() => restart.recordPower('a','2',1000,week));
  assert.throws(() => restart.recordPower('a','1',1000,'2020-01-01'));
  restart.recordPower('a','1',null,week);
  assert.equal(restart.find('a').weeklyPower, undefined);
  const write = vault.write;
  vault.write = () => { throw Error('disk full'); };
  assert.equal(restart.recordPower('b','2',290000,week),false);
  assert.throws(() => restart.recordPower('b','2',999999,week),/disk full/);
  assert.equal(restart.find('b').weeklyPower.peak,300000);
  vault.write = write;
  restart.save({id:'b',zoneId:'3'});
  assert.equal(restart.find('b').weeklyPower, undefined);
});

test('cards display peaks only for bound roles with samples', () => {
  const fs = require('fs'), vm = require('vm');
  const context = {window:{}};
  for (const file of ['shared/weekly-power','renderer/account-cards']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../app/src/' + file),'utf8'), context);
  }
  const cards = context.window.EasyAccountCards;
  const card = {id:'abc',zoneId:'1'};
  assert.doesNotMatch(cards.html([card]),/data-power-id/);
  const sampled = {...card, weeklyPower:power.record(power.record(null,500000),470000)};
  assert.match(cards.html([sampled]), /本周最高 500000/);
  assert.doesNotMatch(cards.html([{...sampled,zoneId:''}]),/data-power-id/);
});

function hud(text, scale = 1) {
  const width = 340, height = 90, data = Buffer.alloc(width*height*4);
  function paint(x,y,w,h,green = 0) {
    for(let i=Math.round(x*scale);i<Math.round((x+w)*scale);i++) {
      for(let j=Math.round(y*scale);j<Math.round((y+h)*scale);j++) {
        const pos = (j*width+i)*4;
        data[pos+2] = 220; data[pos+1] = green;
      }
    }
  }
  paint(96,56,47,10);
  paint(305,60,16,14,100);
  const codes = ['abcdef','', 'abged','abgcd','fgbc','afgcd','afgecd','abc','abcdefg','abcdfg'];
  const strokes = {a:[3,0,13,3],b:[12,2,5,5],c:[10,8,5,5],d:[1,11,13,3],
    e:[0,8,5,4],f:[1,2,5,5],g:[2,6,13,3]};
  [...text].forEach((ch,index) => {
    const x = 150+21*index;
    if(ch==='1') paint(x+7,58,5,13);
    for(const stroke of codes[ch] || '') {
      const [left,top,w,h] = strokes[stroke];
      paint(x+left,58+top,w,h);
    }
  });
  return {width,height,data};
}

test('reads only a complete number between the HUD markers', async () => {
  for (const digits of ['123456','789010','998353','1234567','5678']) {
    assert.equal(readHud(hud(digits)),Number(digits), digits);
  }
  assert.equal(readHud(hud('123 56')),null);
  assert.equal(readHud(hud('998353',.8)),null);
  const frame = hud('998353');
  const guest = {capturePage:async rect => {
    assert.deepEqual(rect,{x:0,y:0,width:340,height:90});
    return {getSize:()=>frame,toBitmap:()=>frame.data,isEmpty:()=>false};
  }};
  assert.equal(await capturePower(guest),998353);
  frame.data.fill(0);
  assert.equal(readHud(frame),null);
});

test('three matching foreground samples required and pending capture cannot follow a role reset', async () => {
  let poll, active = true, read = 123456;
  const saved = [];
  const stop = startPowerMonitor({schedule:fn => { poll=fn; }, eligible:()=>active, capture:()=>read,
    save:value=>saved.push(value)});
  await poll(); await poll(); active=false; await poll(); active=true;
  await poll(); read=234567; await poll(); await poll();
  assert.deepEqual(saved,[]);
  await poll();
  assert.deepEqual(saved,[234567]);
  await poll(); await poll();
  let resolve;
  read = new Promise(done => {resolve=done;});
  const pending = poll();
  stop(); resolve(234567); await pending;
  assert.deepEqual(saved,[234567]);
});

test('40 background roles use at most one sampler, with clean stop, hot toggle and role replacement',()=>{
  const {foregroundPower}=require('../app/src/main/power-monitor');
  const events=[];
  let id=null;
  const power=foregroundPower(()=>id,({guest})=>{
    events.push(guest.id);
    return ()=>events.push(-guest.id);
  });
  const unbind=Array.from({length:40},(_,i)=>power.bind({guest:{id:i+1}}));
  assert.deepEqual(events,[]);
  id=7;power.sync();power.sync();
  id=30;power.sync();
  unbind[6]();
  const last=power.bind({guest:{id:30}});
  unbind[29]();
  id=null;power.sync();
  id=30;power.sync();last();
  assert.deepEqual(events,[7,-7,30,-30,30,-30,30,-30]);
});
