'use strict';
const path = require('path');
const THEMES = require('./themes');

const title = '使用声明';
const paragraphs = Object.freeze([
  '含原版组件的启动器整包仅供个人学习与交流，禁止用于收费销售、出租或提供有偿服务等商业用途。',
  '清单内的社区源码按 MPL 2.0 授权，不受上述整包限制。',
  '请遵守适用的法律法规及游戏运营方的服务条款。使用者应对自己的操作承担责任。',
  '本软件按现状提供，作者不保证其稳定性、兼容性或持续可用。因使用本软件造成的账号限制、数据丢失或其他损失，在法律允许的范围内，作者不承担责任。依法应承担的责任不受本声明限制。'
]);

function showNotice({ app, BrowserWindow, ipcMain, icon, theme }) {
  const colors = THEMES[theme] || THEMES.light;
  const win = new BrowserWindow({
    title: 'EasyLauncher · ' + title,
    icon,
    width: 520,
    height: 410,
    minWidth: 400,
    minHeight: 320,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: colors.bg,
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
    // 浅色、暗色沿用系统色；其它主题（黑金）的配色由 themes.js 下发，渲染端写成 CSS 变量。
    const palette = theme === 'light' || theme === 'dark' ? null : {
      bg: colors.bg, text: colors.text, sub: colors.sub, line: colors.toolbarBorder, accent: colors.accent,
      'accent-hover': colors.accentHover, 'on-accent': colors.onAccent
    };
    win.loadFile(path.join(__dirname, '../renderer/usage-notice.html'), {
      query: { text: JSON.stringify(paragraphs), theme, scheme: colors.scheme, ...(palette ? { colors: JSON.stringify(palette) } : {}) }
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
