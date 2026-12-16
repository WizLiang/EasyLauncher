'use strict';
const { weekStart, valid } = require('../shared/weekly-power');

// Runs in the authenticated game frame, including inside the QQ hall.
// Return only the identity and zone needed by the existing #71 role check.
function sampleMovie() {
  const movies = [...document.querySelectorAll('object,embed')].filter(m => typeof m.easyCombatPower === 'function');
  if (movies.length !== 1) return null;
  const url = new URL(location.href);
  const zone = url.searchParams.get('sServerID') || url.searchParams.get('zone_id');
  if (!/^\d{1,8}$/.test(zone || '')) return null;
  url.search = '?sServerID=' + zone;
  url.hash = '';
  const raw = movies[0].easyCombatPower('weekly', '');
  if (typeof raw !== 'string' || raw.length > 32) return null;
  const match = /^([0-9]+):([0-9]+)$/.exec(raw);
  return match ? { uin:match[1], url:url.href, power:Number(match[2]) } : null;
}

const expression = '(' + sampleMovie.toString() + ')()';
async function readWeeklyPower(controller) {
  const { readyContexts, api } = controller;
  if (readyContexts.size !== 1) return null;
  const [contextId] = readyContexts;
  const response = await api.sendCommand('Runtime.evaluate', {contextId, expression, returnByValue:true});
  const sample = response?.result?.value;
  if (response?.exceptionDetails || !valid(sample?.power) ||
      controller.readyContexts.size !== 1 || !controller.readyContexts.has(contextId) ||
      !controller.combatPowerKey(sample.uin, sample.url)) return null;
  return sample.power;
}

function startPowerMonitor({ controller, eligible, save, schedule = setTimeout, now = Date.now }) {
  let stopped = false, timer;
  async function poll() {
    if (stopped) return;
    try {
      if (!eligible()) return;
      const week = weekStart(now());
      const value = await readWeeklyPower(controller);
      if (!stopped && value !== null && eligible() && weekStart(now()) === week) save(value, week);
    } catch (_) {
      // A detached frame or failed write must not interfere with login. Retry next tick.
    } finally {
      if (!stopped) timer = schedule(poll, 1000);
    }
  }
  timer = schedule(poll, 1000);
  return () => { stopped = true; clearTimeout(timer); };
}

// Keep one sampler across all tabs. A role reset invalidates pending reads.
function foregroundPower(activeId, start = startPowerMonitor) {
  const roles = new Map();
  let current, stop;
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
module.exports = { startPowerMonitor, readWeeklyPower, foregroundPower };
