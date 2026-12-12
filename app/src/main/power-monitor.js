'use strict';
const { readHud } = require('./power-hud');
const { weekStart } = require('../shared/weekly-power');

async function capturePower(guest) {
  const image = await guest.capturePage({ x:0, y:0, width:340, height:90 });
  if (image.isEmpty()) return null;
  const {width,height} = image.getSize();
  if (width !== 340 || height !== 90) return null;
  return readHud({ width, height, data:image.toBitmap({ scaleFactor:1 }) });
}

// One monitor per authenticated role. A reset invalidates even a pending capture.
function startPowerMonitor({ guest, eligible, save, capture = capturePower, schedule = setTimeout }) {
  let stopped = false, timer, candidate = null, hits = 0, week;
  async function poll() {
    if (stopped) return;
    try {
      const start = weekStart();
      const value = eligible() ? await capture(guest) : null;
      if (stopped) return;
      if (!value || !eligible() || weekStart() !== start) {
        candidate = null; hits = 0;
      } else {
        hits = value === candidate && week === start ? hits + 1 : 1;
        candidate = value;
        week = start;
        if (hits === 3) {
          save(value, week);
          hits = 0;
        }
      }
    } catch (_) {
      // A detached view or a failed write must never interfere with login.
      candidate = null; hits = 0;
    } finally {
      if (!stopped) timer = schedule(poll, hits ? 1600 : 15000);
    }
  }
  timer = schedule(poll, 5000);
  return () => { stopped = true; clearTimeout(timer); };
}
module.exports = { startPowerMonitor, capturePower };
