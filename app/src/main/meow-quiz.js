'use strict';
const { randomBytes } = require('crypto');
const binding = 'easyLauncherMeowQuizState';

function flashCall(action, data) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyMeowQuiz !== 'function') continue;
    try { return JSON.parse(movie.easyMeowQuiz(action, data)); } catch (_) {}
  }
  return null;
}

class MeowQuiz {
  constructor(api, contexts, notify = () => {}, record = () => {}, bank = () => require('../shared/meow-quiz-bank.json')) {
    this.api = api;
    this.contexts = contexts;
    this.notify = notify;
    this.record = record;
    this.bank = bank;
    this.epoch = 0;
    this.result = { active: false, round: 0, summary: '未启动', activity: [] };
  }

  state() {
    return { ...this.result, starting: !!this.starting, stopping: !!this.stopping };
  }

  onMessage(method, params) {
    if (method !== 'Runtime.bindingCalled' || params.name !== binding ||
        params.executionContextId !== this.contextId || this.stopping ||
        (!this.result.active && !(this.starting && this.runId))) return;
    try {
      const { detail, ...result } = JSON.parse(params.payload);
      if (typeof result.active === 'boolean' && Array.isArray(result.activity)) {
        this.result = result;
        if (detail && ['question', 'decision', 'answer'].includes(detail.type)) {
          this.record({ ...detail, runId: this.runId, round: result.round });
        }
        this.notify(this.state());
      }
    } catch (_) {}
  }

  async call(action, data = '') {
    const contexts = this.contextId === undefined ? this.contexts() : [this.contextId];
    const args = [action, data].map(JSON.stringify).join(',');
    for (const contextId of contexts) {
      let response;
      try {
        response = await this.api.sendCommand('Runtime.evaluate', {
          contextId, returnByValue: true, expression: '(' + flashCall.toString() + ')(' + args + ')'
        });
      } catch (error) {
        if (action !== 'check') throw error;
        continue;
      }
      if (response.result?.value) {
        if (action === 'check') this.contextId = contextId;
        return response.result.value;
      }
    }
    return null;
  }

  async start(stopDaily) {
    if (this.starting || this.stopping || this.result.active) return this.state();
    this.starting = true;
    this.runId = undefined;
    const epoch = ++this.epoch;
    this.contextId = undefined;
    try {
      const check = await this.call('check');
      if (epoch !== this.epoch) return this.state();
      if (!check || check.error) {
        throw Error(check?.error || '请先进入喵问答场地。若已进场，本标签页未加载辅助组件，请在下次报名进场前刷新');
      }
      await this.api.sendCommand('Runtime.addBinding', { name: binding, executionContextId: this.contextId });
      if (epoch !== this.epoch) return this.state();
      await stopDaily();
      if (epoch !== this.epoch) return this.state();
      this.runId = randomBytes(8).toString('hex');
      const before = this.result;
      const result = await this.call('start', JSON.stringify(this.bank()));
      if (epoch !== this.epoch) return this.state();
      if (!result?.active) throw Error(result?.error || '喵问答启动失败');
      if (this.result === before) this.result = result;
    } finally {
      this.starting = false;
      this.notify(this.state());
    }
    return this.state();
  }

  async stop(summary = '已停止喵问答') {
    if (this.stopping || (!this.starting && !this.result.active)) return this.state();
    this.stopping = true;
    this.epoch++;
    this.result = { ...this.result, active: false, summary };
    try {
      if (this.contextId !== undefined) {
        const result = await this.call('stop');
        if (result && !result.error) this.result = { ...result, active: false, summary };
      }
    } catch (_) {
      // A closed game page destroys the Flash task with it.
    } finally {
      this.stopping = false;
      this.notify(this.state());
    }
    return this.state();
  }
}

module.exports = { MeowQuiz };
