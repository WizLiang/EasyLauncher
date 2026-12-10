'use strict';
window.createOperationPanel = function createOperationPanel(api, button, activeGuestId) {
  const panel = document.createElement('section');
  panel.className = 'menu-popover operation-panel';
  panel.setAttribute('aria-label', '鼠标记忆');
  panel.innerHTML = `
    <header><strong>鼠标记忆</strong><button type="button" data-close aria-label="关闭鼠标记忆面板">×</button></header>
    <div class="operation-row"><input type="text" maxlength="40" placeholder="录制名称" aria-label="录制名称">
    <button type="button" data-record>开始录制</button></div>
    <div class="operation-row"><select aria-label="已保存的录制"></select><button type="button" data-remove>删除</button></div>
    <div class="operation-row"><label>循环 <input type="number" min="1" max="9999" value="1"></label>
    <button type="button" data-play>回放</button><button type="button" data-stop>停止回放</button></div>
    <div role="status"></div>`;
  document.body.append(panel);
  const select = panel.querySelector('select');
  const name = panel.querySelector('input[type=text]');
  const status = panel.querySelector('[role=status]');
  const record = panel.querySelector('[data-record]');
  const play = panel.querySelector('[data-play]');
  const stop = panel.querySelector('[data-stop]');
  const remove = panel.querySelector('[data-remove]');
  let mode = 'idle', sequence = 0, disposed = false, busy = false;
  function setOpen(open) {
    panel.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      const left = Math.max(8, Math.min(button.getBoundingClientRect().left, innerWidth - panel.offsetWidth - 8));
      panel.style.left = left + 'px';
    }
  }
  function render(state) {
    mode = state.mode;
    button.dataset.mode = mode;
    const id = state.savedId || select.value;
    const options = state.scripts.map(script => new Option(script.name + ' · ' + script.count + ' 项', script.id));
    select.replaceChildren(...(options.length ? options : [new Option('暂无已保存的录制', '')]));
    select.disabled = !options.length;
    if (state.scripts.some(script => script.id === id)) select.value = id;
    const active = activeGuestId();
    record.textContent = mode === 'record' ? '停止并保存' : '开始录制';
    record.disabled = !active || mode === 'play';
    play.disabled = !active || mode !== 'idle' || !select.value;
    stop.hidden = mode !== 'play';
    stop.disabled = !active || mode !== 'play';
    remove.disabled = !select.value || mode !== 'idle';
    status.textContent = state.savedId ? '已保存，可以回放' :
      state.savedId === null ? '没有录到鼠标操作，请在游戏画面内操作后再停止' :
      mode === 'record' ? '录制中 · 已录 ' + state.count + ' 项' :
      mode === 'play' ? '正在回放 · 第 ' + state.playback.loop + '/' + state.playback.loops + ' 轮' :
      state.playbackResult ? state.playbackResult :
      !active ? '请先打开游戏标签' : options.length ? '' : '开始录制后，在游戏画面内操作';
  }
  async function refresh() {
    if (busy) return;
    const request = ++sequence;
    try {
      const state = await api.invoke('operation-recording', 'state', activeGuestId());
      if (!disposed && request === sequence) render(state);
    } catch (error) { if (!disposed && request === sequence) status.textContent = error.message; }
  }
  async function action(command) {
    if (busy) return;
    const id = activeGuestId();
    ++sequence;
    busy = true;
    try {
      const state = await api.invoke('operation-recording', command, id, {
        name: name.value, script: select.value, loops: panel.querySelector('input[type=number]').value
      });
      if (disposed || id !== activeGuestId()) return;
      render(state);
      if (command === 'record') setOpen(false);
    } catch (error) { if (!disposed) status.textContent = error.message; }
    finally {
      busy = false;
      if (!disposed && id !== activeGuestId()) refresh();
    }
  }
  panel.querySelector('[data-close]').onclick = () => setOpen(false);
  record.onclick = () => action(mode === 'record' ? 'stop' : 'record');
  play.onclick = () => action('play');
  stop.onclick = () => action('stop');
  remove.onclick = () => action('remove');
  function dismiss(event) {
    if (!panel.contains(event.target) && !button.contains(event.target)) setOpen(false);
  }
  document.addEventListener('pointerdown', dismiss);
  return {
    refresh,
    toggle() { setOpen(!panel.classList.contains('open')); refresh(); },
    dispose() {
      disposed = true;
      document.removeEventListener('pointerdown', dismiss);
      button.setAttribute('aria-expanded', 'false');
      delete button.dataset.mode;
      panel.remove();
    }
  };
};
