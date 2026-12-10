'use strict';
const path = require('path');
const { BrowserWindow, ipcMain } = require('electron');

module.exports = function installTrayMenu({ tray, screen, colors, openLauncher, newGame, quit }) {
  let menu = null, ready = false, pending = false;
  const hide = () => { pending = false; if (menu && !menu.isDestroyed()) menu.hide(); };
  const refresh = () => { if (ready && menu && !menu.isDestroyed()) menu.webContents.send('tray-theme', colors()); };
  function show() {
    if (!menu || menu.isDestroyed()) {
      ready = false;
      menu = new BrowserWindow({ width:218, height:140, frame:false, transparent:true, hasShadow:false,
        show:false, resizable:false, maximizable:false, minimizable:false, alwaysOnTop:true, skipTaskbar:true,
        webPreferences:{ nodeIntegration:false, contextIsolation:true, sandbox:true, enableRemoteModule:false,
          preload:path.join(__dirname,'../preload/tray.js') } });
      menu.setMenu(null);
      menu.webContents.on('new-window', event => event.preventDefault());
      menu.webContents.on('will-navigate', event => event.preventDefault());
      menu.on('blur', hide);
      menu.once('closed', () => { menu = null; ready = false; pending = false; });
      menu.webContents.once('did-finish-load', () => { ready = true; refresh(); if (pending) show(); });
      menu.loadFile(path.join(__dirname,'../renderer/tray.html'));
    }
    pending = true; if (!ready) return;
    const point = screen.getCursorScreenPoint(), area = screen.getDisplayNearestPoint(point).workArea;
    const bounds = tray.getBounds(), anchor = bounds.width ? bounds : { ...point, width:0, height:0 };
    const x = Math.round(Math.max(area.x, Math.min(anchor.x + anchor.width / 2 - 109, area.x + area.width - 218)));
    const y = Math.round(Math.max(area.y, Math.min(anchor.y - 146 >= area.y ? anchor.y - 146 : anchor.y + anchor.height + 6, area.y + area.height - 140)));
    menu.setPosition(x,y); refresh(); menu.show(); menu.focus();
  }
  const click = () => { hide(); openLauncher(); };
  const action = (event, value) => {
    if (!menu || menu.isDestroyed() || event.sender !== menu.webContents) return;
    const actions = { open:openLauncher, new:newGame, quit, hide:() => {} };
    if (!Object.prototype.hasOwnProperty.call(actions,value)) return;
    hide(); actions[value]();
  };
  tray.on('click',click); tray.on('right-click',show); ipcMain.on('tray-menu-action',action);
  return { refresh, hide, destroy() {
    tray.removeListener('click',click); tray.removeListener('right-click',show); ipcMain.removeListener('tray-menu-action',action);
    if (menu && !menu.isDestroyed()) menu.destroy();
  } };
};
