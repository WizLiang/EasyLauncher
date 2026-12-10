'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('trayAPI', {
  action(value) { if (['open','new','quit','hide'].includes(value)) ipcRenderer.send('tray-menu-action',value); },
  onTheme(callback) { ipcRenderer.on('tray-theme', (_event, theme) => callback(theme)); }
});
