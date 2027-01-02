'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {activityLog}=require('../app/src/main/activity-log');

test('auto progress and final results go only to the matching feed and tagged log',()=>{
 const source=fs.readFileSync(require.resolve('../app/src/main/application'),'utf8');
 const block=source.slice(source.indexOf('      const notify=message=>{',source.indexOf('async function runActivity')),source.indexOf('      const confirmCapture='));
 const calls=[],logs=[],current=new Map();
 function setup(id,kind){
  const messages=[],controller={dailyQueue:{add:m=>messages.push(m)}},binding={};
  current.set(controller,binding);
  const api=vm.runInNewContext(block+';({notify,progress})',{
   id,kind,action:'auto',activityLog,log:m=>logs.push(m),controller,binding,
   activities:{bindings:current},guest:{isDestroyed:()=>false},
   win:{isDestroyed:()=>false,webContents:{send:(...a)=>calls.push(a)}}
  });
  return {...api,controller,messages};
 }
 const a=setup(8,'fox'),b=setup(9,'beast');
 a.progress('等待开战');
 b.notify('通灵兽奖励弹窗或剩余攻击次数未确认，已重试 2 次，已停止');
 assert.deepEqual(calls,[]);
 assert.deepEqual(a.messages,['九尾：等待开战']);
 assert.match(b.messages[0],/已重试 2 次/);
 assert.deepEqual(logs,['游戏标签 8：'+a.messages[0],'游戏标签 9：'+b.messages[0]]);
 current.delete(b.controller);
 b.notify('旧角色');
 assert.equal(logs.length,2);
});
test('untrusted exception text is not copied to the activity feed or file',()=>{
 const lines=[];
 activityLog({add:m=>lines.push(m)},m=>lines.push(m),7,'九尾','https://invalid.test/?token=private');
 assert.equal(lines.length,2);
 for(const line of lines)assert.doesNotMatch(line,/token|private/);
});
test('log keeps scheduled times, Flash prompts and daily completion fractions',()=>{
 const lines=[];
 for(const text of ['等待 20:20 开战','未确认 Flash 控件操作，已停止','封印忍者未完成，今日已领奖 1/2 次']){
  activityLog({add:m=>lines.push(m)},()=>{},11,'活动',text);
  assert.equal(lines.pop(),'活动：'+text);
 }
});
