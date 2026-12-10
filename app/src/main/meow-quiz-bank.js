'use strict';
const fs = require('fs');
const { atomicWrite } = require('./settings');

function createMeowQuizBank(file, log) {
  let learned;
  const bundled = () => require('../shared/meow-quiz-bank.json');
  function load() {
    if (!learned) {
      learned = Object.create(null);
      try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const [key, answers] of Object.entries(saved)) {
          if (valid(key, answers)) learned[key] = answers;
        }
      } catch (error) {
        if (error.code !== 'ENOENT') log('喵问答辅助：读取本地补充题库失败');
      }
    }
    return learned;
  }
  function valid(key, answers) {
    return typeof key === 'string' && key.length > 0 && key.length <= 512 &&
      !['__proto__', 'constructor', 'prototype'].includes(key) &&
      Array.isArray(answers) && answers.length > 0 && answers.length <= 4 &&
      answers.every(answer => typeof answer === 'string' && answer.length > 0 && answer.length <= 200);
  }
  return {
    forRun: () => ({ ...load(), ...bundled() }),
    learn(key, answer) {
      if (!valid(key, [answer]) || Object.prototype.hasOwnProperty.call(bundled(), key)) return false;
      const previous = load()[key] || [];
      if (previous.includes(answer) || previous.length >= 4) return false;
      const next = { ...learned, [key]: [...previous, answer] };
      try {
        atomicWrite(file, JSON.stringify(next, null, 2) + '\n');
        learned = Object.assign(Object.create(null), next);
        return true;
      } catch (_) {
        log('喵问答辅助：保存本地补充题库失败');
        return false;
      }
    }
  };
}

module.exports = { createMeowQuizBank };
