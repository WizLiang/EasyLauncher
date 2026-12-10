'use strict';
const crypto = require('crypto');

// Runs in the Flash frame. No screenshot, input simulation or inventory polling.
function callGift(action, index, token) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyOnlineGift !== 'function') continue;
    try {
      const result = JSON.parse(movie.easyOnlineGift(action, index, token));
      if (result.status !== 'unsupported') return result;
    } catch (_) {}
  }
  return { status: 'unsupported' };
}
class OnlineGifts {
  constructor(api, contexts, log, clock = { setTimeout, clearTimeout }) {
    this.api = api; this.contexts = contexts; this.log = log; this.clock = clock;
    this.epoch = 0; this.active = false; this.timer = null;
  }
  start() {
    if (this.active) return;
    this.active = true; this.failures = 0; this.queue = []; this.request = null;
    this.schedule(5000); // Allow the welfare module to initialize after confirmed login.
  }
  stop() {
    this.active = false; this.epoch++;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null; this.request = null; this.queue = [];
  }
  schedule(delay) {
    if (!this.active) return;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.tick(); }, delay);
  }
  retry() {
    this.request = null; this.queue = [];
    this.failures++;
    if (this.failures === 1) this.log('在线礼包：暂未完成，稍后重新确认服务器状态');
    this.schedule(this.failures < 3 ? 60000 : 600000);
  }
  async tick() {
    if (!this.active) return;
    const epoch = this.epoch;
    let request = this.request;
    if (!request) {
      request = { token: crypto.randomBytes(12).toString('hex'), action: this.queue.length ? 'claim' : 'query', index: this.queue[0] ?? -1, polls: 0 };
      this.request = request;
    }
    try {
      let result;
      for (const contextId of this.contexts()) {
        // Once submitted, only inspect the same frame; never duplicate a claim.
        if (request.contextId !== undefined && request.contextId !== contextId) continue;
        const response = await this.api.sendCommand('Runtime.evaluate', {
          contextId, returnByValue: true,
          expression: '(' + callGift.toString() + ')(' + JSON.stringify(request.submitted ? 'state' : request.action) + ',' + request.index + ',' + JSON.stringify(request.token) + ')'
        });
        if (!this.active || epoch !== this.epoch) return;
        const value = response.result?.value;
        if (value && value.status !== 'unsupported') { result = value; request.contextId = contextId; request.submitted = true; break; }
      }
      if (!result || result.status === 'error' || result.status === 'unsupported') return this.retry();
      if (result.status === 'pending') {
        if (++request.polls >= 30) return this.retry();
        this.schedule(500); return;
      }
      if (result.status !== 'ok') return this.retry();
      this.request = null;
      if (request.action === 'claim') {
        this.log('在线礼包：服务器已确认领取第' + (request.index + 1) + '档');
        this.queue.shift();
        this.schedule(500); // Last claim is followed by a fresh server query.
        return;
      }
      const gifts = result.gifts;
      if (!Array.isArray(gifts) || gifts.length !== 3 || !Number.isFinite(result.onlineTime) || result.onlineTime < 0 ||
          gifts.some(g => !g || ![0, 1, 2].includes(g.state) || !Number.isFinite(g.seconds) || g.seconds <= 0) ||
          gifts[2].seconds !== 3600) return this.retry();
      if (gifts.every(g => g.state === 2)) {
        this.log('在线礼包：三档均已领取，停止检查');
        // Remain active (but asleep) until a new login or the switch is toggled.
        return;
      }
      this.failures = 0;
      if (result.onlineTime < gifts[2].seconds) {
        // Node wall clock is independent of Flash speed. Reconfirm long waits at most once per 10 minutes.
        this.schedule(Math.min(600000, Math.max(1000, (gifts[2].seconds - result.onlineTime) * 1000 + 1500)));
        return;
      }
      this.queue = gifts.map((g, i) => g.state === 1 ? i : -1).filter(i => i >= 0);
      if (this.queue.length) this.schedule(0);
      else this.schedule(60000); // Server may not yet have updated eligibility.
    } catch (_) {
      if (this.active && epoch === this.epoch) this.retry();
    }
  }
}
module.exports = { OnlineGifts, callGift };
