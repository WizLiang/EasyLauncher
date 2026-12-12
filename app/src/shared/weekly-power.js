'use strict';
(function () {
  const day = 86400000;
  function weekStart(now = Date.now()) {
    const local = new Date(now + 8 * 3600000);
    const monday = local.getTime() - ((local.getUTCDay() + 6) % 7) * day;
    return new Date(monday).toISOString().slice(0, 10);
  }

  function valid(value) {
    return Number.isSafeInteger(value) && value > 0 && value <= 9999999999;
  }

  function current(record, now = Date.now()) {
    if (!record || record.week !== weekStart(now) || !valid(record.base) || !valid(record.latest)) return null;
    return { week: record.week, base: record.base, latest: record.latest };
  }

  function record(previous, value, now = Date.now()) {
    if (!valid(value)) throw new Error('战力应为 1 至 10 位正整数');
    const stored = current(previous, now);
    return { week: weekStart(now), base: stored ? stored.base : value, latest: value };
  }

  function label(data, now = Date.now()) {
    const stored = current(data, now);
    if (!stored) return '';
    const delta = stored.latest - stored.base;
    return '本周战力 ' + (delta > 0 ? '+' : '') + delta;
  }

  const api = { weekStart, current, record, label };
  if (typeof module !== 'undefined') module.exports = api;
  else window.EasyWeeklyPower = api;
})();
