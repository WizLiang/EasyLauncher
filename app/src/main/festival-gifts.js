'use strict';
const { randomBytes } = require('crypto');

function callFestivalGift(action, token) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyFestivalGift !== 'function') continue;
    try {
      const result = JSON.parse(movie.easyFestivalGift(action, token));
      if (result.status !== 'unsupported') return result;
    } catch (_) {}
  }
  return { status: 'unsupported' };
}

class FestivalGifts {
  constructor(api, contexts, log, clock = { setTimeout, clearTimeout }) {
    this.api = api;
    this.contexts = contexts;
    this.log = log;
    this.clock = clock;
  }

  start() {
    if (this.run) return;
    const run = { token: randomBytes(12).toString('hex'), remaining: 0, claimed: 0, action: 'query' };
    this.run = run;
    this.schedule(run, false, 5000);
  }

  stop() {
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.clock.clearTimeout(run.timer);
    if (run.contextId !== undefined) void this.evaluate(run, run.contextId, 'cancel').catch(() => {});
  }

  schedule(run, submitted, delay) {
    run.timer = this.clock.setTimeout(() => this.tick(run, submitted), delay);
  }

  async evaluate(run, contextId, action) {
    const response = await this.api.sendCommand('Runtime.evaluate', {
      contextId, returnByValue: true,
      expression: '(' + callFestivalGift.toString() + ')(' + JSON.stringify(action) + ',' + JSON.stringify(run.token) + ')'
    });
    return response.result?.value;
  }

  async tick(run, submitted) {
    if (this.run !== run) return;
    try {
      let result;
      const contexts = run.contextId === undefined ? this.contexts() : [run.contextId];
      for (const contextId of contexts) {
        run.contextId = contextId;
        result = await this.evaluate(run, contextId, submitted ? 'state' : run.action);
        if (this.run !== run) return;
        if (result?.status !== 'unsupported') break;
        if (submitted || run.action === 'claim') break;
        run.contextId = undefined;
      }
      if (result?.status === 'pending' && (run.polls = (run.polls || 0) + 1) <= 30) {
        this.schedule(run, true, 500);
        return;
      }
      if (run.action === 'query') {
        if (result?.status !== 'ok' || !Number.isSafeInteger(result.count) || result.count < 0) return this.finish(run, '检查未完成');
        run.remaining = result.count;
      } else {
        if (result?.status !== 'ok' && result?.status !== 'denied') return this.finish(run, '领取结果未确认');
        if (result.status === 'ok') run.claimed++;
        run.remaining--;
      }
      if (run.remaining > 0) {
        run.action = 'claim';
        run.polls = 0;
        this.schedule(run, false, 0);
      } else this.finish(run, run.claimed ? '已领取 ' + run.claimed + ' 份' : run.action === 'query' ? '没有可领取礼包' : '游戏未发放礼包');
    } catch (_) {
      if (this.run === run) this.finish(run, run.action === 'query' ? '检查未完成' : '领取结果未确认');
    }
  }

  finish(run, message) {
    this.run = null;
    if (run.contextId !== undefined) void this.evaluate(run, run.contextId, 'cancel').catch(() => {});
    this.log('节日礼包：' + message);
  }
}

module.exports = { FestivalGifts };
