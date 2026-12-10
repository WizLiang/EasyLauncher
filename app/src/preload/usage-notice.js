'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('usageNotice', {
  accept: remember => ipcRenderer.send('usage-notice-accept', remember)
});
