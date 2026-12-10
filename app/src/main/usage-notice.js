'use strict';
const path = require('path');

const title = '使用声明';
const paragraphs = Object.freeze([
  '本软件仅供个人学习与交流使用，禁止用于任何商业用途，包括收费销售、出租或提供有偿服务。',
  '请遵守适用的法律法规及游戏运营方的服务条款。使用者应对自己的操作承担责任。',
  '本软件按现状提供，作者不保证其稳定性、兼容性或持续可用。因使用本软件造成的账号限制、数据丢失或其他损失，在法律允许的范围内，作者不承担责任。依法应承担的责任不受本声明限制。'
]);

function showNotice({ app, BrowserWindow, ipcMain, icon, dark }) {
  const win = new BrowserWindow({
    title: 'EasyLauncher · ' + title,
    icon,
    width: 520,
    height: 410,
    minWidth: 400,
    minHeight: 320,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: dark ? '#222222' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, '../preload/usage-notice.js'),
      contextIsolation: true,
      nodeIntegration: false,
      enableRemoteModule: false
    }
  });
  win.setMenu(null);
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('new-window', event => event.preventDefault());
  return new Promise((resolve, reject) => {
    let decision = null;
    let failure;
    const focusNotice = () => {
      if (win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    };
    const decide = (event, remember) => {
      if (event.sender !== win.webContents || typeof remember !== 'boolean') return;
      decision = { remember };
      win.close();
    };
    ipcMain.on('usage-notice-accept', decide);
    app.on('second-instance', focusNotice);
    win.once('closed', () => {
      ipcMain.removeListener('usage-notice-accept', decide);
      app.removeListener('second-instance', focusNotice);
      if (failure) reject(failure);
      else resolve(decision);
    });
    win.webContents.once('render-process-gone', (_event, details) => {
      failure = new Error('使用声明窗口无法加载（' + details.reason + '）');
      if (!win.isDestroyed()) win.destroy();
    });
    win.loadFile(path.join(__dirname, '../renderer/usage-notice.html'), {
      query: { text: JSON.stringify(paragraphs), dark: String(dark) }
    }).then(focusNotice).catch(error => {
      if (!win.isDestroyed()) {
        failure = error;
        win.destroy();
      }
    });
  });
}

async function confirmUsage(settings, prompt) {
  if (settings.get('skipUsageNotice')) return true;
  const decision = await prompt();
  if (!decision) return false;
  if (decision.remember) settings.set('skipUsageNotice', true);
  return true;
}

module.exports = { title, paragraphs, confirmUsage, showNotice };
