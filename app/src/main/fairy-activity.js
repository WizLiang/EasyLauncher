'use strict';
const crypto = require('crypto');
const DAY = 86400000, OFFSET = 8 * 3600000;

// Beijing wall time; independent of Windows timezone and Flash speed.
function activityWindow(now,only) {
  const local = new Date(now + OFFSET);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - OFFSET;
  for (let i = 0; i <= 7; i++) {
    const day = new Date(midnight + i * DAY + OFFSET).getUTCDay();
    const kind = day === 6 ? 'arena' : [0, 2].includes(day) ? 'battlefield' : null;
    if (!kind || (only && only !== kind)) continue;
    const start = midnight + i * DAY + (kind === 'arena' ? 15.5 : 19.5) * 3600000;
    const end = start + 35 * 60000;
    if (now < end) return { kind, start, signupEnd: start + 10 * 60000, end, key: kind + ':' + start, active: now >= start };
  }
  throw new Error('Missing weekly activity window');
}
function decide(window, state, now) {
  if (state.entered) return 'done';
  if (state.phase === 3 || state.player === 2 || [1, 2].includes(state.camp) || state.reconnectTooLate || state.reconnectTimes > 0) return 'done';
  if (state.phase === 1) {
    if (now >= window.signupEnd) return state.player === 0 ? 'done' : 'wait';
    if (state.player === 0) return 'signup';
    if (state.player === 1 && !state.auto) return 'auto';
    return 'wait';
  }
  if (state.phase === 2) {
    if (state.player !== 1) return 'done';
    // Same eligibility as the game's entrance UI: signUpTime present means closed.
    if (state.signupPresent || state.enterEnd <= state.now) return 'done';
    return state.busy ? 'wait' : 'enter';
  }
  return 'wait';
}
function callFairy(kind, action, token) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyFairyActivity !== 'function') continue;
    try {
      const result = JSON.parse(movie.easyFairyActivity(kind, action, token));
      if (result.status !== 'unsupported') return result;
    } catch (_) {}
  }
  return { status: 'unsupported' };
}
class FairyActivity {
  constructor(api, contexts, log, clock = { now: Date.now, setTimeout, clearTimeout }) {
    this.api = api; this.contexts = contexts; this.log = log; this.clock = clock;
    this.active = false; this.epoch = 0; this.timer = null; this.completed = new Set();
  }
  start() {
    if (this.active) return;
    this.active = true; this.request = null; this.nextAction = 'query'; this.schedule(5000);
  }
  stop() {
    this.active = false; this.epoch++; this.request = null; this.nextAction = 'query';
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }
  schedule(delay) {
    if (!this.active) return;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.tick(); }, Math.max(0, delay));
  }
  async tick() {
    if (!this.active) return;
    const epoch = this.epoch, now = this.clock.now(), window = activityWindow(now);
    if (this.allowed && !this.allowed(window.kind)) {
      this.request=null;this.nextAction='query';
      this.schedule(activityWindow(window.end).start-now+1500);return;
    }
    if (!window.active || this.completed.has(window.key)) {
      this.request = null; this.nextAction = 'query';
      const next = this.completed.has(window.key) ? activityWindow(window.end) : window;
      this.schedule(next.start - now + 1500); return;
    }
    if (this.eventKey !== window.key) {
      this.eventKey = window.key; this.request = null; this.nextAction = 'query'; this.failures = 0;
      for (const key of this.completed) if (Number(key.split(':')[1]) < now - DAY) this.completed.delete(key);
    }
    // A queued sign-up must never survive the ten-minute registration deadline.
    if (this.nextAction === 'signup' && now >= window.signupEnd) this.nextAction = 'query';
    const request = this.request || (this.request = { action: this.nextAction, token: crypto.randomBytes(12).toString('hex'), polls: 0 });
    try {
      let result;
      for (const contextId of this.contexts()) {
        if (request.contextId !== undefined && request.contextId !== contextId) continue;
        const response = await this.api.sendCommand('Runtime.evaluate', {
          contextId, returnByValue: true,
          expression: '(' + callFairy.toString() + ')(' + JSON.stringify(window.kind) + ',' + JSON.stringify(request.submitted ? 'state' : request.action) + ',' + JSON.stringify(request.token) + ')'
        });
        if (!this.active || epoch !== this.epoch) return;
        const value = response.result?.value;
        if (value && value.status !== 'unsupported') { result = value; request.contextId = contextId; request.submitted = true; break; }
      }
      if (result?.status === 'pending' && ++request.polls < 30) { this.schedule(500); return; }
      this.request = null; this.nextAction = 'query';
      if (result?.status === 'entered') return this.finish(window, '已确认进入，停止本场检查');
      if (result?.status !== 'ok') return this.retry(window);
      if (request.action !== 'query') {
        if (request.action === 'signup') this.log('仙界自动参加：报名请求成功，重新确认报名状态');
        if (request.action === 'auto') this.log('仙界自动参加：已请求开启游戏自动进入，重新确认状态');
        this.schedule(request.action === 'enter' ? 10000 : 1000); return;
      }
      const state = result.state;
      if (!validState(state)) return this.retry(window);
      this.failures = 0;
      const action = decide(window, state, this.clock.now());
      if (action === 'done') return this.finish(window, state.entered ? '已确认进入，停止本场检查' : '本场已不允许参加，停止检查');
      this.nextAction = action === 'wait' ? 'query' : action;
      if (action !== 'wait') this.schedule(1000);
      else if (state.phase === 1 && state.player === 1 && state.auto) {
        // Registered: wake at opening (or recheck after one minute), not every frame.
        this.schedule(Math.min(60000, Math.max(2000, (state.open - state.now) * 1000 + 2000)));
      } else this.schedule(15000);
    } catch (_) { if (this.active && epoch === this.epoch) { this.request = null; this.nextAction = 'query'; this.retry(window); } }
  }
  retry(window) {
    if (++this.failures === 1) this.log('仙界自动参加：状态暂未就绪，活动时间内稍后重试');
    this.schedule(Math.min(this.failures < 3 ? 15000 : 60000, Math.max(1000, window.end - this.clock.now())));
  }
  finish(window, reason) {
    this.log('仙界自动参加：' + (window.kind === 'arena' ? '仙界竞技场，' : '仙界战场，') + reason);
    this.completed.add(window.key); this.request = null; this.nextAction = 'query';
    this.schedule(activityWindow(window.end).start - this.clock.now() + 1500);
  }
}
function validState(s) {
  return !!s && [0, 1, 2, 3].includes(s.phase) && [0, 1, 2].includes(s.player) && [0, 1, 2].includes(s.camp) &&
    ['now', 'open', 'enterEnd', 'reconnectTimes'].every(k => Number.isFinite(s[k]) && s[k] >= 0) && s.now > 0 &&
    ['auto', 'entered', 'busy', 'signupPresent', 'reconnectTooLate'].every(k => typeof s[k] === 'boolean');
}
module.exports = { FairyActivity, activityWindow, decide, callFairy, validState };
