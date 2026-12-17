'use strict';
const path = require('path');
const { runningInWine } = require('./wine-compat');
const { BrowserWindow, ipcMain } = require('electron');

// Use a native window region so the desktop shows through even without alpha blending.
function roundedRegion(width, height, radius) {
  const rows = [{ x:0, y:radius, width, height:height - 2 * radius }];
  for (let y = 0; y < radius; y++) {
    const dy = radius - y - 0.5;
    const x = Math.round(radius - Math.sqrt(radius * radius - dy * dy));
    const row = { x, y, width:width - 2 * x, height:1 };
    rows.push(row, { ...row, y:height - 1 - y });
  }
  return rows;
}

module.exports = function installTrayMenu({ tray, screen, colors, openLauncher, newGame, quit }) {
  // Wine can render transparent margins as solid black. Fit an opaque panel instead.
  const width = runningInWine ? 210 : 218, height = runningInWine ? 122 : 140;
  let menu = null, ready = false, pending = false;
  // Keep the rendered panel warm for rapid reopens. An idle menu otherwise
  // keeps a whole renderer process alive for the rest of the session.
  let idleTimer;
  function keepMenu() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  function hide() {
    pending = false;
    if (!menu || menu.isDestroyed()) return;
    const panel = menu;
    if (panel.isVisible()) panel.hide();
    // A synchronous blur or another tray click must not extend the idle period.
    if (idleTimer || panel !== menu || pending || panel.isDestroyed()) return;
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      if (panel === menu && !pending && !panel.isDestroyed() && !panel.isVisible()) panel.destroy();
    }, 30000);
    idleTimer.unref();
  }
  const refresh = () => { if (ready && menu && !menu.isDestroyed()) menu.webContents.send('tray-theme', colors()); };
  function show() {
    keepMenu();
    if (!menu || menu.isDestroyed()) {
      ready = false;
      menu = new BrowserWindow({ width, height, frame:false, transparent:!runningInWine, hasShadow:false,
        show:false, resizable:false, maximizable:false, minimizable:false, alwaysOnTop:true, skipTaskbar:true,
        webPreferences:{ nodeIntegration:false, contextIsolation:true, sandbox:true, enableRemoteModule:false,
          preload:path.join(__dirname,'../preload/tray.js') } });
      menu.setMenu(null);
      let panel = runningInWine ? 'outlined' : 'transparent';
      if (runningInWine && typeof menu.setShape === 'function') {
        try {
          menu.setShape(roundedRegion(width, height, 12));
          panel = 'clipped';
        } catch { /* Keep the rounded panel on a solid theme-colored backing. */ }
      }
      menu.webContents.on('new-window', event => event.preventDefault());
      menu.webContents.on('will-navigate', event => event.preventDefault());
      const panelWindow = menu;
      menu.on('blur', () => { if (menu === panelWindow) hide(); });
      menu.once('closed', () => {
        if (menu !== panelWindow) return;
        keepMenu();
        menu = null; ready = false; pending = false;
      });
      menu.webContents.once('did-finish-load', () => {
        if (menu !== panelWindow || panelWindow.isDestroyed()) return;
        ready = true; refresh(); if (pending) show();
      });
      menu.loadFile(path.join(__dirname,'../renderer/tray.html'), { query:{ panel } });
    }
    pending = true; if (!ready) return;
    const point = screen.getCursorScreenPoint(), area = screen.getDisplayNearestPoint(point).workArea;
    const bounds = tray.getBounds(), anchor = bounds.width ? bounds : { ...point, width:0, height:0 };
    const x = Math.round(Math.max(area.x, Math.min(anchor.x + anchor.width / 2 - width / 2, area.x + area.width - width)));
    const y = Math.round(Math.max(area.y, Math.min(anchor.y - height - 6 >= area.y ? anchor.y - height - 6 : anchor.y + anchor.height + 6, area.y + area.height - height)));
    menu.setPosition(x,y); refresh(); menu.show(); menu.focus();
    presentFromTray(menu);
  }
  // A Wine window can be below the active X11 client even after show().
  // Re-present only a user-requested home or menu, never a game window.
  function presentFromTray(win) {
    if (!runningInWine || !win || win.isDestroyed() || !win.isVisible()) return;
    if (win !== menu && !win.webContents.isLoading()) {
      win.hide();
      win.show();
    }
    if (typeof win.moveTop === 'function') win.moveTop();
    win.focus();
    if (!win.webContents.isDestroyed()) win.webContents.invalidate();
  }
  const openHome = () => presentFromTray(openLauncher());
  const click = () => { hide(); openHome(); };
  const action = (event, value) => {
    if (!menu || menu.isDestroyed() || event.sender !== menu.webContents) return;
    const actions = { open:openHome, new:newGame, quit, hide:() => {} };
    if (!Object.prototype.hasOwnProperty.call(actions,value)) return;
    hide(); actions[value]();
  };
  tray.on('click',click); tray.on('right-click',show); ipcMain.on('tray-menu-action',action);
  return { refresh, hide, destroy() {
    keepMenu();
    tray.removeListener('click',click); tray.removeListener('right-click',show); ipcMain.removeListener('tray-menu-action',action);
    if (menu && !menu.isDestroyed()) menu.destroy();
  } };
};
