'use strict';
(function () {
  const keys = window.EasyShortcutKeys;
  window.createShortcutSettings = function (api, initial, showError, updateSettings = () => {}) {
    const list = document.getElementById('shortcutList'), speedSlot = document.getElementById('speedToggleControl'), reset = document.getElementById('resetShortcuts');
    let current = keys.validate(initial), busy = false;
    function render() {
      list.replaceChildren();
      speedSlot.replaceChildren();
      for (const d of keys.definitions) {
        const label = document.createElement('label'); label.className = 'shortcut-row';
        const title = document.createElement('span'); title.textContent = d.label;
        const control = document.createElement('span'); control.className = 'shortcut-control';
        const input = document.createElement('input'); input.type = 'text'; input.readOnly = true; input.value = current[d.id] === 'Space' ? '空格' : current[d.id]; input.placeholder = '未设置'; input.dataset.shortcutId = d.id;
        input.setAttribute('aria-label', d.label); input.title = '点击后按下新的组合键';
        input.onkeydown = event => {
          event.preventDefault(); event.stopPropagation(); if (busy || event.repeat) return;
          const value = keys.fromEvent(event);
          if (!value) { if (!['Control','Alt','Shift'].includes(event.key)) showError('此按键不支持，请使用 Ctrl/Alt 组合键或功能键'); return; }
          save({ ...current, [d.id]: value });
        };
        const clear = document.createElement('button'); clear.type = 'button'; clear.textContent = '×'; clear.setAttribute('aria-label', '清除' + d.label); clear.onclick = () => save({ ...current, [d.id]: '' });
        control.append(window.EasyHelp.button(d.id, d.label), input, clear);
        if (d.id === 'toggle-speed') speedSlot.append(control);
        else { label.append(title, control); list.append(label); }
      }
    }
    async function save(next) {
      if (busy) return;
      try {
        next = keys.validate(next); busy = true;
        const state = await api.invoke('set-setting', 'shortcuts', next); current = state.shortcuts; updateSettings(state);
        document.getElementById('message').textContent = ''; render();
      } catch (error) { showError(error); }
      finally { busy = false; }
    }
    reset.onclick = async () => {
      if (busy) return;
      try {
        const state = await api.invoke('set-setting', 'speedToggleRate', 10); updateSettings(state);
        document.getElementById('speedToggleRate').value = '10';
        await save({ ...keys.defaults });
      } catch (error) { showError(error); }
    }; render();
    api.on('shortcuts-update', (_event, map) => { current = keys.validate(map); render(); });
  };
})();
