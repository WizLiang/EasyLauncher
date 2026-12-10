'use strict';

// Wine supplies WINECONFIGDIR to Windows processes even when WINEPREFIX was not set by the user.
const runningInWine = process.platform === 'win32' && Boolean(process.env.WINECONFIGDIR);
const fittedWindows = new WeakMap();

function setFlashLocale(commandLine, wine = runningInWine) {
  if (wine && !commandLine.hasSwitch('lang')) commandLine.appendSwitch('lang', 'zh-CN');
}

function sameBounds(a, b) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function toggleGameMaximize(win, screen, wine = runningInWine) {
  if (!wine) {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return;
  }

  // Wine and Mutter can immediately undo a native maximize on a frameless window.
  const current = win.getBounds();
  const saved = fittedWindows.get(win);
  fittedWindows.delete(win);
  if (saved && (sameBounds(current, saved.fitted) || win.isMaximized())) {
    if (win.isMaximized()) win.unmaximize();
    win.setBounds(saved.normal);
    return;
  }
  if (win.isMaximized()) {
    win.unmaximize();
    return;
  }
  const fitted = screen.getDisplayMatching(current).workArea;
  fittedWindows.set(win, { normal: current, fitted });
  win.setBounds(fitted);
}

module.exports = { runningInWine, setFlashLocale, toggleGameMaximize };
