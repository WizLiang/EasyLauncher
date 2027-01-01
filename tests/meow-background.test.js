'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTabThrottle } = require('../app/src/main/tab-throttle');
const { MeowQuiz } = require('../app/src/main/meow-quiz');

function guest() {
  return {
    isDestroyed: () => false,
    setBackgroundThrottling(value) { this.throttled = value; }
  };
}

test('two quiz guests stay unthrottled across switches and finish independently', async () => {
  const tabs = createTabThrottle();
  const a = guest(), b = guest(), idle = guest();
  function start(g) {
    const api = { async sendCommand(method, {expression}) {
      if (method === 'Runtime.evaluate') return {result:{value:{
        active:expression.includes(')("start",'), activity:[]
      }}};
    }};
    const quiz = new MeowQuiz(api, () => [1], state => tabs.quiz(g,state.active), undefined, () => ({}));
    return quiz.start(async()=>{}).then(()=>quiz);
  }
  const first = await start(a);
  tabs.request(a,true);
  tabs.request(b,false);
  const second = await start(b);
  tabs.request(b,true);
  tabs.request(idle,true);
  assert.deepEqual([a.throttled,b.throttled,idle.throttled],[false,false,true]);
  first.onMessage('Runtime.bindingCalled',{name:'easyLauncherMeowQuizState',executionContextId:1,
    payload:JSON.stringify({active:false,activity:[]})});
  assert.equal(a.throttled,true);
  assert.equal(b.throttled,false);
  await second.stop();
  assert.equal(b.throttled,true);
  tabs.request(a,false);
  assert.equal(a.throttled,false);
});

test('round and quiz exemptions do not release one another or touch destroyed guests', () => {
  const tabs = createTabThrottle(), a = guest();
  tabs.request(a,true);
  tabs.round(a,true);
  tabs.quiz(a,true);
  tabs.round(a,false);
  assert.equal(a.throttled,false);
  tabs.round(a,true);
  tabs.quiz(a,false);
  assert.equal(a.throttled,false);
  tabs.round(a,false);
  assert.equal(a.throttled,true);
  a.isDestroyed=()=>true;
  tabs.quiz(a,true);
  assert.equal(a.throttled,true);
});
