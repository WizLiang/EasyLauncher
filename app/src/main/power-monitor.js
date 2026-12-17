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
  const match = /^([oO]?[0-9]+):([0-9]+)$/.exec(raw);
  return match ? { uin:match[1], url:url.href, power:Number(match[2]) } : null;
}

const expression = '(' + sampleMovie.toString() + ')()';
async function readWeeklyPower(controller, timeoutMs = 5000) {
  const { readyContexts, api } = controller;
  if (readyContexts.size !== 1) return null;
  const [contextId] = readyContexts;
  let timeout, response;
  try {
    response = await Promise.race([
      api.sendCommand('Runtime.evaluate', {contextId, expression, returnByValue:true}),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('timeout')), timeoutMs); })
    ]);
  } finally { clearTimeout(timeout); }
  if (response?.exceptionDetails) throw Error('Flash evaluation failed');
  const sample = response?.result?.value;
  if (!valid(sample?.power) ||
      controller.readyContexts.size !== 1 || !controller.readyContexts.has(contextId) ||
      !controller.combatPowerKey(sample.uin, sample.url)) return null;
  return sample.power;
}

function startPowerMonitor({ controller, eligible, save, schedule = setTimeout, now = Date.now, timeoutMs = 5000 }) {
  let stopped = false, timer;
  const reported = new Set();
  async function poll() {
    if (stopped) return;
    let phase = '读取';
    try {
      if (!eligible()) return;
      const week = weekStart(now());
      const value = await readWeeklyPower(controller, timeoutMs);
      reported.delete(phase);
      if (!stopped && value !== null && eligible() && weekStart(now()) === week) {
        phase = '保存';
        await save(value, week);
        reported.delete(phase);
      }
    } catch (_) {
      // Never log raw renderer or persistence errors, which may contain role data.
      if (!stopped && !reported.has(phase)) {
        reported.add(phase);
        controller.log?.('每周最高战力：' + phase + '失败，将自动重试');
      }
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
