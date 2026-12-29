'use strict';

// Decisions only. No UI, names, clicks, timers or game access. A move requires
// evidence of a new position, and refresh requires a new set of list objects.
function searchPlan() {
  let phase = 'first', quota, batch, view, limit, previous, probes = 0;
  let ended = false, started, expectedAt = 0, lastAt = -1, blocked;
  const finish = (state, reason, row) => {
    ended = true;
    return row === undefined ? {state, reason} : {state, reason, row};
  };
  const stop = reason => finish('stopped', reason);
  function wait(at, reason, delay = 200) {
    expectedAt = at + delay;
    return {state:'waiting', reason, delay};
  }
  function issue(at, action, next, delay) {
    phase = next;
    started = at;
    expectedAt = at + delay;
    return {state:'move', action, delay};
  }
  function position(snapshot) {
    const {scroll, first} = snapshot.paging;
    return first || (scroll === 'fixed' ? 1 : undefined);
  }
  let verified;
  return function observe(frame) {
    verified = null;
    const plan = decide(frame);
    if (verified) plan.verified = verified;
    return plan;
  };
  function decide(frame) {
    if (ended) return {state:'ended'};
    if (!frame) return stop('closed');
    const {at, result, controls, stable} = frame;
    if (!Number.isSafeInteger(at) || at < 0 || at < lastAt) return stop('clock');
    lastAt = at;
    if (at < expectedAt) return wait(at, 'settling', expectedAt-at);
    if (result?.state !== 'list' || !result.paging || !controls) return stop('closed');
    // A read-only view may match the current screen, but can neither move
    // nor acknowledge a previous move. Never switch modes mid-search.
    if (controls.blocked) {
      if (view !== undefined || (blocked && blocked !== controls.blocked)) return stop('changed');
      blocked = controls.blocked;
    } else {
      if (blocked || !Number.isInteger(controls.view) || controls.view < 1 ||
          !Number.isInteger(controls.batch) || controls.batch < 1) return stop('changed');
      if (view === undefined) { view = controls.view; batch = controls.batch; }
      if (view !== controls.view || controls.batch < batch ||
          (phase !== 'refreshing' && controls.batch !== batch)) return stop('changed');
    }
    if (result.remaining === 0) return stop('empty');
    if (!Number.isInteger(result.remaining) || result.remaining < 1 || result.remaining > 3 ||
        (quota !== undefined && quota !== result.remaining)) return stop('quota');
    quota = result.remaining;
    if (started === undefined) started = at;
    if (at - started >= (phase === 'cooldown' ? 15000 : 4000)) return stop('noProgress');
    if (!stable) {
      // Only consecutive stable observations of this single screen count.
      if (phase === 'first') probes = 0;
      return wait(at,'settling');
    }
    const {rows, signals, paging, preferred} = result;
    const {scroll, total} = paging;
    const first = position(result);
    if (!Array.isArray(rows) || (!rows.length && (total !== 0 || scroll !== 'fixed')) || rows.length > 3 ||
        signals?.names !== rows.length || rows.some(r => !r.name)) return stop('incomplete');
    if (phase === 'refreshing') {
      if (controls.batch === batch) return wait(at,'oldList');
      verified = 'refresh';
      batch = controls.batch;
      probes = 0;
      started = at;
      phase = 'first';
    }
    if (phase === 'first') {
      limit = total;
      if (!blocked && (scroll === 'middle' || scroll === 'bottom')) {
        if (!controls.scroll || !first || !total) return stop('scroll');
        previous = first;
        return issue(at,'up','returning',200);
      }
    } else if (limit !== total) return stop('changed');
    if (phase === 'returning') {
      if (scroll !== 'top') {
        if (first === previous || first === undefined) return wait(at,'turning');
        if (first >= previous || !controls.scroll) return stop('scroll');
        verified = 'up';
        previous = first;
        return issue(at,'up','returning',200);
      }
      if (first !== 1) return stop('scroll');
      verified = 'up';
      phase = 'first';
    }
    if (phase === 'turning') {
      if (first === previous.first || (first === undefined && scroll === previous.scroll))
        return wait(at,'turning');
      if (first === undefined || !previous.first || first < previous.first ||
          first > previous.first + previous.length || !['bottom','middle'].includes(scroll)) return stop('gap');
      verified = 'down';
      phase = 'later';
    }
    if (phase === 'cooldown' && (first !== previous.first || scroll !== previous.scroll)) return stop('changed');
    // Match before inspecting navigation controls. An unreadable reward on
    // a matching name must never be treated as a confirmed coupon.
    if (rows.some(r => r.filtered && r.reward === 'unknown')) return stop('reward');
    if (Number.isInteger(preferred)) {
      const row = rows[preferred];
      if (!row?.match || row.ambiguous) return stop('ambiguous');
      return finish('found',row.partial ? 'partial' : 'matched',preferred+1);
    }
    if (rows.some(r => r.match !== null)) return stop('ambiguous');
    if (blocked) return stop(blocked);
    if (scroll === 'top' || scroll === 'middle') {
      if (!controls.scroll || !first || !total || first+rows.length-1 >= total) return stop('scroll');
      previous = {first, scroll, length:rows.length};
      return issue(at,'down','turning',200);
    }
    if (scroll === 'unseen' || scroll === 'fixed') {
      if (++probes < 3) return wait(at,'probe');
      if (total !== rows.length) return stop('scroll');
    } else if (scroll !== 'bottom' || !first || first+rows.length-1 !== total) return stop('scroll');
    if (paging.refresh !== 'control' || controls.refresh === 'missing') return stop('refresh');
    if (controls.refresh === 'disabled') {
      if (phase !== 'cooldown') started = at;
      previous = {first,scroll};
      phase = 'cooldown';
      return wait(at,'cooldown',400);
    }
    if (controls.refresh !== 'ready') return stop('refresh');
    return issue(at,'refresh','refreshing',1000);
  }
}
module.exports = { searchPlan };
