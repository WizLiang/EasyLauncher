'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {TeamDungeon,options,ROUNDS_DONE}=require('../app/src/main/team-dungeon');
const catalog=require('../app/src/shared/daily-tasks');

async function simulate(rounds,today=0,failed=false){
  const task=new TeamDungeon({},()=>[],()=>{},{now:()=>0,setTimeout(){},clearTimeout(){}});
  let entered=0;
  task.call=async action=>{
    if(action==='enter')entered++;
    if(action==='state')return {status:'ok',command:'ok',available:true,today,week:0,friendship:0,
      failed:failed && task.phase==='enter'?'战败':null,rewardDone:task.phase==='enter'};
    return {status:'ok'};
  };
  await task.start(catalog.normalize('team-dungeon',{formation:1,rounds}));
  for(let i=0;i<32 && task.active;i++)await task.tick();
  return [entered,task.completed,task.summary];
}
test('fixed team rounds include ordinary runs and tolerate exhausted daily and weekly quotas', async()=>{
  assert.deepEqual(await simulate(5),[5,5,ROUNDS_DONE]);
  assert.deepEqual(await simulate(2,3),[2,2,ROUNDS_DONE]);
  assert.deepEqual(await simulate(5,0,true),[1,0,'战败']);
});
test('existing plans keep quota checks and reject invalid round counts',async()=>{
  assert.deepEqual(await simulate(undefined),[0,0,'奖励次数已用完']);
  assert.deepEqual(await simulate(0,1),[1,1,'奖励次数未减少，已停止，请检查本次领奖结果']);
  for(const rounds of [-1,11,1.5,'5',null]){
    assert.throws(()=>catalog.normalize('team-dungeon',{rounds}));
    assert.throws(()=>options({...catalog.get('team-dungeon').defaults,rounds}));
  }
});
