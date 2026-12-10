'use strict';
(function (root) {
  const definitions = [
    ['toggle-speed', '1 倍 / 自定义倍速切换', 'Space'],
    ['boss-key', '老板键：隐藏 / 恢复窗口', 'Ctrl+Alt+H'],
    ['toggle-tabs', '打开 / 关闭标签侧栏', 'Alt+L'],
    ['toggle-accounts', '打开 / 关闭账号侧栏', 'Alt+A'],
    ['next-tab', '下一个标签', 'Ctrl+Tab'], ['prev-tab', '上一个标签', 'Ctrl+Shift+Tab'],
    ['new-tab', '新建标签', 'Ctrl+T'], ['close-tab', '关闭当前标签', 'Ctrl+W'],
    ['fullscreen', '全屏 / 退出全屏', 'F11'], ['refresh', '刷新当前标签', 'F5'],
    ['refresh-alternate', '刷新当前标签（备用键）', 'Ctrl+R', 'refresh'],
    ['mute', '静音 / 取消静音', 'Alt+M'], ['more', '打开更多菜单', 'Alt+S'],
    ['escape', '关闭弹层 / 转发游戏 Esc', 'Escape'], ['close-window', '关闭游戏窗口', 'Ctrl+Alt+W'],
    ...Array.from({ length: 9 }, (_, i) => ['switch-tab:' + (i + 1), '切换到第 ' + (i + 1) + ' 个标签', 'Alt+' + (i + 1)])
  ].map(([id, label, key, action]) => Object.freeze({ id, label, key, action: action || id }));
  const defaults = Object.freeze(Object.fromEntries(definitions.map(d => [d.id, d.key])));
  const aliases = { esc: 'Escape', escape: 'Escape', tab: 'Tab', enter: 'Enter', return: 'Enter', space: 'Space', backspace: 'Backspace', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown' };
  function normalize(value) {
    if (value === '') return '';
    if (typeof value !== 'string' || value.length > 60) throw new Error('无效快捷键');
    const parts = value.split('+').map(s => s.trim());
    const raw = parts.pop(), key = aliases[raw.toLowerCase()] || (/^[a-z0-9]$/i.test(raw) || /^F(?:[1-9]|1\d|2[0-4])$/i.test(raw) ? raw.toUpperCase() : '');
    const mods = parts.map(s => s.toLowerCase() === 'control' ? 'Ctrl' : ({ ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' }[s.toLowerCase()]));
    if (!key || mods.some(m => !m) || new Set(mods).size !== mods.length) throw new Error('请使用 Ctrl、Alt、Shift、字母数字、功能键或方向键');
    if (!mods.includes('Ctrl') && !mods.includes('Alt') && !/^F\d+$/.test(key) && !['Escape','Space'].includes(key)) throw new Error('普通按键请搭配 Ctrl 或 Alt，避免影响游戏输入');
    const result = ['Ctrl', 'Alt', 'Shift'].filter(m => mods.includes(m)).concat(key).join('+');
    if (['Alt+F4', 'Alt+Tab', 'Alt+Shift+Tab', 'Ctrl+Alt+Delete', 'Ctrl+Shift+Escape', 'Ctrl+Escape'].includes(result)) throw new Error('这个组合由 Windows 保留，请换一个快捷键');
    return result;
  }
  function validate(map) {
    if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).some(k => !Object.prototype.hasOwnProperty.call(defaults, k))) throw new Error('无效快捷键设置');
    const result = {}, used = new Map(), specified = new Set(Object.values(map).filter(Boolean).map(normalize));
    for (const d of definitions) {
      const value = normalize(Object.prototype.hasOwnProperty.call(map, d.id) ? map[d.id] : specified.has(defaults[d.id]) ? '' : defaults[d.id]);
      if (value && used.has(value)) throw new Error('快捷键与“' + used.get(value) + '”重复');
      if (value) used.set(value, d.label);
      result[d.id] = value;
    }
    return result;
  }
  function fromEvent(event) {
    if (event.isComposing || event.metaKey || event.meta) return '';
    let key = event.key === ' ' ? 'Space' : event.key || '';
    if (['Control', 'Alt', 'Shift', 'Meta', 'Unidentified', 'Process'].includes(key)) return '';
    if (!aliases[key.toLowerCase()] && !/^[a-z0-9]$|^F\d+$/i.test(key)) {
      if (/^Key[A-Z]$/.test(event.code || '')) key = event.code.slice(3);
      if (/^Digit\d$/.test(event.code || '')) key = event.code.slice(5);
    }
    const mods = [];
    if (event.ctrlKey || event.control) mods.push('Ctrl');
    if (event.altKey || event.alt) mods.push('Alt');
    if (event.shiftKey || event.shift) mods.push('Shift');
    try { return normalize(mods.concat(key).join('+')); } catch (_) { return ''; }
  }
  function match(input, map) {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return '';
    const key = fromEvent(input); if (!key) return '';
    const found = definitions.find(d => map[d.id] && map[d.id] === key);
    return found ? found.action : '';
  }
  const api = { definitions: Object.freeze(definitions), defaults, normalize, validate, fromEvent, match };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EasyShortcutKeys = api;
})(typeof window === 'undefined' ? globalThis : window);
