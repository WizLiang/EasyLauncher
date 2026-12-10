'use strict';
const params = new URLSearchParams(location.search);
if (params.get('dark') === 'true') document.documentElement.dataset.theme = 'dark';
for (const text of JSON.parse(params.get('text'))) {
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  document.getElementById('noticeText').appendChild(paragraph);
}
document.getElementById('exit').onclick = () => window.close();
document.getElementById('accept').onclick = () => window.usageNotice.accept(document.getElementById('remember').checked);
