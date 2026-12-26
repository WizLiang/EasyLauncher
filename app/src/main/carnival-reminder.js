'use strict';

// Bound to one authenticated game tab. The Flash page supplies numbers only;
// never let a remote page choose notification text, a tab, or a destination.
function carnivalReminder({ threshold, send }, now = Date.now) {
  let pool, role, visible = null;
  function hide() {
    if (visible) send(null);
    visible = null;
  }
  function reset() {
    pool = undefined;
    role = undefined;
    hide();
  }
  function bindRole(key) {
    if (!key || key !== role) reset();
    role = key;
  }
  function update(data) {
    const minimum = threshold();
    if (!Number.isFinite(minimum) || minimum < 2 || minimum > 4 ||
        !Array.isArray(data) || data.length !== 5 || !data.slice(0,4).every(Number.isSafeInteger)) return hide();
    const [coupons, total, free, seconds, layout] = data;
    // The ordered item IDs and quantities distinguish equal-odds pools even
    // after a page reload. This key is local to this tab, never sent or logged.
    if (!Array.isArray(layout) || layout.length !== 22 ||
        !layout.every((n,i) => Number.isInteger(n) && n >= (i%2 ? 0 : 1) && n <= 2147483647) ||
        layout.filter((n,i) => i%2 === 0 && n === 1).length !== coupons) return hide();
    const other = 11 - coupons;
    if (coupons < 1 || other < 0 || total < 6 + 2 * coupons + other ||
        total > 6 + 2 * coupons + 30 * other || free < 0 || free > 99999 ||
        seconds < 1 || seconds > 86400) return hide();
    // Compare before rounding for display. Reopening the same pool or drawing
    // another prize must not create another toast in this refresh period.
    if (20000 * coupons < Math.round(minimum * 100) * total) return hide();
    const time = now();
    const percent = (200 * coupons / total).toFixed(2);
    const key = layout.join(',');
    // A close/reopen can replay the previous server sample a tick or two late.
    if (pool && key === pool.key && time < pool.until && seconds <= pool.seconds + 2) {
      pool.seconds = Math.min(pool.seconds, seconds);
      // A draw can change the number of free attempts before the toast expires.
      if (visible && (visible.free !== free || visible.percent !== percent)) hide();
      return;
    }
    pool = {key, seconds, until:time + seconds * 1000};
    visible = { percent, free, seconds };
    send(visible);
  }
  return { update, hide, bindRole, reset };
}

module.exports = { carnivalReminder };
