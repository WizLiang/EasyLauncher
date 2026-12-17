'use strict';
const path = require('path');
const { app, dialog, BrowserWindow, ipcMain, nativeTheme } = require('electron');
const { initializePaths } = require('./src/main/paths');

try {
  if(!app.isPackaged && process.env.EASYLAUNCHER_DEV_SESSION==='1'){
    app.commandLine.appendSwitch('remote-debugging-address','127.0.0.1');
    app.commandLine.appendSwitch('remote-debugging-port','0');
  }
  const base = app.isPackaged ? path.dirname(process.execPath)
    : process.env.EASYLAUNCHER_DEV_SESSION === '1' ? path.join(__dirname, '.dev-session') : __dirname;
  const paths = initializePaths(app, base);
  if (!app.requestSingleInstanceLock()) app.quit();
  else launch();
  function launch() {
    app.setAppUserModelId('com.easylauncher.desktop');
    const { Settings } = require('./src/main/settings');
    const settings = new Settings(paths.settings);
    const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources');
    const choice = settings.get('flashChoice');
    const {missing, disabled} = require('./src/main/runtime-install').inspectRuntime(resources, choice);
    const resource = (...parts) => disabled.has(parts.join('/')) ? null : path.join(resources, ...parts);
    if (missing.length || process.argv.includes('--import-runtime')) {
      // The standalone wizard must open even on hosts without a working GPU.
      // Import relaunches a new process, which uses the user's render settings.
      app.disableHardwareAcceleration();
      require('./src/main/import-window').startImport({
        app, BrowserWindow, dialog, ipcMain, nativeTheme, resources, resource, choice, missing,
        theme:settings.get('followSystem') ? undefined : settings.get('theme')
      });
      return;
    }
    if (disabled.size) require('./src/main/logger')(paths.logs)('已跳过缺失或校验失败的组件：' + [...disabled].join('、'));
    const { configureRuntime } = require('./src/main/game-runtime');
    const usageNotice = require('./src/main/usage-notice');
    const easyplusplus = require('./src/main/easyplusplus-launch');
    if (easyplusplus.request(process.argv)) easyplusplus.configure(settings);
    configureRuntime(app, settings, resource);
    // The notice is the only window until the user accepts.
    const keepAlive = () => {};
    app.on('window-all-closed', keepAlive);
    app.whenReady().then(async () => {
      const themeId = settings.get('followSystem') ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : settings.get('theme');
      const {readSystemDark, windowIconPath} = require('./src/main/system-icons');
      const systemDark = await readSystemDark(nativeTheme);
      const accepted = await usageNotice.confirmUsage(settings, () => usageNotice.showNotice({
        app, BrowserWindow, ipcMain, icon: windowIconPath(resource, systemDark), theme: themeId
      }));
      app.removeListener('window-all-closed', keepAlive);
      if (!accepted) {
        app.quit();
        return;
      }
      require('./src/main/application').start({ app, paths, settings, resource });
    }).catch(error => {
      dialog.showErrorBox('EasyLauncher 无法启动', error.message);
      app.exit(1);
    });
  }
} catch (error) {
  dialog.showErrorBox('EasyLauncher 无法启动', error.message + '\n\n所有数据必须写入程序同级的 data 文件夹。请把完整程序放在可写目录，例如 D:\\Apps\\EasyLauncher，然后重试。不会改用用户目录保存。');
  app.exit(1);
}
