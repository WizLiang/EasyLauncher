'use strict';

function sampleMovie() {
  const movies = [...document.querySelectorAll('object,embed')]
    .filter(movie => typeof movie.easyCombatPower === 'function');
  if (movies.length !== 1) return null;
  const raw = movies[0].easyCombatPower('currency', '');
  if (typeof raw !== 'string' || raw.length > 512) return null;
  try {
    const sample = JSON.parse(raw);
    const url = new URL(location.href);
    const zone = url.searchParams.get('sServerID') || url.searchParams.get('zone_id');
    if (!/^\d{1,8}$/.test(zone || '')) return null;
    url.search = '?sServerID=' + zone;
    url.hash = '';
    return { ...sample, url: url.href };
  } catch (_) {
    return null;
  }
}

const expression = '(' + sampleMovie.toString() + ')()';

async function readCurrency(controller, timeoutMs = 5000) {
  const { readyContexts, api } = controller;
  if (readyContexts.size !== 1) return null;
  const [contextId] = readyContexts;
  let timer;
  try {
    const response = await Promise.race([
      api.sendCommand('Runtime.evaluate', {
        contextId, expression, returnByValue: true
      }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); })
    ]);
    if (response?.exceptionDetails) throw Error('余额查询失败');
    const sample = response?.result?.value;
    if (!sample || controller.readyContexts.size !== 1 || !controller.readyContexts.has(contextId)) return null;
    return sample;
  } finally {
    clearTimeout(timer);
  }
}

function validAmount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function startCurrencyMonitor({
  controller,
  eligible,
  onChange,
  onRecorded = () => {},
  onError = () => {},
  session = { baselines: new Map() },
  schedule = setTimeout,
  now = Date.now,
  pollInterval = 3000,
  timeoutMs = 5000
}) {
  let stopped = false;
  let timer;
  let inFlight;
  const { baselines } = session;
  let failed = false;

  async function sampleBalances() {
    if (stopped || !eligible()) return;
    const sample = await readCurrency(controller, timeoutMs);
    if (stopped || !sample || !eligible()) return;
    const key = controller.currencyKey?.(sample.uin, sample.url) ||
      controller.combatPowerKey?.(sample.uin, sample.url);
    if (!key) return;
    failed = false;
    // Both amounts came from one snapshot, even if the first write crosses midnight.
    const timestamp = now();
    const next = { ...baselines.get(key) };
    let recorded = false;
    for (const currency of ['money', 'dianquan']) {
      const oldValue = next[currency], newValue = sample[currency];
      if (!validAmount(newValue) || oldValue === newValue) continue;
      if (validAmount(oldValue)) {
        try {
          if (await onChange(key, { currency, oldValue, newValue, timestamp }) === null) continue;
          recorded = true;
        } catch (_) {
          // Keep the previous value so the next poll retries this change.
          continue;
        }
      }
      next[currency] = newValue;
    }
    baselines.set(key, next);
    // Both currencies can change together. Notify only after the writes settle.
    if (recorded) onRecorded();
  }

  function poll() {
    if (stopped || inFlight) return inFlight;
    clearTimeout(timer);
    // A fast tab switch may leave a previous write for this role in progress.
    // Finish it before comparing the first sample after returning to the tab.
    inFlight = Promise.resolve(session.pending).then(sampleBalances).catch(() => {
      if (!stopped && !failed) onError();
      failed = true;
    }).finally(() => {
      if (session.pending === inFlight) delete session.pending;
      inFlight = null;
      if (!stopped) timer = schedule(poll, pollInterval);
    });
    session.pending = inFlight;
    return inFlight;
  }

  session.refresh = () => {
    if (inFlight) return inFlight;
    const time = now();
    if (time - session.lastRefresh < 500) return;
    session.lastRefresh = time;
    return poll();
  };
  timer = schedule(poll, 0);
  return () => {
    stopped = true;
    delete session.refresh;
    clearTimeout(timer);
  };
}

function foregroundCurrency(activeId, start = startCurrencyMonitor) {
  const roles = new Map();
  let current;
  let stop;

  function sync(reset = false) {
    const next = roles.get(activeId());
    if (!reset && next === current) return;
    if (stop) stop();
    if (reset) {
      // Replace the map instead of clearing it. A pending write can still finish
      // against its old map, but cannot repopulate balances after opt-out.
      for (const { session } of roles.values()) {
        session.baselines = new Map();
        delete session.lastRefresh;
      }
    }
    current = next;
    stop = next ? start(next) : null;
  }

  function bind(options) {
    const id = options.guest.id;
    // Only live bindings of the same confirmed character share balances and
    // pending writes. The last unbind releases the session without a global cache.
    const peer = options.roleKey && [...roles.values()].find(
      role => role.guest.id !== id && role.roleKey === options.roleKey
    );
    const binding = { ...options, session: peer?.session || { baselines: new Map() } };
    roles.set(id, binding);
    sync();
    return () => {
      if (roles.get(id) !== binding) return;
      roles.delete(id);
      sync();
    };
  }

  function refresh(id) {
    if (current && current.guest.id === id && activeId() === id) return current.session.refresh?.();
  }

  return { bind, sync, refresh };
}

module.exports = {
  readCurrency,
  startCurrencyMonitor,
  foregroundCurrency,
  sampleMovie
};
