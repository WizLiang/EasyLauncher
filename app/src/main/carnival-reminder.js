'use strict';

// Bound to one authenticated game tab. The Flash page supplies numbers only;
// never let a remote page choose notification text, a tab, or a destination.
function carnivalReminder({ threshold, send }, now = Date.now) {
  let until = 0, visible = null;
  function hide() {
    if (visible) send(null);
    visible = null;
  }
  function reset() {
    until = 0;
    hide();
  }
  function update(data) {
    const minimum = threshold();
    if (!Number.isFinite(minimum) || minimum < 2 || minimum > 4 ||
        !Array.isArray(data) || data.length !== 4 || !data.every(Number.isSafeInteger)) return hide();
    const [coupons, total, free, seconds] = data;
    const other = 11 - coupons;
    if (coupons < 1 || other < 0 || total < 6 + 2 * coupons + other ||
        total > 6 + 2 * coupons + 30 * other || free < 0 || free > 99999 ||
        seconds < 1 || seconds > 86400) return hide();
    // Compare before rounding for display. Reopening the same pool or drawing
    // another prize must not create another toast in this refresh period.
    if (20000 * coupons < Math.round(minimum * 100) * total) return hide();
    const time = now();
    const percent = (200 * coupons / total).toFixed(2);
    if (time < until) {
      // A draw can change the number of free attempts before the toast expires.
      if (visible && (visible.free !== free || visible.percent !== percent)) hide();
      return;
    }
    until = time + seconds * 1000;
    visible = { percent, free, seconds };
    send(visible);
  }
  return { update, reset };
}

module.exports = { carnivalReminder };
