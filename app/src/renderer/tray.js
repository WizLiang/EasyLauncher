'use strict';
const panel = new URLSearchParams(location.search).get('panel');
if (panel === 'clipped' || panel === 'outlined') document.documentElement.classList.add(panel);
window.trayAPI.onTheme(theme => {
  const root = document.documentElement; root.dataset.theme=theme.mode; root.style.colorScheme=theme.scheme||theme.mode;
  for (const [key,value] of Object.entries({panel:theme.panel||theme.bg1,text:theme.text,line:theme.border,hover:theme.btnHover,accent:theme.accent})) root.style.setProperty('--'+key,value);
});
document.querySelectorAll('[data-action]').forEach(button => { button.onclick=()=>window.trayAPI.action(button.dataset.action); });
document.addEventListener('keydown',event=>{
  if (event.key==='Escape') { window.trayAPI.action('hide'); return; }
  const buttons=[...document.querySelectorAll('button')], at=buttons.indexOf(document.activeElement);
  if (event.key==='ArrowDown'||event.key==='ArrowUp') { event.preventDefault(); buttons[(at+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length].focus(); }
});

// Wine can miss the first repaint. Keep mouse hover and deliberate keyboard focus.
if (panel === 'clipped' || panel === 'outlined') {
  window.addEventListener('focus', () => requestAnimationFrame(() => requestAnimationFrame(() => {
    if (document.hasFocus() && document.activeElement === document.body && !document.querySelector('button:hover')) {
      document.querySelector('button[data-action="open"]').focus();
    }
  })));
}
