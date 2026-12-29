'use strict';
(function () {
  const escape = value => String(value || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const labels = { local:'点「验证并进入」尝试续用原设备上的本角色登录。最终以官方验证为准。', stored:'旧记录仍在本机加密库中，未找到可直接使用的区服会话。请通过官方页面登录。', legacy:'已找到旧版记录，是否需要扫码由官方页面决定。', review:'官方页面尚未确认角色。请在原标签继续登录，加载失败可重试。', saved:'再次进入会打开这个区服原有的浏览器会话，是否需要登录由官方页面决定', missing:'此角色没有可直接使用的本机登录记录。请在官方页面扫码，也可选择页面提供的其他登录方式。' };
  const statusNames = { local:'本机待续登', stored:'旧记录保留', legacy:'旧版待验证', review:'登录待确认', saved:'已记住此设备', missing:'需扫码登录' };
  const qq = value => String(value || '').replace(/^o?0*(?=\d+$)/i,'');
  function findTab(tabs, account) {
    return tabs.find(tab => {
      // A login choice can predate a different window forgetting this device.
      if (tab._revoked || tab._chooseLogin) return false;
      if (tab._loadError) {
        if (!tab._pendingConfirmation || !account.loginNeedsReview || tab._authenticated || !tab._webview) return false;
        try { if (!account.loginGuests?.includes(tab._webview.getWebContentsId())) return false; }
        catch { return false; }
      }
      if (account.deviceRemembered) {
        if (account.pending) return false;
        if (tab._webview) {
          try { if (!account.reusableGuests?.includes(tab._webview.getWebContentsId())) return false; }
          catch { return false; }
        } else if (!tab._account?.deviceRemembered) return false;
      }
      // A manual login may have no launch card after navigation clears the live identity.
      const held = account.loginNeedsReview && !account.deviceRemembered && tab._pendingConfirmation;
      const role = tab._identity || (held && tab._lastConfirmed) || tab._account;
      if (!role) return false;
      if (!account.zoneId) return !role.zoneId && role.id === account.id;
      return qq(role.qq) === qq(account.qq) && role.zoneId === account.zoneId;
    });
  }
  function html(accounts, options = {}) {
    if (!accounts.length) return '<div class="account-sidebar-hint">暂无账号<br>新建游戏标签并登录后，将自动记录账号与区服</div>';
    return accounts.map(a => {
      const key = escape(a.id), zone = escape(a.zoneId);
      const tab = findTab(options.tabs || [], a);
      const active = options.active;
      const previous = active?._lastConfirmed;
      const canReenter = previous && !options.selected && !active._revoked && active._pendingConfirmation &&
        !active._authenticated && zone && active._returnCard === a.id && qq(previous.qq) === qq(a.qq) && previous.zoneId === a.zoneId;
      const current = active && !active._revoked && (tab === active || (active._authenticated &&
        active._identity && active._identity.qq === a.qq && active._identity.zoneId === a.zoneId && zone));
      const retry = tab?._loadError && !options.selected;
      const resume = current && a.loginNeedsReview && tab?._pendingConfirmation && !tab._authenticated;
      const label = retry ? '重试登录' : canReenter ? '重进' : resume ? '继续登录' : current ? '当前角色' : tab ? '切换' : a.chooseFreshLogin ? '选择登录' : a.canVerifyLegacy ? '验证并进入' : '进入';
      const action = retry ? 'data-retry-login="' + key + '"' : canReenter ? 'data-reenter="' + key + '" title="在新标签进入原区服，登录过期时仍需验证"' :
        current && !resume ? 'disabled' : 'data-open-id="' + key + '" data-open-zone="' + zone + '"';
      const power = zone && window.EasyWeeklyPower.label(a.weeklyPower);
      const status = a.loginNeedsReview ? 'review' : a.deviceRemembered ? 'saved' : a.canVerifyLegacy ? (a.canContinueLocal ? 'local' : 'legacy') : a.originalLoginStored ? 'stored' : 'missing';
      const reason = ['stored','legacy','missing'].includes(status) && a.originalLoginReason;
      const hint = reason ? reason + '。' + labels[status] : labels[status];
      const title = a.zoneName || (a.zoneId ? a.zoneId + '区' : '未绑定区服');
      return '<div class="account-sidebar-item" draggable="true" data-account-id="' + key + '">' +
        '<div class="account-card-heading"><span class="account-sidebar-win-name" title="' + escape(title) + '">' + escape(title) + '</span>' +
        (tab ? '<span class="account-presence">' + (tab._authenticated ? '已登录' : '已打开') + '</span>' : '') +
        (options.selected ? '<input type="checkbox" aria-label="选择角色" data-choose="' + key + '"' + (options.selected.has(a.id) ? ' checked' : '') + '>' :
          '<button class="account-pin" aria-label="组内置顶" aria-pressed="' + !!a.pinned + '" data-pin="' + key + '">' + (a.pinned ? '★' : '☆') + '</button>') +
        '<span class="account-drag-handle" title="拖动卡片排序" aria-label="拖动卡片排序">⠿</span></div>' +
        (a.windowName ? '<div class="account-card-alias" title="' + escape(a.windowName) + '">' + escape(a.windowName) + '</div>' : '') +
        '<div class="account-card-details"><span class="account-sidebar-qq">QQ ' + escape(a.qq) + '</span>' +
        '<span class="credential-status" title="' + escape(hint) + '" tabindex="0" role="note" aria-label="' + escape(statusNames[status] + '。' + hint) + '"><span class="credential-dot ' + escape(status) + '" aria-hidden="true"></span>' + escape(statusNames[status] || statusNames.missing) + '</span></div>' +
        (a.lastLoginAt ? '<div class="account-card-alias">最近登录 ' + escape(new Date(a.lastLoginAt).toLocaleString('zh-CN')) + '</div>' : '') +
        ((status==='legacy'||status==='missing') ? '<div class="account-login-hint">' + labels[status] + '</div>' : '') +
        (reason ? '<div class="account-login-hint">' + escape(reason) + '</div>' : '') +
        (a.loginNeedsReview ? '<div class="account-card-alias">原标签还在时，请先在原页重试。若已关闭，请重新进入并按官方提示登录，无需手动清理。</div>' : '') +
        (power ? '<button class="weekly-power" title="查看或清除战力记录" data-power-id="' + key + '">' +
          escape(power) + '</button>' : '') +
        '<div class="account-sidebar-actions' + (status !== 'missing' ? '' : ' without-credential') + '">' +
        '<button type="button" class="account-sidebar-action-btn open" ' + action + '>' + label + '</button>' +
        (status !== 'missing' ? '<button class="account-sidebar-action-btn" data-clear-cred-id="' + key + '" data-clear-zone="' + zone + '">忘记登录</button>' : '') +
        '<button class="account-sidebar-action-btn edit" data-edit-id="' + key + '">编辑</button>' +
        '<button class="account-sidebar-action-btn delete" data-delete-id="' + key + '">删除</button></div></div>';
    }).join('');
  }
  function groupHtml(groups, accounts, collapseOverrides, options = {}) {
    const query = (options.search || '').trim().normalize('NFKC').toLowerCase();
    const cards = new Map(groups.map(group => [group.id, []]));
    for (const account of accounts) cards.get(account.groupId)?.push(account);
    const result = groups.map((group, index) => {
      const key = escape(group.id);
      const rows = cards.get(group.id).filter(a => !query ||
        [a.qq,a.zoneId,a.zoneId && a.zoneId+'区',a.zoneName,a.windowName,group.name].some(v =>
          v && String(v).normalize('NFKC').toLowerCase().includes(query)));
      if (query && !rows.length) return '';
      rows.sort((a,b) => Number(!!b.pinned)-Number(!!a.pinned));
      const closed = !query && (collapseOverrides.get(group.id) ?? (index !== 0));
      return `<section class="account-group" data-group-id="${key}">
        <div class="account-group-header" draggable="true" data-sort-id="${key}">
          <button type="button" class="account-group-toggle" data-toggle-group="${key}" aria-expanded="${!closed}" aria-controls="account-group-${key}">
            <span class="account-group-arrow" aria-hidden="true"></span><span class="account-group-name" title="${escape(group.name)}">${escape(group.name)}</span>
            ${index === 0 ? '<span class="account-group-default">默认</span>' : ''}<span class="account-group-count">${rows.length}</span>
          </button>
          <button type="button" class="account-sidebar-btn account-group-launch" data-launch-group="${key}"${rows.length && !query && !options.selected ? '' : ' disabled'}>启动分组</button>
          <span class="account-group-grip" title="上下拖动调整分组顺序" aria-hidden="true">⠿</span>
        </div>
        <div class="account-group-cards" id="account-group-${key}"${closed ? ' hidden' : ''}>${rows.length ? html(rows, options) : '<div class="account-sidebar-hint">暂无角色</div>'}</div>
      </section>`;
    }).join('');
    return result || '<div class="account-sidebar-hint">没有匹配的角色</div>';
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
  function renderGroups(element, ...args) {
    const doc = new DOMParser().parseFromString(groupHtml(...args), 'text/html');
    // Keep only the inert controls and attributes used by account cards.
    for (const node of doc.body.querySelectorAll('*')) {
      if (!['SECTION','DIV','BUTTON','SPAN','INPUT','BR'].includes(node.tagName)) {
        node.remove();
        continue;
      }
      const status = node.matches('span.credential-status');
      for (const attr of Array.from(node.attributes)) {
        if (status && ((attr.name === 'tabindex' && attr.value === '0') ||
            (attr.name === 'role' && attr.value === 'note'))) continue;
        if (!/^(?:class|id|title|type|draggable|checked|disabled|hidden|(?:aria|data)-[a-z-]+)$/.test(attr.name))
          node.removeAttribute(attr.name);
      }
    }
    element.replaceChildren(...doc.body.childNodes);
  }
  window.EasyAccountCards = { renderGroups, qq, html, groupHtml, bindDrag, findTab };
})();
