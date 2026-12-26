'use strict';
const { gameLocation } = require('./credentials');

// Only track the interval between a game navigation and the first player.
// Resource failures provide context, never a verdict about the user's login.
const errors = new Map([
  ['net::ERR_NAME_NOT_RESOLVED','assetDns'],
  ['net::ERR_INTERNET_DISCONNECTED','assetOffline'],
  ['net::ERR_NETWORK_CHANGED','assetOffline'],
  ['net::ERR_CONNECTION_RESET','assetConnection'],
  ['net::ERR_CONNECTION_CLOSED','assetConnection'],
  ['net::ERR_CONNECTION_REFUSED','assetConnection'],
  ['net::ERR_EMPTY_RESPONSE','assetIncomplete'],
  ['net::ERR_CONTENT_LENGTH_MISMATCH','assetIncomplete'],
  ['net::ERR_INCOMPLETE_CHUNKED_ENCODING','assetIncomplete'],
  ['net::ERR_TIMED_OUT','assetTimeout'],
  ['net::ERR_CONNECTION_TIMED_OUT','assetTimeout']
]);

const assets = ['https://res.huoying.qq.com/NarutoBeta*/*'];
const preview = ['https://res.huoying.qq.com/NarutoBeta*/entry.swf*',
  'https://res.huoying.qq.com/NarutoBeta*/resource.cfg*'];

function roleLoadRecovery(observeVersion = () => {}) {
  const sessions = new WeakMap(), attempts = new WeakMap();
  function watch(session) {
    if (sessions.has(session)) return sessions.get(session);
    const listeners = new Map();
    // Electron keeps a single completion listener per session. Restrict it
    // to the two version probes once every pending guest has finished.
    let expanded;
    function completed(details) {
      if (details.statusCode !== 200) return http(session, details);
      const m = /^https:\/\/res\.huoying\.qq\.com\/(NarutoBeta\d+\.\d+Build\d+)\/(?:entry\.swf|resource\.cfg)(?:[?#]|$)/.exec(details.url);
      if (m) observeVersion(m[1]);
    }
    function syncFilter() {
      const loading = listeners.size > 0;
      if (loading === expanded) return;
      session.webRequest?.onCompleted?.({urls:loading ? assets : preview}, completed);
      expanded = loading;
    }
    const state = {listeners,syncFilter};
    sessions.set(session, state);
    syncFilter();
    session.webRequest?.onErrorOccurred?.({urls:assets}, details => {
      const code = errors.get(details.error);
      if (code) listeners.get(details.webContentsId)?.(code);
    });
    return state;
  }
  function http(session, details) {
    if (details.statusCode >= 400 && details.statusCode <= 599)
      sessions.get(session)?.listeners.get(details.webContentsId)?.('assetHttp');
  }
  function attach(guest, record) {
    const {listeners,syncFilter} = watch(guest.session), id = guest.id;
    let serial = 0, pending = false, firstFailure;
    function clear() {
      attempts.delete(guest);
      if (listeners.delete(id)) syncFilter();
      pending = false;
      firstFailure = undefined;
    }
    guest.on('did-start-navigation', (_event, _url, inPlace, main) => {
      if (main && !inPlace) clear();
    });
    guest.once('destroyed', clear);
    return function step(name) {
      if (name === 'game') {
        clear();
        pending = true;
        serial++;
        listeners.set(id, reason => {
          if (firstFailure) return;
          firstFailure = reason;
          record(reason);
        });
        syncFilter();
      } else if (['player','confirmed','failed','timeout','pluginCrash','rendererExit'].includes(name)) {
        clear();
      } else if (pending && (name === 'loadSlow' || name === 'loadTimeout') &&
          !guest.isDestroyed() && gameLocation(guest.getURL())) {
        // Only a direct game page may offer this action. Never reload the hall
        // or a login / challenge iframe on behalf of the user.
        attempts.set(guest, serial);
        return { serial, resourceError: !!firstFailure };
      }
    };
  }
  function take(guest, serial, controller) {
    if (!Number.isSafeInteger(serial) || attempts.get(guest) !== serial || guest.isDestroyed() ||
        guest.isLoadingMainFrame() || !gameLocation(guest.getURL()) ||
        !controller || controller.hasPlayerModel()) return false;
    attempts.delete(guest);
    return true;
  }
  return {attach, http, take};
}

module.exports = { roleLoadRecovery };
