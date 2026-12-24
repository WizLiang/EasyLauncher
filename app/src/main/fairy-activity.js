'use strict';
const crypto = require('crypto');
const DAY = 86400000, OFFSET = 8 * 3600000;
const PHASE1_RECHECK_MS = 15000;
const PHASE1_NEAR_OPEN_SEC = 45;
const PHASE1_NEAR_OPEN_MS = 3000;
const PHASE2_ENTER_RECHECK_MS = 4000;
const PHASE2_BUSY_RECHECK_MS = 3000;
const PHASE2_RETRY_FAST_MS = 5000;
const PHASE2_RETRY_SLOW_MS = 15000;
const MAX_ENTER_ATTEMPTS = 24;
const ROLE_PROGRESS = new WeakMap();

// Beijing wall time; independent of Windows timezone and Flash speed.
function activityWindow(now, only) {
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
  if (state.phase === 3 || state.player === 2 || [1, 2].includes(state.camp) || state.reconnectTooLate) return 'done';
  if (state.phase === 1) {
    // Already signed up: always re-enable auto-enter if cleared by disconnect/refresh,
    // even when local wall clock is slightly ahead of window.signupEnd or reconnectTimes > 0.
    if (state.player === 1 && !state.auto) return 'auto';
    if (state.reconnectTimes > 0) return 'done';
    if (state.player === 0) {
      if (now >= window.signupEnd || (state.open > 0 && state.now >= state.open)) return 'done';
      return 'signup';
    }
    return 'wait';
  }
  if (state.phase === 2) {
    if (state.player !== 1 || state.reconnectTimes > 0) return 'done';
    // Same eligibility as the game's entrance UI: signUpTime present means closed.
    if (state.signupPresent || state.enterEnd <= state.now) return 'done';
    return state.busy ? 'wait' : 'enter';
  }
  if (state.reconnectTimes > 0) return 'done';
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
    this.lastPhase = 0;
  }
  progressFor(windowKey) {
    let entry = ROLE_PROGRESS.get(this.completed);
    if (!entry || entry.windowKey !== windowKey) {
      entry = { windowKey, autoArmed: false, mayAutoEnter: false, enterAttempts: 0 };
      ROLE_PROGRESS.set(this.completed, entry);
    }
    return entry;
  }
  start() {
    if (this.active) return;
    this.active = true; this.request = null; this.nextAction = 'query'; this.failures = 0; this.lastPhase = 0;
    this.schedule(5000);
  }
  skipWindow(key) {
    // Drop even a pending signup reply, but keep the listener armed for the next window.
    this.completed.add(key);
    if (!this.active || this.eventKey !== key) return false;
    // Stopping our poller does not turn off automatic entry in the game.
    const progress=ROLE_PROGRESS.get(this.completed);
    const unconfirmed=this.entering===key||(progress?.windowKey===key&&progress.mayAutoEnter);
    this.entering=null;
    this.epoch++;
    this.request = null;
    this.nextAction = 'query';
    this.schedule(1000);
    return unconfirmed;
  }
  stop() {
    this.entering=null;
    this.priority?.finish('仙界','cancelled');
    this.active = false; this.epoch++; this.request = null; this.nextAction = 'query'; this.failures = 0; this.lastPhase = 0;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }
  schedule(delay) {
    if (!this.active) return;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.tick(); }, Math.max(0, delay));
  }
  async tick() {
    this.answered=false;
    const check=this.checking={};
    try { return await this.checkActivity(); }
    finally {
      if(this.checking===check){
        this.checking=null;
        this.checkCount=(this.checkCount||0)+1;
      }
    }
  }
  async checkActivity() {
    if (!this.active) return;
    const epoch = this.epoch, now = this.clock.now(), window = activityWindow(now);
    if (this.allowed && !this.allowed(window.kind)) {
      this.request = null; this.nextAction = 'query';
      this.schedule(activityWindow(window.end).start - now + 1500); return;
    }
    if (!window.active || this.completed.has(window.key)) {
      this.request = null; this.nextAction = 'query'; this.lastPhase = 0;
      const next = this.completed.has(window.key) ? activityWindow(window.end) : window;
      this.schedule(next.start - now + 1500); return;
    }
    if (this.eventKey !== window.key) {
      this.eventKey = window.key; this.request = null; this.nextAction = 'query'; this.failures = 0; this.lastPhase = 0;
      for (const key of this.completed) if (Number(key.split(':')[1]) < now - DAY) this.completed.delete(key);
    }
    const claim=()=>this.priority.claim('仙界',()=>this.active&&epoch===this.epoch&&this.clock.now()<window.end&&!this.completed.has(window.key),window.kind,window.key);
    if(this.priority&&this.nextAction!=='query'&&!this.request?.submitted&&!claim()){
      this.request=null;this.nextAction='query';
      this.schedule(3000);return;
    }
    const progress = this.progressFor(window.key);
    // A queued sign-up must never survive the ten-minute registration deadline.
    if (this.nextAction === 'signup' && now >= window.signupEnd) this.nextAction = 'query';
    const request = this.request || (this.request = {
      action: this.nextAction, token: crypto.randomBytes(12).toString('hex'), polls: 0, counted: false
    });
    if (request.action === 'enter' && !request.counted && progress.enterAttempts >= MAX_ENTER_ATTEMPTS) {
      return this.finish(window, '已补试进入 ' + MAX_ENTER_ATTEMPTS + ' 次仍未确认进场，停止本场自动重试，请手动检查');
    }
    try {
      let result;
      for (const contextId of this.contexts()) {
        if (request.contextId !== undefined && request.contextId !== contextId) continue;
        const sending = request.submitted ? 'state' : request.action;
        // A late auto-enable response can leave the game armed after a manual stop.
        if(sending==='auto')progress.mayAutoEnter=true;
        // Count every newly dispatched enter attempt once (not on follow-up state polls)
        // so failed, timed-out, or thrown enter attempts cannot bypass MAX_ENTER_ATTEMPTS.
        if (sending === 'enter' && !request.counted) {
          this.entering=window.key;
          request.counted = true;
          progress.enterAttempts++;
          if (progress.enterAttempts === 1) {
            this.log('仙界自动参加：活动已开场，尝试自动进入场景');
          } else if (progress.enterAttempts === 3 || progress.enterAttempts === 6 || progress.enterAttempts % 5 === 0) {
            this.log('仙界自动参加：尚未确认进入（可能服务器拥堵），继续自动补试（第 ' + progress.enterAttempts + ' 次）');
          }
        }
        const response = await this.api.sendCommand('Runtime.evaluate', {
          contextId, returnByValue: true,
          expression: '(' + callFairy.toString() + ')(' + JSON.stringify(window.kind) + ',' + JSON.stringify(sending) + ',' + JSON.stringify(request.token) + ')'
        });
        if (!this.active || epoch !== this.epoch) return;
        const value = response.result?.value;
        if (value && value.status !== 'unsupported') { result = value; request.contextId = contextId; request.submitted = true; break; }
      }
      if (result?.status === 'pending' && ++request.polls < 30) { this.schedule(500); return; }
      this.request = null; this.nextAction = 'query';
      if (result?.status === 'entered') return this.finish(window, '已确认进入，停止本场检查',true);
      if (result?.status !== 'ok') return this.retry(window);
      if (request.action !== 'query') {
        if (request.action === 'signup') {
          this.log('仙界自动参加：报名请求成功，重新确认报名状态');
          this.schedule(1000); return;
        }
        if (request.action === 'auto') {
          if (progress.autoArmed) {
            this.log('仙界自动参加：检测到自动进入已重置（可能因掉线或刷新），已重新请求开启');
          } else {
            progress.autoArmed = true;
            this.log('仙界自动参加：已请求开启游戏自动进入，重新确认状态');
          }
          this.schedule(1000); return;
        }
        if (request.action === 'enter') {
          this.schedule(PHASE2_ENTER_RECHECK_MS); return;
        }
        this.schedule(1000); return;
      }
      const state = result.state;
      if (!validState(state)) return this.retry(window);
      this.failures = 0;
      this.answered=true;
      this.lastPhase = state.phase;
      progress.mayAutoEnter=state.player===1&&state.auto&&(state.phase===1||state.phase===2);
      if (state.phase === 1 && progress.mayAutoEnter) progress.autoArmed = true;
      const action = decide(window, state, this.clock.now());
      if (action === 'done') return this.finish(window, state.entered ? '已确认进入，停止本场检查' : '本场已不允许参加，停止检查',state.entered);
      if (state.phase === 2 && progress.enterAttempts >= MAX_ENTER_ATTEMPTS) {
        return this.finish(window, '已补试进入 ' + MAX_ENTER_ATTEMPTS + ' 次仍未确认进场，停止本场自动重试，请手动检查');
      }
      // Game-side auto-entry can move the player without a command from the launcher.
      // Hold the daily boundary even if a previous session already set the checkbox.
      if (this.priority && action === 'wait') {
        if (progress.mayAutoEnter) claim();
        else if (state.phase === 2 && state.busy) {
          // In phase 2, decide() returns wait only for an eligible but busy
          // participant. A spring can block transport until we close it.
          // Leave nextAction as query to recheck eligibility after returning.
          const scene = await this.priority.ui.read();
          if (!this.active || epoch !== this.epoch) return;
          if (scene === 'spring') claim();
        }
      }
      this.nextAction = action === 'wait' ? 'query' : action;
      if (action !== 'wait') {
        this.schedule(1000);
      } else if (state.phase === 1 && state.player === 1 && state.auto) {
        // Guard against silent auto-enter resets during the 10-minute wait,
        // tightening cadence within 45s of opening to transition cleanly into phase 2.
        const remainMs = state.open > state.now ? (state.open - state.now) * 1000 : 0;
        let delay;
        if (remainMs === 0) delay = PHASE1_NEAR_OPEN_MS;
        else if (remainMs <= PHASE1_NEAR_OPEN_SEC * 1000) delay = Math.min(PHASE1_NEAR_OPEN_MS, Math.max(1500, remainMs + 1500));
        else delay = Math.min(PHASE1_RECHECK_MS, remainMs - PHASE1_NEAR_OPEN_SEC * 1000 + 500);
        this.schedule(Math.max(1500, delay));
      } else if (state.phase === 2 && state.busy) {
        this.schedule(PHASE2_BUSY_RECHECK_MS);
      } else {
        this.schedule(15000);
      }
    } catch (_) { if (this.active && epoch === this.epoch) { this.request = null; this.nextAction = 'query'; this.retry(window); } }
  }
  retry(window) {
    const now = this.clock.now();
    const inOpenPhase = this.lastPhase === 2 || now >= window.signupEnd;
    if (++this.failures === 1) this.log('仙界自动参加：状态暂未就绪，活动时间内稍后重试');
    let backoff;
    if (inOpenPhase) {
      backoff = this.failures <= 5 ? PHASE2_RETRY_FAST_MS : PHASE2_RETRY_SLOW_MS;
    } else if (window.signupEnd - now <= 60000) {
      backoff = PHASE2_RETRY_SLOW_MS;
    } else {
      backoff = this.failures < 3 ? 15000 : 60000;
    }
    this.schedule(Math.min(backoff, Math.max(1000, window.end - now)));
  }
  finish(window, reason, entered=false) {
    if(entered&&this.priority&&!this.priority.observeEntry('仙界',window.kind,window.key)){
      // A different owner or a hidden tab may still be busy. Keep checking this window.
      this.request=null;this.nextAction='query';this.schedule(3000);return;
    }
    this.entering=null;
    this.progressFor(window.key).mayAutoEnter=false;
    this.log('仙界自动参加：' + (window.kind === 'arena' ? '仙界竞技场，' : '仙界战场，') + reason);
    if(!entered)this.priority?.finish('仙界','idle');
    this.answered=true;
    this.completed.add(window.key); this.request = null; this.nextAction = 'query'; this.lastPhase = 0;
    this.schedule(activityWindow(window.end).start - this.clock.now() + 1500);
  }
}
function validState(s) {
  return !!s && [0, 1, 2, 3].includes(s.phase) && [0, 1, 2].includes(s.player) && [0, 1, 2].includes(s.camp) &&
    ['now', 'open', 'enterEnd', 'reconnectTimes'].every(k => Number.isFinite(s[k]) && s[k] >= 0) && s.now > 0 &&
    ['auto', 'entered', 'busy', 'signupPresent', 'reconnectTooLate'].every(k => typeof s[k] === 'boolean');
}
module.exports = { FairyActivity, activityWindow, decide, callFairy, validState, MAX_ENTER_ATTEMPTS };
