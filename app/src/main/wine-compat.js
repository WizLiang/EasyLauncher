'use strict';

// Wine supplies WINECONFIGDIR to Windows processes even when WINEPREFIX was not set by the user.
const runningInWine = process.platform === 'win32' && Boolean(process.env.WINECONFIGDIR);
const fittedWindows = new WeakMap();

function setFlashLocale(commandLine, wine = runningInWine) {
  if (wine && !commandLine.hasSwitch('lang')) commandLine.appendSwitch('lang', 'zh-CN');
}

function clearFittedBounds(win) {
  if (fittedWindows.has(win)) fittedWindows.set(win, null);
}

function toggleGameMaximize(win, screen, wine = runningInWine) {
  if (!wine) {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return;
  }

  // Wine and Mutter can immediately undo a native maximize on a frameless window.
  if (!fittedWindows.has(win)) {
    const forgetManualBounds = () => fittedWindows.set(win, null);
    win.on('will-move', forgetManualBounds);
    win.on('will-resize', forgetManualBounds);
    fittedWindows.set(win, null);
  }
  const saved = fittedWindows.get(win);
  if (saved) {
    fittedWindows.set(win, null);
    if (win.isMaximized()) win.unmaximize();
    win.setBounds(saved);
    return;
  }
  if (win.isMaximized()) {
    win.unmaximize();
    return;
  }
  const normal = win.getBounds();
  fittedWindows.set(win, normal);
  win.setBounds(screen.getDisplayMatching(normal).workArea);
}

module.exports = { runningInWine, setFlashLocale, toggleGameMaximize, clearFittedBounds };
