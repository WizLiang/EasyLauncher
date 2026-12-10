'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {SpeedControl} = require('../app/src/main/speed');

for (const [responses, detail] of [
  [[], '候选 0，检查失败 0，匹配 0'],
  [[{found:false}], '候选 1，检查失败 0，匹配 0'],
  [[null], '候选 1，检查失败 1，匹配 0'],
  [[{found:true},null], '候选 2，检查失败 1，匹配 1'],
  [[{found:true},{found:true}], '候选 2，检查失败 0，匹配 2']
]) {
  test(detail, async () => {
    const control = new SpeedControl({}, (...parts) => parts.join('/'), '', () => {}, true);
    const entry = {contents:{id:5}, token:'synthetic', pid:null};
    control.entries.set(5,entry);
    control.mark = async () => 1;
    control.run = async ([operation, pid]) => {
      assert.equal(operation, 'identify');
      return responses[Number(pid)-10];
    };
    const candidates = new Set(responses.map((_, index) => index+10));
    await assert.rejects(control.resolveBindings(null,candidates), new RegExp(detail));
    assert.equal(entry.pid,null);
  });
}
