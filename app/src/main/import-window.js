'use strict';
const path = require('path');
const {windowIconPath} = require('./system-icons');
const themes = require('./themes');
const {importRuntime} = require('./runtime-install');

const channel = 'community-select-runtime';

function startImport({app, BrowserWindow, dialog, ipcMain, nativeTheme, resources, resource, choice, missing, theme},
  install = importRuntime) {
  return app.whenReady().then(async () => {
    const colors = themes[theme] || (nativeTheme.shouldUseDarkColors ? themes.dark : themes.light);
    const {bg, panel, text, sub, accent, hover, toolbarBtnBorder:line} = colors;
    const win = new BrowserWindow({
      width:590, height:498, minWidth:500, minHeight:450, show:false,
      title:'EasyLauncher Community · 导入运行组件',
      icon:windowIconPath(resource, nativeTheme.shouldUseDarkColors),
      autoHideMenuBar:true, backgroundColor:bg,
      webPreferences:{
        preload:path.join(__dirname,'../preload/import-runtime.js'),
        contextIsolation:true, sandbox:true, nodeIntegration:false, enableRemoteModule:false
      }
    });
    let busy = false, closed = false, rendererGone = false;
    win.setMenu(null);
    const focus = () => {
      if (closed || rendererGone) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    };
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('new-window', event => event.preventDefault());
    win.webContents.once('render-process-gone', () => {
      rendererGone = true;
      if (!closed && !busy) win.destroy();
    });
    app.on('second-instance', focus);
    win.on('close', event => { if (busy) event.preventDefault(); });
    win.once('closed', () => {
      closed = true;
      app.removeListener('second-instance', focus);
      ipcMain.removeHandler(channel);
      app.quit();
    });
    ipcMain.handle(channel, async (event, kind) => {
      if (closed || rendererGone || busy || event.sender !== win.webContents || !['folder','file'].includes(kind)) return;
      busy = true;
      try {
        const config = kind === 'folder'
          ? {title:'选择原启动器目录',properties:['openDirectory']}
          : {title:'选择 1.4.1 ZIP 或旧版应用包',properties:['openFile'],
            filters:[{name:'EasyLauncher',extensions:['zip','asar','before-pr6']}]};
        const result = await dialog.showOpenDialog(win,config);
        if (closed || rendererGone || result.canceled || !result.filePaths[0]) return;
        await install(result.filePaths[0], resources, choice);
        if (closed || rendererGone) return;
        if (kind === 'folder') {
          require('./import-cards').offerCards(result.filePaths[0],resources,win,dialog);
          if (closed || rendererGone) return;
        }
        // Only this explicit user action can restart the app. A failed check
        // on the next launch reopens the wizard without running an import.
        const args = process.argv.slice(1).filter(arg => arg !== '--import-runtime');
        app.relaunch({args});
        app.exit(0);
      } catch (error) {
        if (closed) return;
        if (error.code === 'EACCES' || error.code === 'EPERM' || error.code === 'EBUSY') {
          return '请先退出旧启动器，并确认社区版所在目录可写。';
        }
        if (error.code === 'ENOSPC') return '可用空间不足，请整理磁盘后重试。';
        // Do not expose paths, command lines or archive metadata to the UI.
        return /^(缺少或无法校验|仅支持原版|没有找到可识别|部分文件被占用)/.test(error.message)
          ? error.message : '无法导入，请检查文件是否完整，或改选已安装的启动器目录。';
      } finally {
        busy = false;
        if (rendererGone && !closed) win.destroy();
      }
    });
    await win.loadFile(path.join(__dirname,'../renderer/import-runtime.html'), {
      query:{missing:missing.join(','),scheme:colors.scheme,
        colors:JSON.stringify({bg,panel,text,sub,accent,hover,line})}
    });
    focus();
  }).catch(() => {
    dialog.showErrorBox('EasyLauncher Community','无法打开导入向导，请重新解压社区版。');
    app.exit(1);
  });
}

module.exports = {startImport};
