'use strict';
(function () {
  const day = 86400000;
  function weekStart(now = Date.now()) {
    const local = new Date(now + 8 * 3600000);
    const monday = local.getTime() - ((local.getUTCDay() + 6) % 7) * day;
    return new Date(monday).toISOString().slice(0, 10);
  }

  function valid(value) {
    return Number.isInteger(value) && value >= 1000 && value <= 9999999;
  }

  function current(data, now = Date.now()) {
    if (!data) return null;
    const week = weekStart(now);
    const same = data.week === week;
    const peak = same && valid(data.peak) ? data.peak : null;
    const last = same ? data.previous : data.week === weekStart(now - 7*day) ? data.peak : null;
    const previous = valid(last) ? last : null;
    return peak || previous ? { week, peak, previous } : null;
  }

  function record(data, value, now = Date.now()) {
    if (!valid(value)) throw new Error('战力数值无效');
    const stored = current(data, now);
    return { week: weekStart(now), peak: Math.max(value, stored?.peak || 0), previous: stored?.previous || null };
  }

  function label(data, now = Date.now()) {
    const stored = current(data, now);
    if (!stored) return '';
    if (!stored.peak) return '上周最高 ' + stored.previous;
    const prefix = '本周最高 ' + stored.peak;
    if (!stored.previous) return prefix + ' · 暂无对比';
    const delta = stored.peak - stored.previous;
    if (delta < 0) return prefix + ' · 未达上周最高';
    return prefix + (delta === 0 ? ' · 持平' : ' · +' + delta);
  }

  const api = { weekStart, valid, current, record, label };
  if (typeof module !== 'undefined') module.exports = api;
  else window.EasyWeeklyPower = api;
})();
