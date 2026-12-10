'use strict';

function applyInGame(hidden, sync) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyMapPlayerIsolation !== 'function') continue;
    return movie.easyMapPlayerIsolation(hidden, sync);
  }
  return null;
}

async function applyMapPlayerPreference(controller, hidden, sync = false) {
  const expression = `(${applyInGame})(${hidden},${sync})`;
  for (const contextId of controller.readyContexts) {
    try {
      const { result } = await controller.api.sendCommand('Runtime.evaluate', { contextId, expression, returnByValue: true });
      if (result?.value) return result.value;
    } catch (_) { /* A game frame can be replaced during navigation. */ }
  }
  return 'unavailable';
}

module.exports = { applyMapPlayerPreference };
