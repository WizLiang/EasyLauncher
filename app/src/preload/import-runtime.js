'use strict';
const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('importRuntime', {
  folder: () => ipcRenderer.invoke('community-select-runtime','folder'),
  file: () => ipcRenderer.invoke('community-select-runtime','file')
});
