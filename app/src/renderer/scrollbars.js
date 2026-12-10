'use strict';
(function () {
  let active = null;
  function setActive(element) {
    if (active === element) return;
    if (active) active.classList.remove('scroll-edge-active');
    active = element;
    if (active) active.classList.add('scroll-edge-active');
  }
  function update(event) {
    if (event.buttons && active) return; // Keep the thumb visible throughout a drag.
    let element = event.target instanceof Element ? event.target : null;
    while (element && element !== document.documentElement) {
      const style = getComputedStyle(element), rect = element.getBoundingClientRect();
      if (/auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1 && event.clientX >= rect.right - 16 && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) { setActive(element); return; }
      element = element.parentElement;
    }
    setActive(null);
  }
  document.addEventListener('pointermove', update, true);
  document.addEventListener('pointerup', update, true);
  document.addEventListener('pointercancel', () => setActive(null), true);
  document.addEventListener('pointerout', event => { if (!event.relatedTarget && !event.buttons) setActive(null); }, true);
  window.addEventListener('blur', () => setActive(null));
})();
