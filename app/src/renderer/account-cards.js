'use strict';
(function () {
  const escape = value => String(value || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const labels = { saved:'再次进入会打开这个区服原有的浏览器会话，是否需要登录由官方页面决定', missing:'可从这张卡打开官方登录页' };
  const statusNames = { saved:'已记住此设备', missing:'官方登录' };
  function html(accounts) {
    if (!accounts.length) return '<div class="account-sidebar-hint">暂无账号<br>新建游戏标签并登录后，将自动记录账号与区服</div>';
    return accounts.map(a => {
      const key = escape(a.id), zone = escape(a.zoneId);
      const power = zone && window.EasyWeeklyPower.label(a.weeklyPower);
      const status = a.deviceRemembered ? 'saved' : 'missing';
      const title = a.zoneName || (a.zoneId ? a.zoneId + '区' : '未绑定区服');
      return '<div class="account-sidebar-item" draggable="true" data-account-id="' + key + '">' +
        '<div class="account-card-heading"><span class="account-sidebar-win-name" title="' + escape(title) + '">' + escape(title) + '</span>' +
        '<span class="account-drag-handle" title="拖动卡片排序" aria-label="拖动卡片排序">⠿</span></div>' +
        (a.windowName ? '<div class="account-card-alias" title="' + escape(a.windowName) + '">' + escape(a.windowName) + '</div>' : '') +
        '<div class="account-card-details"><span class="account-sidebar-qq">QQ ' + escape(a.qq) + '</span>' +
        '<span class="credential-status" title="' + escape(labels[status] || labels.missing) + '"><span class="credential-dot ' + escape(status) + '" aria-hidden="true"></span>' + escape(statusNames[status] || statusNames.missing) + '</span></div>' +
        (power ? '<button class="weekly-power" title="查看或清除战力记录" data-power-id="' + key + '">' +
          escape(power) + '</button>' : '') +
        '<div class="account-sidebar-actions' + (a.deviceRemembered ? '' : ' without-credential') + '">' +
        '<button class="account-sidebar-action-btn open" data-open-id="' + key + '" data-open-zone="' + zone + '">进入</button>' +
        (a.deviceRemembered ? '<button class="account-sidebar-action-btn" data-clear-cred-id="' + key + '" data-clear-zone="' + zone + '">忘记登录</button>' : '') +
        '<button class="account-sidebar-action-btn edit" data-edit-id="' + key + '">编辑</button>' +
        '<button class="account-sidebar-action-btn delete" data-delete-id="' + key + '">删除</button></div></div>';
    }).join('');
  }
  function groupHtml(groups, accounts, collapseOverrides) {
    const cards = new Map(groups.map(group => [group.id, []]));
    for (const account of accounts) cards.get(account.groupId)?.push(account);
    return groups.map((group, index) => {
      const key = escape(group.id), rows = cards.get(group.id);
      const closed = collapseOverrides.get(group.id) ?? (index !== 0);
      return `<section class="account-group" data-group-id="${key}">
        <div class="account-group-header" draggable="true" data-sort-id="${key}">
          <button type="button" class="account-group-toggle" data-toggle-group="${key}" aria-expanded="${!closed}" aria-controls="account-group-${key}">
            <span class="account-group-arrow" aria-hidden="true"></span><span class="account-group-name" title="${escape(group.name)}">${escape(group.name)}</span>
            ${index === 0 ? '<span class="account-group-default">默认</span>' : ''}<span class="account-group-count">${rows.length}</span>
          </button>
          <button type="button" class="account-sidebar-btn account-group-launch" data-launch-group="${key}"${rows.length ? '' : ' disabled'}>启动分组</button>
          <span class="account-group-grip" title="上下拖动调整分组顺序" aria-hidden="true">⠿</span>
        </div>
        <div class="account-group-cards" id="account-group-${key}"${closed ? ' hidden' : ''}>${rows.length ? html(rows) : '<div class="account-sidebar-hint">暂无角色</div>'}</div>
      </section>`;
    }).join('');
  }
  function bindDrag(list, { selector, key, scope, order, save }) {
    let dragged = null;
    const clearMarkers = () => list.querySelectorAll('.drop-before,.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
    const reset = () => { if (dragged) dragged.element.classList.remove('dragging'); dragged = null; clearMarkers(); };
    function destination(event) {
      const targetScope = scope(event.target);
      if (targetScope && targetScope !== dragged.scope) return null;
      const cards = [...dragged.scope.querySelectorAll(selector)].filter(card => card !== dragged.element && card.getClientRects().length);
      const direct = event.target.closest(selector);
      if (direct === dragged.element) return null;
      const card = direct || cards.reduce((near, candidate) => {
        const distance = el => { const r = el.getBoundingClientRect(); return Math.abs(event.clientY - (r.top + r.height / 2)); };
        return !near || distance(candidate) < distance(near) ? candidate : near;
      }, null);
      if (!card) return null;
      const ids = order(dragged.scope), from = ids.indexOf(dragged.id), at = ids.indexOf(key(card));
      return from < 0 || at < 0 ? null : { card, after: from < at };
    }
    list.addEventListener('dragstart', event => {
      const card = event.target.closest(selector);
      if (!card) return;
      if (event.target.closest('button')) { event.preventDefault(); return; }
      dragged = { element: card, id: key(card), scope: scope(card) }; card.classList.add('dragging');
      event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', dragged.id);
    });
    list.addEventListener('dragover', event => {
      if (!dragged) return;
      clearMarkers();
      const target = destination(event); if (!target) return;
      event.preventDefault(); event.dataTransfer.dropEffect = 'move';
      target.card.classList.add(target.after ? 'drop-after' : 'drop-before');
    });
    list.addEventListener('drop', event => {
      if (!dragged) return;
      const destinationInfo = destination(event); if (!destinationInfo) { reset(); return; }
      event.preventDefault();
      const { id, scope } = dragged;
      const ids = order(scope), from = ids.indexOf(id), target = key(destinationInfo.card);
      if (from >= 0 && target !== id) {
        ids.splice(from, 1); const at = ids.indexOf(target);
        if (at >= 0) { ids.splice(at + (destinationInfo.after ? 1 : 0), 0, id); save(scope, ids); }
      }
      reset();
    });
    list.addEventListener('dragend', reset);
  }
  window.EasyAccountCards = { html, groupHtml, bindDrag };
})();
