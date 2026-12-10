'use strict';

window.EasyMeowQuizPanel = (() => {
  let current;
  function open({ guestId, invoke, restoreFocus }) {
    current?.close();
    const overlay = document.createElement('div');
    overlay.className = 'daily-overlay';
    overlay.innerHTML = `
      <section class="daily-page meow-quiz-page" role="dialog" aria-modal="true" aria-labelledby="meowQuizTitle">
        <header class="daily-header">
          <div><h2 id="meowQuizTitle">喵问答辅助</h2><p>请先手动报名并进入喵问答场地。</p></div>
          <button type="button" class="daily-close" aria-label="关闭喵问答面板">×</button>
        </header>
        <div class="daily-run-controls">
          <p class="daily-run-status" role="status">正在读取状态…</p>
          <div class="daily-run-buttons">
            <button type="button" class="daily-run" disabled>▷ 开始</button>
            <button type="button" class="daily-stop" disabled>停止</button>
          </div>
          <p class="daily-error" role="alert" hidden></p>
        </div>
        <div class="daily-feed" role="log" aria-live="polite" aria-label="答题记录"></div>
        <footer class="daily-footer">优先使用题库。剩 5 秒时，本题新到玩家计 1 票，上一题新到正确选项且继续留守的玩家计半票。同票选最近的可选项。启动会停止本标签页的自动日常，关闭面板后可继续答题。</footer>
      </section>`;
    const closeButton = overlay.querySelector('.daily-close');
    const startButton = overlay.querySelector('.daily-run');
    const stopButton = overlay.querySelector('.daily-stop');
    const status = overlay.querySelector('.daily-run-status');
    const error = overlay.querySelector('.daily-error');
    const feed = overlay.querySelector('.daily-feed');
    let pending = false;
    let state;
    let displayed = [];
    function apply(next) {
      state = next;
      status.textContent = next.summary;
      startButton.disabled = pending || next.active || next.starting || next.stopping;
      stopButton.disabled = pending || next.stopping || !next.active;
      const lines = next.activity || [];
      if (displayed.length === lines.length && displayed.every((line, index) => line === lines[index])) return;
      displayed = lines;
      feed.replaceChildren(...lines.map(message => {
        const row = document.createElement('p');
        row.textContent = message;
        return row;
      }));
      feed.scrollTop = feed.scrollHeight;
    }
    const panel = { guestId, apply, close };
    async function send(action) {
      if (pending) return;
      pending = true;
      startButton.disabled = stopButton.disabled = true;
      error.hidden = true;
      try {
        const next = await invoke('meow-quiz', action, guestId);
        if (current === panel) state = next;
      } catch (failure) {
        if (current === panel) {
          error.textContent = failure.message.replace(/^(?:Uncaught Error: )?Error invoking remote method '[^']+': (?:Error: )?/, '');
          error.hidden = false;
        }
      } finally {
        pending = false;
        if (current === panel && state) apply(state);
      }
    }
    function close() {
      if (current !== panel) return;
      current = null;
      overlay.remove();
      restoreFocus?.focus();
    }
    closeButton.addEventListener('click', close);
    startButton.addEventListener('click', () => send('start'));
    stopButton.addEventListener('click', () => send('stop'));
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
      if (event.key === 'Tab') {
        const buttons = [closeButton, startButton, stopButton].filter(button => !button.disabled);
        const index = buttons.indexOf(document.activeElement);
        event.preventDefault();
        buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
      }
    });
    current = panel;
    document.body.appendChild(overlay);
    closeButton.focus();
    send('state');
  }
  return {
    open,
    close: () => current?.close(),
    update: (guestId, state) => { if (current?.guestId === guestId) current.apply(state); }
  };
})();
