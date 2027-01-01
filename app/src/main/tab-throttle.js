'use strict';

// Preserve each tab's requested throttle independently of activity lifetimes.
// A background task must never make its guest the selected game.
function createTabThrottle() {
  const hidden = new WeakSet();
  const quizzes = new WeakSet();
  const rounds = new WeakSet();

  function update(group, guest, enabled) {
    if (guest.isDestroyed() || (group === quizzes && group.has(guest) === enabled)) return;
    if (enabled) group.add(guest);
    else group.delete(guest);
    guest.setBackgroundThrottling(hidden.has(guest) && !quizzes.has(guest) && !rounds.has(guest));
  }

  return {
    request: (guest, throttled) => update(hidden, guest, throttled),
    quiz: (guest, active) => update(quizzes, guest, active),
    round: (guest, active) => update(rounds, guest, active)
  };
}

module.exports = { createTabThrottle };
