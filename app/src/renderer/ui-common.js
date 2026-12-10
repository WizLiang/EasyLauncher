'use strict';
(function () {
  document.addEventListener('pointerdown', () => document.documentElement.classList.remove('keyboard-nav'), true);
  document.addEventListener('keydown', event => { if (event.key === 'Tab') document.documentElement.classList.add('keyboard-nav'); }, true);
})();
