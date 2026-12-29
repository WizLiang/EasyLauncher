'use strict';

window.createAssistantPanel = function () {
  const panel = document.getElementById('assistantPanel');
  const search = document.getElementById('assistantSearch');
  const editable = document.getElementById('assistantEditable');
  const categories = panel.querySelectorAll('.assistant-categories button');
  const guide = document.getElementById('assistantGuide');
  const empty = document.getElementById('assistantEmpty');
  const reset = document.getElementById('assistantReset');
  let category = 'all';
  let hiddenMatch = false;

  // Index the original captions before help buttons and shortcut controls are inserted.
  // A multi-row feature keeps its instructions and dependent fields when filtered.
  function indexRow(row) {
    const keys = Array.from(row.querySelectorAll('input[id], select[id]'), input => input.id);
    if (row.dataset.shortcut) keys.push(row.dataset.shortcut);
    const text = [row.textContent, row.dataset.keywords, ...keys.map(window.EasyHelp.searchText)];
    return {
      row,
      categories: row.closest('[data-category]').dataset.category.split(' '),
      text: text.join(' ').toLowerCase()
    };
  }
  const groups = Array.from(panel.querySelectorAll('.assistant-group'), section => ({
    section,
    count: section.querySelector('h2 small'),
    switches: Array.from(section.querySelectorAll('input[type=checkbox]')),
    rows: Array.from(section.querySelectorAll(':scope > label, :scope > .assistant-item'), indexRow)
  }));
  const links = Array.from(guide.querySelectorAll('[data-category]'), indexRow);

  function refresh() {
    const query = search.value.trim().toLowerCase();
    const editableOnly = editable.getAttribute('aria-pressed') === 'true';
    hiddenMatch = false;
    panel.classList.toggle('editable-only', editableOnly);
    for (const button of categories) button.setAttribute('aria-pressed', String(button.value === category));

    function filterRows(items) {
      let visible = false;
      for (const { row, categories, text } of items) {
        const matches = text.includes(query);
        const inCategory = category === 'all' || categories.includes(category);
        // The carnival switch can be locked while its reminder threshold remains editable.
        const locked = row.matches('.page-locked') || (row.matches('.assistant-item') &&
          !row.querySelector('label:not(.page-locked):not([hidden])'));
        row.hidden = !matches || !inCategory || (editableOnly && locked);
        if (row.hidden && query && matches) hiddenMatch = true;
        if (!row.hidden) visible = true;
      }
      return visible;
    }
    const prefix = query || editableOnly || category !== 'all' ? '全组已开启 ' : '已开启 ';
    for (const { section, rows, switches, count } of groups) {
      section.hidden = !filterRows(rows);
      count.textContent = prefix + switches.filter(input => input.checked).length + '/' + switches.length;
    }
    guide.hidden = !filterRows(links);
    empty.hidden = !guide.hidden || groups.some(group => !group.section.hidden);
    if (!empty.hidden) reset.textContent = hiddenMatch ? '查看全部匹配项' : '清空筛选';
  }

  function showResults() {
    // A sticky search bar can still be in use several screens below the first match.
    const content = panel.querySelector('.panel-content');
    const main = panel.closest('main');
    const offset = content.getBoundingClientRect().top - main.getBoundingClientRect().top;
    const top = main.scrollTop + Math.min(0, offset);
    refresh();
    main.scrollTop = top;
  }

  search.addEventListener('input', showResults);
  for (const button of categories) button.onclick = () => {
    category = button.value;
    showResults();
  };
  editable.onclick = () => {
    editable.setAttribute('aria-pressed', String(editable.getAttribute('aria-pressed') !== 'true'));
    showResults();
  };
  reset.onclick = () => {
    if (!hiddenMatch) search.value = '';
    category = 'all';
    editable.setAttribute('aria-pressed', 'false');
    showResults();
    search.focus();
  };

  function syncLocks(pagesOpen) {
    editable.hidden = !pagesOpen;
    if (!pagesOpen) editable.setAttribute('aria-pressed', 'false');
    refresh();
  }
  return { refresh, syncLocks };
};
