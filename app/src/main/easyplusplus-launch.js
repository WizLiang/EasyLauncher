'use strict';
const fs = require('fs');
const path = require('path');
const { clearFittedBounds } = require('./wine-compat');

const layoutWindows = new WeakSet();
function usesLayout(win) { return layoutWindows.has(win); }

const preferences = Object.freeze({
  flashQuality: 'high', renderWidth: 'auto', speedMode: 'tab'
});
function request(args) {
  if (!args.includes('--easyplusplus')) return null;
  const receipt = args.find(arg => arg.startsWith('--easyplusplus-ready='));
  return { receipt: receipt ? path.resolve(receipt.slice('--easyplusplus-ready='.length)) : null };
}
function configure(settings) {
  for (const [key, value] of Object.entries(preferences)) {
    if (key === 'flashQuality' && settings.get('minimalBattle')) continue;
    settings.set(key, value);
  }
}
function complete(launch, result) {
  if (!launch.receipt) return;
  const temporary = launch.receipt + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(result), 'utf8');
  fs.renameSync(temporary, launch.receipt);
}
async function openGame(context) {
  const { games, speed, settings, qualityControllers, updateRenderConfig, broadcast, sendSpeeds, createGame } = context;
  const existing = [...games].filter(win => !win.isDestroyed());
  if (existing.length > 1) throw new Error('Easy++ 自动启动需要只保留一个游戏窗口');
  await speed.setMode('tab');
  configure(settings);
  const quality = settings.display('flashQuality');
  for (const controller of qualityControllers.values()) controller.set(quality);
  broadcast('flash-quality-update', quality);
  const win = existing[0] || createGame(null, true);
  layoutWindows.add(win);
  updateRenderConfig();
  sendSpeeds();
  if (!existing.length || win.webContents.isLoading()) {
    await new Promise((resolve, reject) => {
      const contents = win.webContents;
      const settle = error => {
        clearTimeout(timer);
        win.removeListener('closed', closed);
        contents.removeListener('did-finish-load', done);
        contents.removeListener('did-fail-load', failed);
        if (error) reject(error); else resolve();
      };
      const done = () => settle();
      const closed = () => settle(new Error('游戏窗口在启动完成前关闭'));
      const failed = (_event, code, _description, _url, main) => {
        if (main && code !== -3) settle(new Error('游戏窗口加载失败'));
      };
      const timer = setTimeout(() => settle(new Error('游戏窗口加载超时')), 30000);
      contents.on('did-fail-load', failed);
      contents.once('did-finish-load', done);
      win.once('closed', closed);
    });
  }
  clearFittedBounds(win);
  win.setFullScreen(false);
  if (win.isMinimized() || win.isMaximized()) win.restore();
  win.setContentSize(1920, 1032);
  win.setPosition(0, 0);
  win.show(); win.focus();
  if (context.launcher && !context.launcher.isDestroyed()) context.launcher.hide();
  return win;
}
module.exports = { preferences, request, configure, complete, openGame, usesLayout };
