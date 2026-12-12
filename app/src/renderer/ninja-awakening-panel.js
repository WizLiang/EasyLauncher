'use strict';

window.EasyAwakeningPanel = {
  install(ipc, activeGuestId) {
    const container = document.getElementById('container');
    const dialog = document.getElementById('awakening-dialog');
    const message = document.getElementById('awakening-message');
    const close = document.getElementById('close-awakening');
    const start = document.getElementById('start-awakening');
    const stop = document.getElementById('stop-awakening');
    let previewId = null, runningId = null, revision = 0;

    function display(text) {
      message.textContent = text;
      start.hidden = true;
      if (!dialog.open) dialog.showModal();
      close.focus();
    }

    async function open() {
      if (runningId !== null) { stop.focus(); return; }
      const id = activeGuestId();
      const request = ++revision;
      previewId = null;
      if (!id) { display('请先打开游戏标签。'); return; }
      display('正在检查当前忍者的觉醒页面…');
      try {
        const { visible } = await ipc.invoke('ninja-awakening', 'preview', id);
        if (!dialog.open || request !== revision) return;
        if (id !== activeGuestId()) { display('游戏标签已切换，请重新打开批量觉醒。'); return; }
        previewId = id;
        message.textContent = '当前可见 ' + visible + ' 名带感叹号的忍者。将从列表顶部按顺序检查，只点可用的橙色「一键觉醒」，每人一次。游戏按自己的规则消耗共用材料，灰色按钮会跳过。';
        start.hidden = false;
      } catch (error) {
        if (dialog.open && request === revision) display(reason(error));
      }
    }

    function reason(error) {
      return String(error.message || error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
    }

    function dismiss() {
      if (!dialog.open) return false;
      previewId = null;
      revision++;
      dialog.close();
      return true;
    }

    async function run() {
      const id = previewId;
      if (runningId !== null || !id || id !== activeGuestId()) {
        display('游戏标签已切换，请重新打开批量觉醒。');
        return;
      }
      dismiss();
      runningId = id;
      stop.textContent = '停止觉醒';
      stop.disabled = false;
      stop.hidden = false;
      stop.focus();
      container.classList.add('awakening-running');
      let text;
      try {
        const result = await ipc.invoke('ninja-awakening', 'run', id);
        text = '已觉醒 ' + result.confirmed + ' 人，跳过 ' + result.skipped + ' 人。';
        if (result.unconfirmed) text += ' 有 ' + result.unconfirmed + ' 次点击待核实。';
        text += '\n' + result.message;
      } catch (error) { text = reason(error); }
      runningId = null;
      container.classList.remove('awakening-running');
      stop.hidden = true;
      display(text);
    }

    start.addEventListener('click', run);
    close.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
    stop.addEventListener('click', async () => {
      if (runningId === null) return;
      stop.disabled = true;
      stop.textContent = '正在停止…';
      try { await ipc.invoke('ninja-awakening', 'stop', runningId); }
      catch (error) { stop.disabled = false; stop.title = reason(error); }
    });
    ipc.on('ninja-awakening-progress', (_event, id, confirmed, skipped) => {
      if (id === runningId && !stop.disabled) stop.textContent = '停止觉醒（已觉醒 ' + confirmed + '，跳过 ' + skipped + '）';
    });
    return { open, dismiss };
  }
};
