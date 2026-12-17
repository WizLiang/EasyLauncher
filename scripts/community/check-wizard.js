'use strict';
// CI only. Run the exact archive from the portable ZIP in an empty installation.
// Windows service sessions do not always expose MainWindowTitle to PowerShell.
const {app, dialog, BrowserWindow} = require('electron');
const {writeFileSync} = require('fs');
const path = require('path');
const assert = require('assert');
const record = message => writeFileSync(path.join(__dirname, 'wizard.log'), message + '\n', {flag:'a'});
function fail(error) {
  record(String(error));
  app.exit(1);
}

record('Starting packaged application');
// Hosted Windows runners have no dedicated graphics device.
app.disableHardwareAcceleration();
app.on('child-process-gone', (_, details) => record(details.type + ' ' + details.reason));
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
dialog.showErrorBox = (title, text) => fail(title + ' ' + text);
setTimeout(() => fail('Timed out waiting for the import wizard'), 40000).unref();
app.once('browser-window-created', (_, win) => {
  record('Window created');
  const contents = win.webContents;
  for (const event of ['did-start-loading','did-navigate','dom-ready','unresponsive']) {
    contents.once(event, () => record(event));
  }
  contents.on('did-fail-load', (_, code, message) => fail(code + ' ' + message));
  contents.on('render-process-gone', (_, details) => fail(details.reason));
  contents.once('did-finish-load', async () => {
    record('Page loaded');
    assert.match(contents.getURL(), /\/import-runtime\.html\?missing=/);
    const ready = await contents.executeJavaScript(`
      document.title.startsWith('EasyLauncher Community') &&
      document.getElementById('status').textContent.includes('1.4.1') &&
      ['file','folder'].every(id => !document.getElementById(id).disabled &&
        typeof window.importRuntime[id] === 'function')
    `);
    assert(ready, 'Import controls not ready');
    assert(app.isPackaged && win.isVisible() && BrowserWindow.getAllWindows().length === 1);
    assert(!Object.keys(require.cache).some(file => /[/\\](application|game-runtime)\.js$/.test(file)));
    record('Wizard ready');
    win.close();
  });
});
require('./app.asar');
