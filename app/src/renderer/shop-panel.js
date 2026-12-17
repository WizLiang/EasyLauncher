'use strict';

window.EasyShopPanel = {
  install({ container, activeGuestId, invoke }) {
    const groups = window.EasyShopItems;
    const names = Object.fromEntries(groups.flatMap(group => group.items));
    const sessions = new Map();
    const openShops = new Set();
    const card = document.createElement('aside');
    card.className = 'easy-shop-card';
    card.hidden = true;
    card.setAttribute('aria-label', '杂货屋自动购买');
    card.innerHTML = `<strong>自动购买</strong>
      <div class="easy-shop-actions"><button type="button" class="easy-shop-run">一键购买</button><button type="button" class="easy-shop-settings">配置</button></div>
      <p class="easy-shop-status" role="status" hidden></p>
      <details class="easy-shop-results" hidden><summary>购买明细</summary><ul></ul></details>`;
    container.append(card);
    const runButton = card.querySelector('.easy-shop-run');
    const settingsButton = card.querySelector('.easy-shop-settings');
    const status = card.querySelector('.easy-shop-status');
    const details = card.querySelector('details');
    let dialog, shownId, busy = false, enabled = false, revision = 0, stateTimer, positionFrame, positionRevision = 0;
    let inlineChoices = false, dismissChoices;

    function active(result) { return result?.status === 'running' || result?.status === 'password'; }
    function apply(id, result) {
      if (result?.status === 'idle') sessions.delete(id);
      else sessions.set(id, result);
      if (id === shownId) { render(); scheduleState(); }
    }
    function render() {
      const result = sessions.get(shownId);
      const label = result?.status === 'password' ? '继续购买' : result?.status === 'running' ? '停止' : '一键购买';
      runButton.textContent = label;
      runButton.disabled = busy;
      settingsButton.hidden = active(result) && result.status !== 'password';
      settingsButton.textContent = result?.status === 'password' ? '停止' : '配置';
      settingsButton.disabled = busy;
      const message = result?.message || (active(result) && result.current ? '正在处理' + names[result.current] : '');
      if (status.textContent !== message) status.textContent = message;
      status.hidden = !message;
      const rows = result?.results || [];
      details.hidden = !rows.length;
      const entries = rows.map(row => names[row.key] + ' · ' + (row.quantity ? '已购买 ' + row.quantity : row.reason));
      const list = details.querySelector('ul');
      if (list.textContent !== entries.join('')) list.replaceChildren(...entries.map(entry => {
        const li = document.createElement('li');
        li.textContent = entry;
        return li;
      }));
    }
    function closeSettings() {
      if (!dialog) return;
      dismissChoices?.();
      dismissChoices = null;
      dialog.remove();
      dialog = null;
      if (!card.hidden) settingsButton.focus({ preventScroll: true });
    }
    // Electron can route Escape through the window shortcut before DOM keydown.
    function dismiss() {
      if (!dialog) return false;
      if (!dismissChoices?.(true)) closeSettings();
      return true;
    }
    function showSettings(id, plan) {
      closeSettings();
      dialog = document.createElement('div');
      dialog.className = 'daily-overlay easy-shop-overlay';
      dialog.innerHTML = `<form class="easy-shop-dialog" role="dialog" aria-modal="true" aria-labelledby="easyShopTitle">
        <header><h2 id="easyShopTitle">自动购买配置</h2><button type="button" class="daily-close" aria-label="关闭购买配置">×</button></header>
        <div class="easy-shop-groups"></div>
        <footer><p>数量按购买份数计算。余额不足时购买可支付的最大数量。</p>
          <p class="easy-shop-error" role="alert" hidden></p><div class="easy-shop-actions">
          <button type="button" class="easy-shop-save">保存</button><button type="button" class="easy-shop-run">保存并购买</button>
        </div></footer></form>`;
      const form = dialog.querySelector('form');
      const rows = dialog.querySelector('.easy-shop-groups');
      const error = dialog.querySelector('.easy-shop-error');
      for (const group of groups) {
        const section = document.createElement('fieldset');
        section.innerHTML = `<legend>${group.label}</legend>`;
        for (const [key, name] of group.items) {
          const row = document.createElement('div');
          row.className = 'easy-shop-item';
          row.dataset.product = key;
          row.innerHTML = `<label for="shop-${key}">${name}</label><select id="shop-${key}">
            <option value="off">不购买</option><option value="remaining">购买剩余</option><option value="quantity">指定数量</option>
            </select><input type="number" min="1" max="2147483647" step="1" required aria-label="${name}购买数量">`;
          const mode = row.querySelector('select'), quantity = row.querySelector('input');
          mode.value = plan[key] === undefined ? 'off' : plan[key] === null ? 'remaining' : 'quantity';
          quantity.value = plan[key] ?? 1;
          mode.onchange = () => { quantity.hidden = quantity.disabled = mode.value !== 'quantity'; };
          mode.onchange();
          section.append(row);
        }
        rows.append(section);
      }
      async function save(start) {
        if (!enabled || busy || activeGuestId() !== id || !form.reportValidity()) return;
        const currentRevision = revision;
        const next = {};
        for (const row of rows.querySelectorAll('[data-product]')) {
          const mode = row.querySelector('select').value;
          if (mode !== 'off') next[row.dataset.product] = mode === 'remaining' ? null : row.querySelector('input').valueAsNumber;
        }
        if (start && !Object.keys(next).length) {
          error.textContent = '请先选择要购买的商品'; error.hidden = false;
          return;
        }
        busy = true;
        const buttons = form.querySelectorAll('footer button');
        for (const button of buttons) button.disabled = true;
        try {
          const response = await invoke('shop-purchase', start ? 'start' : 'save', id, next);
          if (currentRevision !== revision) return;
          if (start) apply(id, response);
          closeSettings();
        } catch (err) {
          error.textContent = err.message; error.hidden = false;
        } finally {
          busy = false;
          for (const button of buttons) button.disabled = false;
          render();
        }
      }
      // Enter in a quantity field must never start a purchase.
      form.onsubmit = event => event.preventDefault();
      form.querySelector('.easy-shop-save').onclick = () => save(false);
      form.querySelector('.easy-shop-run').onclick = () => save(true);
      form.querySelector('.daily-close').onclick = closeSettings;
      dialog.onclick = event => { if (event.target === dialog) closeSettings(); };
      dialog.onkeydown = event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); }
        if (event.key === 'Tab') {
          const controls = [...form.querySelectorAll('input:not(:disabled), select:not(:disabled), button:not(:disabled)')];
          if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls[controls.length - 1].focus(); }
          else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) { event.preventDefault(); controls[0].focus(); }
        }
      };
      document.body.append(dialog);
      if (inlineChoices) dismissChoices = window.enableSettingChoices(dialog);
      form.querySelector('.daily-close').focus();
    }

    async function perform(kind) {
      const id = activeGuestId();
      if (!enabled || !id || id !== shownId || busy) return;
      const currentRevision = revision;
      busy = true;
      render();
      try {
        const current = sessions.get(id);
        if (kind === 'settings' && current?.status === 'password') kind = 'cancel';
        if (kind === 'run' && active(current)) kind = current.status === 'password' ? 'resume' : 'cancel';
        if (kind === 'settings' || kind === 'run') {
          const plan = await invoke('shop-purchase', 'load', id);
          if (activeGuestId() !== id || currentRevision !== revision) return;
          if (kind === 'settings' || !Object.keys(plan).length) {
            showSettings(id, plan);
            return;
          }
          const result = await invoke('shop-purchase', 'start', id, plan);
          if (currentRevision === revision) apply(id, result);
        } else {
          const result = await invoke('shop-purchase', kind, id);
          if (currentRevision === revision) apply(id, result);
        }
      } catch (error) {
        if (currentRevision === revision) apply(id, { ...sessions.get(id), message: error.message });
      } finally { busy = false; render(); }
    }
    runButton.onclick = () => perform('run');
    settingsButton.onclick = () => perform('settings');
    function refresh() {
      const id = activeGuestId();
      if (id !== shownId) {
        closeSettings();
        shownId = id;
        card.hidden = true;
        details.open = false;
        render();
      }
      if (!enabled || !openShops.has(id)) {
        positionRevision++;
        card.hidden = true;
        closeSettings();
      } else if (!positionFrame) {
        positionFrame = requestAnimationFrame(updatePosition);
      }
      scheduleState();
    }
    async function updatePosition() {
      positionFrame = null;
      const id = shownId;
      if (!enabled || !openShops.has(id) || document.hidden) return;
      const currentRevision = ++positionRevision;
      try {
        const place = await invoke('shop-purchase', 'locate', id);
        if (id !== shownId || currentRevision !== positionRevision) return;
        card.hidden = !place.open;
        if (!place.open) return;
        card.style.left = Math.max(.24, Math.min(.99, place.x)) * 100 + '%';
        card.style.top = Math.max(.03, Math.min(.7, place.y)) * 100 + '%';
      } catch (_) { if (id === shownId && currentRevision === positionRevision) card.hidden = true; }
    }
    function scheduleState() {
      if (!enabled || document.hidden || !active(sessions.get(shownId))) {
        clearTimeout(stateTimer);
        stateTimer = null;
      } else if (!stateTimer) stateTimer = setTimeout(checkState, 400);
    }
    async function checkState() {
      stateTimer = null;
      const id = shownId, currentRevision = revision;
      try {
        if (!enabled || id !== activeGuestId() || document.hidden || busy || !active(sessions.get(id))) return;
        const result = await invoke('shop-purchase', 'state', id);
        if (currentRevision === revision && active(sessions.get(id))) apply(id, result);
      } catch (error) {
        if (currentRevision === revision && id === activeGuestId()) apply(id, { status: 'error', message: error.message });
      }
      finally { scheduleState(); }
    }
    new ResizeObserver(refresh).observe(container);
    document.addEventListener('visibilitychange', refresh);
    return {
      refresh,
      dismiss,
      setShopOpen(id, open) {
        if (open) openShops.add(id);
        else openShops.delete(id);
        if (id === activeGuestId()) refresh();
      },
      forget(id) {
        sessions.delete(id);
        openShops.delete(id);
      },
      setEnabled(value, wine = inlineChoices) {
        inlineChoices = wine;
        if (enabled === value) return;
        enabled = value;
        revision++;
        if (!enabled) {
          card.hidden = true;
          details.open = false;
          closeSettings();
          sessions.clear();
          openShops.clear();
          render();
        }
        refresh();
      },
    };
  },
};
