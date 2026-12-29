'use strict';

const {createHash, randomBytes} = require('crypto');
const {gameLocation} = require('./credentials');
const {preferences, summarize, diagnostic} = require('./escort-watch');
const {searchPlan} = require('./escort-search-plan');

const bridges = new WeakMap();
const marker = 'EASY_LIST_0000000000000000000000';
function browseBridge(contents) {
  const gate = randomBytes(16).toString('hex');
  const bytes = Buffer.from(require('./escortbrowse-adapter.json').abc, 'base64');
  const at = bytes.indexOf(marker);
  if (at < 0 || bytes.lastIndexOf(marker) !== at || gate.length !== marker.length)
    throw Error('劫掠列表组件格式不匹配');
  bytes.write(gate, at, marker.length, 'ascii');
  if (contents) bridges.set(contents, gate);
  return bytes;
}

const stop = reason => ({state:'stopped', reason});
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 0x7fffffff;
const readOnlyReasons = new Set(['owner','layout','provider','entries','controls','unbound','inactive']);
function frame(value) {
  if (typeof value !== 'string' || value.length > 32768) return null;
  let f;
  try { f = JSON.parse(value); } catch { return null; }
  if (f?.raw?.state !== 'list' || !Array.isArray(f.raw.tags)) return null;
  const raw = JSON.stringify(f.raw);
  if (raw.length > 16384) return null;
  const state=v=>typeof v==='string' && /^covered[IE][SMTLX][RP][ZV][MN][UB][HF]$/.test(v) ? v : ['hidden','mouse','disabled','parent','children','rows','ready','missing','covered','coveredGroup','coveredSmall','coveredPaint','coveredDraw','bounds','outside','overflow','noHits','modal','outer','intercept','noReceiver','art','clip','skin','panel'].includes(v) ? v : 'unknown';
  if (f.blocked !== undefined) {
    if (!readOnlyReasons.has(f.blocked)) return null;
    return {blocked:f.blocked, raw, listState:state(f.listState), buttonState:state(f.buttonState)};
  }
  if (!positive(f.view) || !positive(f.batch) || !positive(f.revision) ||
      typeof f.scroll !== 'boolean' || !['missing','disabled','ready'].includes(f.refresh)) return null;
  // A scrollbar can still say "top" while recycled labels have lost their
  // binding. A stable name is useful, but cannot acknowledge or start a move.
  const roles = f.raw.tags.filter(t => t?.kind === 'role');
  if (roles.some(t => t.slot === undefined)) return {blocked:'scroll', raw};
  const stamps = roles.length <= 3 ? roles.filter(t => typeof t.value === 'string').map(t => ({
    slot:t.slot, name:createHash('sha256').update(t.value.normalize('NFC')).digest('hex')
  })) : [];
  const mode=f.scroll && ['index','percent'].includes(f.mode) ? f.mode : f.scroll ? 'wheel' : 'noWheel';
  return {view:f.view, batch:f.batch, revision:f.revision, scroll:f.scroll, refresh:f.refresh, raw, mode, stamps,
    flags:Number.isInteger(f.flags) && f.flags>=0 && f.flags<=255 ? f.flags : undefined,
    listState:state(f.listState), buttonState:state(f.buttonState)};
}

// EasyLayout recycles its cells. An updated position may precede the text
// redraw. Within one batch, overlapping slots must keep their labels and a
// new slot cannot inherit a label from the previous screen. Discard these
// per-screen digests on refresh or cancellation, and never log or return them.
function labelsSettled(before, after) {
  if (!before) return true;
  if (!after?.length) return false;
  return after.every(row => {
    const overlap = before.find(old => old.slot === row.slot);
    return overlap ? overlap.name === row.name : !before.some(old => old.name === row.name);
  });
}

// The renderer cannot select an action or a row in the movie. The main
// process supplies only a fixed operation or a verified slot, never names.
function command(job, action, revision, deadline) {
  const args = [job.gate,action,revision,deadline].map(v => JSON.stringify(v)).join(',');
  const expression = `(() => {
    if ((${gameLocation.toString()})(location.href)?.zone !== ${JSON.stringify(job.zone)}) return null;
    const movies = [...document.querySelectorAll('object,embed')].filter(m => typeof m.easyEscortBrowse === 'function');
    if (movies.length !== 1) return null;
    return movies[0].easyEscortBrowse(${args});
  })()`;
  return {contextId:job.context, expression, returnByValue:true};
}

// The foreground panel requests each observation. The only unattended
// timer in the main process discards an abandoned job and its local terms.
class EscortSearch {
  constructor(now = Date.now) {
    this.now = now;
    this.jobs = new WeakMap();
    this.pending = new WeakMap();
    this.lastRefresh = new WeakMap();
  }

  cancel(controller) {
    const job = this.jobs.get(controller);
    if (!job) return;
    this.jobs.delete(controller);
    clearTimeout(job.expiry);
    job.prefs = null;
    job.turn = null;
  }

  async call(controller, job, action, revision) {
    const args = command(job, action, revision, this.now()+1200);
    const request = {context:job.context};
    let timer;
    try {
      const promise = controller.api.sendCommand('Runtime.evaluate', args);
      this.pending.set(controller, request);
      const response = await Promise.race([
        Promise.resolve(promise).finally(() => {
          if (this.pending.get(controller) === request) this.pending.delete(controller);
        }),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 1800); })
      ]);
      if (!response || response.exceptionDetails) return null;
      return response.result?.value;
    } catch { return null; }
    finally { clearTimeout(timer); }
  }

  async run(controller, binding, current, request) {
    const {action, id} = request || {};
    if (!positive(id)) return stop('changed');
    let job = this.jobs.get(controller);
    if (job && job.binding !== binding && job.id === id) {
      this.cancel(controller);
      return stop('changed');
    }
    if (action === 'stop') {
      if (job?.id === id && job.binding === binding) this.cancel(controller);
      return stop('manual');
    }
    const [context] = controller.readyContexts;
    const gate = bridges.get(controller.contents);
    if (action === 'start') {
      if (job) return stop('busy');
      const prefs = preferences(request.options);
      if (!prefs?.terms.length || prefs.terms.some(term => !/[^\p{Z}\p{Cf}\p{Cc}\p{M}]/u.test(term.normalize('NFKC'))))
        return stop('options');
      const zone = binding.key.split(':')[1];
      if (!gate || !/^\d{1,8}$/.test(zone)) return stop('unavailable');
      if (this.pending.get(controller)?.context === context) return stop('pending');
      const transferOnce = request.options.transferOnce === true && prefs.exact;
      job = {transferOnce, id, context, zone, binding, gate, prefs, observe:searchPlan(), due:0, round:1, verified:new Set()};
      this.jobs.set(controller, job);
    } else if (action !== 'step' || !job || job.id !== id || job.binding !== binding) return stop('changed');
    const active = () => this.jobs.get(controller) === job && current() &&
      bridges.get(controller.contents) === job.gate && controller.readyContexts.size === 1 &&
      controller.readyContexts.has(job.context) && controller.officialGameContexts.has(job.context);
    const finish = reply => {
      if (this.jobs.get(controller) === job) this.cancel(controller);
      return reply;
    };
    if (job.busy) return finish(stop('pending'));
    job.busy = true;
    try {
      if (!active()) return finish(stop('changed'));
      const now = this.now();
      // System sleep or a clock adjustment can race the expiry timer. Never
      // let a delayed renderer resume a previous list or wait hours to retry.
      if (job.lastAt !== undefined && (now < job.lastAt || now-job.lastAt >= 10000))
        return finish(stop('clock'));
      job.lastAt = now;
      if (now < job.due) return {state:'waiting', reason:'settling', delay:job.due-now};
      clearTimeout(job.expiry);
      job.expiry = setTimeout(() => {
        if (this.jobs.get(controller) === job) this.cancel(controller);
      }, 10000);
      job.expiry.unref?.();
      const f = frame(await this.call(controller, job, 'look', 0));
      if (!active()) return finish(stop('changed'));
      if (!f || (!f.blocked && f.revision <= (job.revision || 0))) {
        controller.log?.('劫掠查找 读取=invalid');
        return finish(stop('unavailable'));
      }
      const snapshot = summarize(f.raw, job.prefs);
      if (job.previous === undefined) {
        const nav = f.blocked || f.mode;
        const extra = f.blocked && f.blocked !== 'inactive' ? '' : ' 列表控件=' + f.listState + ' 刷新控件=' + f.buttonState;
        controller.log?.('劫掠查找 导航=' + nav + ' 刷新状态=' + (f.refresh || 'unknown') + extra +
          (f.flags===undefined ? '' : ' 翻页特征='+f.flags) + ' ' + diagnostic(snapshot));
      }
      if (!f.blocked) job.revision = f.revision;
      const fingerprint = createHash('sha256').update(JSON.stringify([f.blocked,f.view,f.batch,f.scroll,f.mode,f.flags,f.refresh,f.raw])).digest('hex');
      const at = this.now();
      if (at < now || at-now > 1800) return finish(stop('clock'));
      // A transient cover may appear while the panel opens. Before any
      // navigation, wait read-only for the exact same rows to become usable.
      // Never use a blocked observation as a movement acknowledgement.
      const covered = f.blocked === 'inactive' && f.listState.startsWith('covered') && f.buttonState.startsWith('covered');
      if (!job.awaiting && (job.cover || (!job.revision && covered))) {
        const digest = createHash('sha256').update(f.raw).digest('hex');
        if (!job.cover) job.cover = {digest, at};
        if (job.cover.digest !== digest || (f.blocked && !covered))
          return finish(stop('changed'));
        if (at-job.cover.at >= 2400) return finish({...stop('inactive'), round:job.round, result:snapshot});
        if (covered && !Number.isInteger(snapshot.preferred) && snapshot.remaining > 0) {
          job.previous = null;
          job.lastAt = at;
          job.due = at+400;
          return {state:'waiting', reason:'covered', round:job.round, delay:400};
        }
        job.cover = null;
      }
      // More than three labels cannot be one screen. Do not feed stale
      // labels to the planner or wait for a generic navigation timeout.
      if (job.turn && snapshot.signals?.names > 3 && fingerprint === job.previous)
        return finish({...stop('incomplete'), round:job.round});
      const settled = labelsSettled(job.turn, f.stamps);
      // A recycled EasyLayout may briefly expose only its wheel listener
      // after refresh. On the native non-display scrollbar this listener
      // does not turn pages. Wait for consistent slots and a real pager.
      const nativeBar = 1 | 2 | 4 | 8 | 16 | 32 | 128;
      const waitForBar = f.mode === 'wheel' && f.flags === nativeBar &&
        snapshot.paging?.total > 3 && (snapshot.paging.scroll !== 'top' ||
          !Number.isInteger(snapshot.preferred));
      const plan = job.observe({at, result:snapshot, controls:f,
        stable:!waitForBar && settled && fingerprint === job.previous});
      if (waitForBar && plan.reason === 'noProgress') plan.reason = 'scroll';
      job.previous = fingerprint;
      // Only a stable, validated change counts. One diagnostic per direction
      // per search, without labels, roster positions or the match outcome.
      if (plan.verified) {
        if (!job.verified.has(plan.verified)) {
          job.verified.add(plan.verified);
          controller.log?.('劫掠查找 回读=' + plan.verified + ' 状态=confirmed');
        }
        job.awaiting = null;
      } else if (job.awaiting && plan.state === 'stopped') {
        const detail = job.method ? ' 发出=' + job.method + ' 当前=' + (f.mode || 'blocked') : '';
        controller.log?.('劫掠查找 回读=' + job.awaiting + ' 状态=unconfirmed' + detail);
      }
      const reply = {state:plan.state, reason:plan.reason, round:job.round, result:snapshot};
      if (!settled) {
        delete reply.result;
        if (plan.state === 'waiting') reply.reason = 'turning';
      }
      if (plan.state === 'found') {
        reply.row = plan.row;
        if (!job.transferOnce) return finish(reply);
        job.transferOnce = false;
        const row = snapshot.rows[plan.row-1];
        if (row.cost || !row.free) return finish(reply);
        reply.transfer = 'manual';
        const target = job.prefs.terms[row.match-1];
        if (!settled || f.blocked || plan.reason !== 'matched' || snapshot.preferred !== plan.row-1 ||
            !row.zone || row.attack !== 'listener' || row.reward === 'unknown' ||
            !/^[0-9]{1,6}区-.+$/u.test(target)) return finish(reply);
        // Select by exact bound label, never a renderer-supplied row or slot.
        const tags = JSON.parse(f.raw).tags;
        const roles = tags.filter(t => t.kind === 'role');
        const matches = roles.filter(t => t.value === target);
        const slot = matches[0]?.slot;
        if (matches.length !== 1 || !Number.isInteger(slot) || slot < 0 || slot > 999 ||
            roles.filter(t => t.slot === slot).length !== 1 || !active()) return finish(reply);
        const sent = await this.call(controller, job, 'transfer'+slot, f.revision);
        reply.transfer = sent === 'sent' || sent === 'manual' ? sent : 'uncertain';
        return finish(reply);
      }
      if (plan.state === 'stopped') return finish(reply);
      if (plan.state === 'move') {
        if (f.blocked || !active()) return finish(stop('changed'));
        if (plan.action === 'refresh') {
          if (at - (this.lastRefresh.get(controller) ?? -Infinity) < 1000) return finish(stop('cooldown'));
          this.lastRefresh.set(controller, at);
        }
        const sent = await this.call(controller, job, plan.action, f.revision);
        if (!active()) return finish(stop('changed'));
        if (sent !== 'sent') {
          controller.log?.('劫掠查找 回读=' + plan.action + ' 状态=rejected');
          return finish(stop('unconfirmed'));
        }
        job.method = f.flags === nativeBar ? f.mode : null;
        job.awaiting = plan.action;
        job.previous = null;
        job.turn = plan.action === 'refresh' ? null : f.stamps;
        reply.reason = plan.action;
        reply.state = 'waiting';
        if (plan.action === 'refresh') job.round++;
        // Screen contents prior to a move are no longer current.
        delete reply.result;
      } else if (plan.state !== 'waiting') return finish(stop('changed'));
      job.lastAt = this.now();
      if (job.lastAt < at || job.lastAt-at > 1800) return finish(stop('clock'));
      job.due = job.lastAt + plan.delay;
      return {...reply, delay:plan.delay};
    } catch { return finish(stop('unavailable')); }
    finally { job.busy = false; }
  }
}

module.exports = {browseBridge, EscortSearch};
