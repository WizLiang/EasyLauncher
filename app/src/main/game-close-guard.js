'use strict';

const warnings = {
  game: '关闭会断开这个标签里的游戏，并停止该标签的自动任务。',
  pending: '角色尚未确认，关闭后可能需要重新登录。若加载卡住，建议先在原标签重试。',
  official: '官方尚未确认角色，关闭后可从账号卡重新尝试。'
};

function createGameCloseGuard({ app, dialog, guests, plans, quitting, enabled = () => false }) {
  const prompting = new Map(), exits = new Map(), closingTabs = new Map();
  let approvedQuit = false;

  // Snapshot object identities, not just the count. A replacement guest
  // created while a dialog is open never inherits the old confirmation.
  function pages(owner) {
    const result = new Set();
    for (const [win, tabs] of guests) {
      if ((owner && owner !== win) || win.isDestroyed()) continue;
      for (const guest of tabs) if (!guest.isDestroyed()) result.add(guest);
      for (const plan of plans(win)?.values() || []) if (plan.started) result.add(plan);
    }
    return result;
  }
  function covers(snapshot, owner) {
    // A late detach can only reduce the impact. New guests still need consent.
    for (const page of pages(owner)) if (!snapshot.has(page)) return false;
    return true;
  }
  async function ask(win, message, detail, action, cancel = '取消') {
    if (quitting()) return false;
    try {
      const options = { type:'question', title:'EasyLauncher', message, detail,
        buttons:[cancel, action], defaultId:0, cancelId:0, noLink:true };
      const answer = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
      return answer.response === 1 && !quitting() && (!win || !win.isDestroyed());
    } catch {
      return null;
    }
  }
  function askWindow(win, ...args) {
    if (prompting.has(win) || exits.size) return Promise.resolve(false);
    const pending = ask(win, ...args).finally(() => prompting.delete(win));
    prompting.set(win, pending);
    return pending;
  }
  // The renderer cannot detach its webview until confirmTab has returned.
  // Only queued exits wait for destruction. If the renderer kept a changed
  // tab or stopped responding, recount all live pages after a bounded wait.
  function trackRemoval(guest) {
    if (!guest || guest.isDestroyed() || closingTabs.has(guest)) return;
    const removed = new Promise(resolve => {
      function done() {
        clearTimeout(timer);
        guest.removeListener('destroyed', done);
        closingTabs.delete(guest);
        resolve();
      }
      const timer = setTimeout(done, 1500);
      guest.once('destroyed', done);
    });
    closingTabs.set(guest, removed);
  }
  async function confirmTab(win, index, state, name, guestId) {
    if (!guests.has(win) || win.isDestroyed() || !Number.isSafeInteger(index) || index < 1 ||
        typeof state !== 'string' || !Object.prototype.hasOwnProperty.call(warnings, state)) return false;
    if (!enabled()) return !quitting();
    const label = typeof name === 'string' ? Array.from(name.slice(0,128)
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069「」]/gu, '')
      .replace(/(\d{4})\d+/g, '$1…').trim()).slice(0,32).join('') : '';
    const target = '第 ' + index + ' 个游戏标签' + (label ? '「' + label + '」' : '');
    const guest = Number.isSafeInteger(guestId) ?
      [...guests.get(win)].find(item => !item.isDestroyed() && item.id === guestId) : null;
    const ok = await askWindow(win, '关闭' + target + '？', warnings[state], '关闭标签');
    if (ok) trackRemoval(guest);
    return ok;
  }
  function protect(win) {
    let approved = null;
    win.on('close', event => {
      if (quitting() || !enabled()) return;
      const accepted = approved;
      approved = null;
      if (accepted && covers(accepted, win)) return;
      const snapshot = pages(win);
      if (!snapshot.size) return;
      event.preventDefault();
      askWindow(win, '关闭游戏窗口？', '这个窗口中的 ' + snapshot.size + ' 个游戏标签会断开，相关自动任务也会停止。',
        '关闭窗口').then(ok => {
        if (!ok || win.isDestroyed() || !covers(snapshot, win)) return;
        approved = snapshot;
        win.close();
      });
    });
  }
  // Coalesce repeated requests of the same kind, but keep a saved Flash
  // restart distinct from a tray quit. Never inherit a window's consent.
  function requestExit(restart) {
    if (exits.has(restart)) return exits.get(restart);
    const pending = confirmExit(restart, exits.get(!restart)).finally(() => exits.delete(restart));
    exits.set(restart, pending);
    return pending;
  }
  async function confirmExit(restart, previous) {
    if (previous) await previous;
    if (prompting.size) await Promise.all(prompting.values());
    if (closingTabs.size) await Promise.all(closingTabs.values());
    if (quitting()) return;
    const snapshot = pages();
    const detail = snapshot.size ? '全部 ' + snapshot.size + ' 个游戏标签会断开，相关自动任务也会停止。' : '';
    const ok = await ask(null, restart ? '设置已保存，重启后生效。' : '退出 EasyLauncher？',
      detail, restart ? '立即重启' : '退出启动器', restart ? '稍后' : '取消');
    if (!ok || !covers(snapshot)) return;
    if (restart) app.relaunch();
    approvedQuit = true;
    try { app.quit(); }
    finally { approvedQuit = false; }
  }
  // Intercept quit before the launcher disarms login state or stops services.
  // Once accepted, the individual window close events must not prompt again.
  function allowQuit(event) {
    if (quitting() || approvedQuit || !enabled() || (!exits.size && !prompting.size && !pages().size)) return true;
    event.preventDefault();
    void requestExit(false);
    return false;
  }
  return { confirmTab, protect, allowQuit, restart:() => requestExit(true) };
}

module.exports = { createGameCloseGuard };
