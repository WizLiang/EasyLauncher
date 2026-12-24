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
    if (response?.exceptionDetails) return null;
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
  schedule = setTimeout,
  pollInterval = 3000,
  timeoutMs = 5000
}) {
  let stopped = false;
  let timer;
  const baselines = new Map();

  async function poll() {
    if (stopped) return;
    try {
      if (eligible()) {
        const sample = await readCurrency(controller, timeoutMs);
        if (!stopped && sample && eligible()) {
          const key = controller.currencyKey?.(sample.uin, sample.url) ||
            controller.combatPowerKey?.(sample.uin, sample.url);
          if (key) {
            const current = { money: sample.money, dianquan: sample.dianquan };
            const previous = baselines.get(key);
            if (previous) {
              const next = { ...previous };
              for (const currency of ['money', 'dianquan']) {
                const oldValue = previous[currency];
                const newValue = current[currency];
                if (validAmount(oldValue) && validAmount(newValue) && oldValue !== newValue) {
                  try {
                    await onChange(key, { currency, oldValue, newValue });
                    next[currency] = newValue;
                  } catch (_) {
                    // Keep the previous value so the next poll retries this change.
                  }
                } else if (validAmount(newValue)) {
                  next[currency] = newValue;
                }
              }
              baselines.set(key, next);
            } else {
              baselines.set(key, current);
            }
          }
        }
      }
    } catch (_) {
      // Polling errors are expected while Flash is loading; retry silently.
    } finally {
      if (!stopped) timer = schedule(poll, pollInterval);
    }
  }

  timer = schedule(poll, pollInterval);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function foregroundCurrency(activeId, start = startCurrencyMonitor) {
  const roles = new Map();
  let current;
  let stop;

  function sync() {
    const next = roles.get(activeId());
    if (next === current) return;
    if (stop) stop();
    current = next;
    stop = next ? start(next) : null;
  }

  function bind(options) {
    const id = options.guest.id;
    roles.set(id, options);
    sync();
    return () => {
      if (roles.get(id) !== options) return;
      roles.delete(id);
      sync();
    };
  }

  return { bind, sync };
}

module.exports = {
  readCurrency,
  startCurrencyMonitor,
  foregroundCurrency,
  sampleMovie
};
