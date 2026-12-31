'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const send = new Set(['launcher-minimize', 'launcher-close', 'launch-game', 'min-window', 'max-window', 'close-window',
  'get-accounts-window', 'update-account', 'remove-account', 'launch-account-window',
  'set-account-zone', 'cancel-account-tab', 'get-config', 'set-config', 'set-game-speed', 'toggle-game-speed', 'toggle-fullscreen', 'set-tab-throttle', 'set-render-zoom', 'send-escape-to-guest', 'show-game-fps']);
const receive = new Set(['accounts-update', 'accounts-changed', 'theme-update', 'speed-update', 'mute-update', 'fullscreen-changed',
  'audio-volume-update', 'game-info', 'game-authenticated', 'shortcuts-update', 'render-config-update', 'tab-display-mode-update', 'flash-quality-update', 'launch-account', 'window-blur', 'window-focus', 'window-minimized', 'window-restored', 'shortcut', 'config-result', 'operation-error']);
const invoke = new Set(['launcher-state', 'set-setting', 'open-data', 'open-project-home', 'clear-cache', 'clear-video-cache', 'prepare-account', 'clear-login-environment', 'reorder-accounts', 'quit']);
invoke.add('flash-status');
invoke.add('export-diagnostics');
invoke.add('share-diagnostics');
invoke.add('account-backups');
invoke.add('refresh-game');
invoke.add('confirm-close-tab');
invoke.add('ninja-awakening');
receive.add('ninja-awakening-progress');
invoke.add('operation-recording');
receive.add('guest-crash');
receive.add('focus-account-tab');
receive.add('role-load-notice');
receive.add('reentry-offer');
receive.add('reentry-complete');
invoke.add('battle-replays');
invoke.add('sealed-ninja');
invoke.add('team-dungeon');
invoke.add('abundance');
invoke.add('timed-activities');
invoke.add('activity-round');
receive.add('gvg-status');
receive.add('daily-incomplete');
receive.add('carnival-reminder');
receive.add('activity-round-status');
invoke.add('daily-queue');
invoke.add('meow-quiz');
invoke.add('escort-watch');
invoke.add('escort-search');
send.add('escort-watch-focus');
invoke.add('shop-purchase');
invoke.add('map-players');
invoke.add('batch-card');
invoke.add('batch-settings');
invoke.add('tab-resources');
receive.add('foreground-audio');
invoke.add('import-battle-status');
invoke.add('import-ultimate-videos');
invoke.add('easyplusplus-result');
receive.add('easyplusplus-command');
invoke.add('open-project-releases');
invoke.add('open-install-directory');
invoke.add('open-latest-release');
invoke.add('open-udon-wiki');
invoke.add('check-for-update');
invoke.add('cdn-preview');
receive.add('cdn-preview-state');
receive.add('cdn-preview-notify');
invoke.add('clear-weekly-power');
invoke.add('currency-log');
receive.add('currency-log-changed');
invoke.add('update-account-group');
invoke.add('reorder-account-group-cards');
invoke.add('account-context-menu');
invoke.add('resolve-account-zone');
invoke.add('check-account-switch');
invoke.add('open-official-login');
receive.add('game-pages-open');
receive.add('daily-tasks-enabled');
receive.add('meow-quiz-enabled');
receive.add('meow-quiz-changed');
receive.add('map-players-enabled');
receive.add('shop-auto-purchase-enabled');
receive.add('shop-visibility-changed');
receive.add('operation-recording-enabled');
receive.add('operation-recording-changed');
receive.add('battle-replays-changed');
receive.add('game-fps');
contextBridge.exposeInMainWorld('easyIPC', {
  send(channel, ...args) { if (send.has(channel)) ipcRenderer.send(channel, ...args); },
  invoke(channel, ...args) { if (!invoke.has(channel)) return Promise.reject(new Error('不支持的操作')); return ipcRenderer.invoke(channel, ...args); },
  on(channel, callback) { if (receive.has(channel)) ipcRenderer.on(channel, (_event, ...args) => callback(null, ...args)); },
  once(channel, callback) { if (receive.has(channel)) ipcRenderer.once(channel, (_event, ...args) => callback(null, ...args)); }
});
