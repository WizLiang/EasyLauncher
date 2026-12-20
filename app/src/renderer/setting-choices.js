'use strict';

// Keep the select as the source of the displayed value, disabled state and change events.
// Wine draws the choices inside the launcher instead of opening a separate native window.
window.enableSettingChoices = function (dialog = null) {
  const menu = document.createElement('div');
  menu.id = 'settingChoices';
  menu.setAttribute('role', 'listbox');
  let owner = null;

  function close(restoreFocus = false) {
    if (!owner) return false;
    const select = owner;
    owner = null;
    document.removeEventListener('pointerdown', dismissOutside, true);
    document.removeEventListener('focusin', dismissOutside);
    document.removeEventListener('scroll', dismissOnScroll, true);
    window.removeEventListener('resize', dismiss);
    window.removeEventListener('blur', dismiss);
    select.setAttribute('aria-expanded', 'false');
    select.removeAttribute('aria-controls');
    menu.remove();
    if (restoreFocus) select.focus({ preventScroll: true });
    return true;
  }

  function open(select) {
    close();
    if (select.matches(':disabled') || !select.options.length) return;
    owner = select;
    select.setAttribute('aria-expanded', 'true');
    select.setAttribute('aria-controls', menu.id);
    const label = select.labels[0];
    menu.setAttribute('aria-label', select.getAttribute('aria-label') || label?.firstChild?.textContent.trim() || select.id);
    const choices = Array.from(select.options, option => {
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(option.selected));
      button.textContent = option.label;
      button.disabled = option.disabled;
      button.onclick = () => {
        const changed = owner === select && !select.matches(':disabled') && !option.disabled && !option.selected;
        close(true);
        if (changed) {
          select.selectedIndex = option.index;
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      };
      return button;
    });
    menu.replaceChildren(...choices);
    const rect = select.getBoundingClientRect();
    const gap = 4;
    const below = window.innerHeight - rect.bottom - gap * 2;
    const above = rect.top - gap * 2;
    menu.style.minWidth = rect.width + 'px';
    menu.style.maxHeight = Math.max(above, below) + 'px';
    (dialog || document.body).append(menu);
    const height = menu.offsetHeight;
    menu.style.top = (height > below && above > below ? rect.top - height - gap : rect.bottom + gap) + 'px';
    menu.style.left = Math.max(gap, Math.min(rect.left, window.innerWidth - menu.offsetWidth - gap)) + 'px';
    const current = choices[select.selectedIndex];
    (current && !current.disabled ? current : choices.find(button => !button.disabled))?.focus({ preventScroll: true });
    menu.querySelector(':focus')?.scrollIntoView({ block: 'nearest' });
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('scroll', dismissOnScroll, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
  }

  const selects = dialog ? dialog.querySelectorAll('select') : document.querySelectorAll('main select');
  for (const select of selects) {
    // The help button also lives in this label and would otherwise be its first control.
    const label = select.closest('label');
    if (label && select.id) label.htmlFor = select.id;
    select.setAttribute('aria-haspopup', 'listbox');
    select.setAttribute('aria-expanded', 'false');
    select.addEventListener('mousedown', event => {
      if (event.button === 0) event.preventDefault();
    });
    select.addEventListener('click', event => {
      event.preventDefault();
      if (owner === select) close(true);
      else open(select);
    });
    select.addEventListener('keydown', event => {
      if (!['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(event.key)) return;
      event.preventDefault();
      document.documentElement.classList.add('keyboard-nav');
      open(select);
    });
  }
  menu.addEventListener('keydown', event => {
    if (event.key === 'Tab' || event.key === 'Escape') {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); }
      close(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    document.documentElement.classList.add('keyboard-nav');
    const buttons = Array.from(menu.querySelectorAll('button:enabled'));
    let index = buttons.indexOf(document.activeElement);
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = buttons.length - 1;
    else index += event.key === 'ArrowDown' ? 1 : -1;
    buttons[Math.max(0, Math.min(buttons.length - 1, index))]?.focus();
  });
  function dismissOutside(event) {
    if (owner && event.target !== owner && !menu.contains(event.target)) close();
  }
  function dismissOnScroll(event) {
    if (owner && !menu.contains(event.target)) close();
  }
  function dismiss() { close(); }
  return close;
};
