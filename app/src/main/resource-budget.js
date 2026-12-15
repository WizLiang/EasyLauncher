'use strict';

// Shared by all guests. Acquire before reading the response, so waiters do
// not hold a base64 string, decoded movie and inflated timeline in Node.
function createBudget(limit, waitMs = 8000) {
  const queue = new Set();
  const running = new Set();
  let peak = 0, queued = 0, expired = 0;
  function grant() {
    const lease = {};
    running.add(lease);
    peak = Math.max(peak, running.size);
    lease.release = () => {
      if (!running.delete(lease)) return;
      const next = queue.values().next().value;
      if (next) next.finish(grant());
    };
    return lease.release;
  }
  function acquire(owner) {
    if (running.size < limit) return Promise.resolve(grant());
    queued++;
    return new Promise(resolve => {
      const waiter = { owner, finish(release) {
        clearTimeout(timer);
        queue.delete(waiter);
        resolve(release);
      } };
      // A stalled debugger in one window must never block the other games.
      const timer = setTimeout(() => { expired++; waiter.finish(null); }, waitMs);
      queue.add(waiter);
    });
  }
  function cancel(owner) {
    for (const item of queue) if (item.owner === owner) item.finish(null);
    // In-flight zlib work survives tab destruction. Only respond's finally
    // can release its slot after the outstanding operation settles.
  }
  return { acquire, cancel, stats: () => ({ active:running.size, waiting:queue.size, peak, queued, expired }) };
}

const effects = createBudget(1);
const movies = createBudget(2);
module.exports = { createBudget, effects, movies };
