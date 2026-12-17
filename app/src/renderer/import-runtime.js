'use strict';
const params = new URLSearchParams(location.search);
const missing = params.get('missing');
document.documentElement.dataset.scheme = params.get('scheme') === 'dark' ? 'dark' : 'light';
for (const [name,value] of Object.entries(JSON.parse(params.get('colors') || '{}'))) {
  if (/^[a-z]+$/.test(name) && /^#[\da-f]{6}$/i.test(value)) {
    document.documentElement.style.setProperty('--' + name,value);
  }
}
const statusLine = document.getElementById('status');
const buttons = [...document.querySelectorAll('button')];
function hint() {
  if (!missing) return '必需组件已就绪。可补齐可选组件，也可以关闭此窗口后正常启动。';
  const keys = missing.split(',');
  if (keys.length === 3) return '首次使用建议直接选择 1.4.1 ZIP，无需手动解压。选择 app.asar 时，请保留旁边的 flash 和 native 文件夹。';
  return '需要补齐或修复 ' + keys.map(key => key.split('/').pop()).join('、');
}
const intro = hint();
statusLine.textContent = intro;
// Give keyboard focus to the first action after the initial frame. Wine's
// software renderer can otherwise leave this window blank until the first Tab.
requestAnimationFrame(() => requestAnimationFrame(() => {
  const folder = document.getElementById('folder');
  if (document.activeElement === document.body && !folder.disabled) folder.focus();
}));

for (const button of buttons) {
  button.addEventListener('click', async () => {
    buttons.forEach(item => { item.disabled = true; });
    statusLine.className = '';
    statusLine.textContent = '选择来源后将校验并导入，请稍候…';
    try {
      const error = await window.importRuntime[button.id]();
      statusLine.textContent = error || intro;
      if (error) statusLine.className = 'error';
    } catch (_) {
      statusLine.className = 'error';
      statusLine.textContent = '导入未完成，请退出后重试。';
    } finally {
      buttons.forEach(item => { item.disabled = false; });
    }
  });
}
