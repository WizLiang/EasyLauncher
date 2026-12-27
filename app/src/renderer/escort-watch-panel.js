'use strict';

window.EasyEscortWatch = (() => {
  let current;
  const messages = {
    closed:'请先在游戏里打开「劫掠任务」。', other:'当前窗口未识别为劫掠任务。',
    offer:'已识别委托页。是否接受委托由你决定。', panel:'已找到劫掠面板，尚未识别出列表。',
    multiple:'有多个游戏弹窗，请只保留劫掠面板。', busy:'当前在战斗、押镖或切换场景，暂不读取。',
    changed:'请先进入角色，保持原标签在前台。', pending:'本次读取还没有结束。',
    unavailable:'Flash 只读组件尚未就绪，请确认游戏已加载。', invalid:'本次读数无效，请等列表稳定后再读。',
    limit:'面板内容过多，已停止读取。', timeout:'读取超时，本次没有结果。',
    uncertain:'列表行数或位置未确认，暂不匹配。', options:'最多填写 30 项，每项不超过 48 个字符。'
  };

  const scrollLabels = { unseen:'未识别', multiple:'有多个', seen:'位置未知', fixed:'无滚动范围', top:'顶部', middle:'中间', bottom:'底部' };
  const refreshLabels = { unseen:'未识别', text:'仅读到文字', control:'已识别控件' };

  const attackLabels = { marker:'有攻击标记', unseen:'未识别', text:'仅读到文字', button:'已找到按钮',
    listener:'有点击监听', disabled:'按钮已停用', multiple:'标记不唯一' };

  function dismiss() {
    if (!current) return false;
    current.close();
    return true;
  }

  function open({ owner, activeGuestId, invoke, restoreFocus, setFocus }) {
    if (current) { current.expand(); return; }
    const id = activeGuestId();
    const host = document.createElement('div');
    host.className = 'daily-overlay escort-watch';
    host.innerHTML = `
      <section class="daily-page" role="dialog" aria-modal="true" aria-labelledby="escortWatchTitle">
        <header class="daily-header">
          <div><h2 id="escortWatchTitle">劫掠识别</h2><span class="ew-badge">只读</span></div>
          <button type="button" class="daily-close" aria-label="关闭并清空名单">×</button>
        </header>
        <div class="ew-body">
          <div class="ew-options">
            <label for="escortWatchList">角色名单 <span>可留空 · 按填写顺序匹配</span></label>
            <textarea id="escortWatchList" maxlength="1024" rows="2" autocomplete="off" spellcheck="false"
              placeholder="角色名或区服-角色名，每行一个，也可用逗号、顿号分隔"></textarea>
            <div class="ew-match" role="radiogroup" aria-label="匹配方式">
              <label><input type="radio" name="ewMatch" class="ew-contains" checked>包含</label>
              <label><input type="radio" name="ewMatch" class="ew-prefix">前缀</label>
              <label><input type="radio" name="ewMatch" class="ew-exact">完整匹配</label>
            </div>
            <label><input type="checkbox" class="ew-coupons">只匹配明确标有点券的行</label>
            <div class="ew-prefix-options" hidden>
              <label><input type="checkbox" class="ew-ignore">忽略前缀装饰符号</label>
              <span>勾选后填「风、火、雷」，也能找到「【风】甲」「☆火☆乙」「雷丙」。</span>
            </div>
          </div>
          <div class="ew-snapshot" role="status" aria-live="polite">
            <div class="ew-title"><strong></strong><span></span></div>
            <div class="ew-rows"></div>
            <p class="ew-detail"></p>
          </div>
          <div class="ew-actions">
            <button type="button" class="ew-fold">收起，手动翻页</button>
            <button type="button" class="ew-read">读取当前屏</button>
          </div>
        </div>
        <footer class="daily-footer">仅读取本屏，未点击任何按钮。押镖与劫掠共用次数。关闭或切换角色时清空名单。</footer>
      </section>
      <div class="ew-mini" hidden>
        <button type="button" class="ew-expand">劫掠 · 重读本屏</button>
        <button type="button" class="daily-close" aria-label="结束识别并清空名单">×</button>
      </div>`;
    const get = selector => host.querySelector(selector);
    const dialog = get('section'), mini = get('.ew-mini'), list = get('textarea');
    const contains = get('.ew-contains'), prefix = get('.ew-prefix'), exact = get('.ew-exact');
    const ignore = get('.ew-ignore'), coupons = get('.ew-coupons'), read = get('.ew-read');
    const title = get('.ew-title strong'), remaining = get('.ew-title span');
    const rows = get('.ew-rows'), detail = get('.ew-detail');
    let revision = 0;
    function close() {
      revision++;
      current = null;
      if (owner) delete owner._closeEscortWatch;
      setFocus(false);
      list.value = '';
      host.remove();
      restoreFocus?.focus();
    }
    function clear(message) {
      rows.textContent = detail.textContent = remaining.textContent = '';
      title.textContent = message;
    }
    function render(result) {
      clear(messages[result.state] || messages.invalid);
      if ('remaining' in result) remaining.textContent = result.remaining === null ? '次数未读到' : '剩余次数 ' + result.remaining + '/3';
      if (result.signals) {
        const s = result.signals;
        const known = (result.rows || []).filter(r => r.reward !== 'unknown').length;
        const reward = known ? '奖励已识别 ' + known + ' 行' : '奖励类型未识别';
        const buttons = (result.rows || []).filter(r => ['button','listener','disabled'].includes(r.attack)).length;
        const action = result.rows?.length ? '传送攻击按钮 ' + buttons + '/' + result.rows.length : '传送攻击标记 ' + s.controls;
        detail.textContent = '路线 ' + s.routes + ' · 名称 ' + s.names + ' · ' + action + ' · ' + reward;
      }
      if (result.paging) {
        const { scroll, refresh, total, first } = result.paging;
        const paging = document.createElement('span');
        const range = first ? '第 ' + first + '–' + (first + result.rows.length - 1) + ' 行，' : '';
        const scope = total ? range + '列表共 ' + total + ' 人' : '仅统计当前屏';
        paging.textContent = scope + ' · 滚动条 ' + scrollLabels[scroll] + ' · 刷新列表 ' + refreshLabels[refresh];
        detail.append(document.createElement('br'), paging);
      }
      if (result.state === 'options' && prefix.checked)
        title.textContent = ignore.checked ? '忽略装饰后每项须含文字或数字。只查符号请取消勾选。最多 30 项，每项 48 字。'
          : '请填写有效的角色名前缀，最多 30 项，每项 48 字。';
      if (result.state !== 'list') return;
      const named = result.rows.filter(row => row.name).length;
      title.textContent = '本屏已读 ' + named + '/' + result.rows.length + ' 行';
      if (list.value.trim()) title.textContent += ' · 命中 ' + result.rows.filter(r => r.match !== null).length + ' 行';
      if (coupons.checked) {
        const unknown = result.rows.filter(r => r.reward === 'unknown').length;
        title.textContent += ' · 点券 ' + result.rows.filter(r => r.reward === 'coupon').length + ' 行';
        if (unknown) title.textContent += '，待确认 ' + unknown + ' 行';
      }
      if (result.signals.names !== named) title.textContent += ' · 部分名称未对应到行';
      result.rows.forEach((row, i) => {
        const line = document.createElement('div');
        line.className = 'ew-row' + (i === result.preferred ? ' ew-first' : '');
        const who = row.zone ? '区服和名称' : row.name ? '仅名称' : '未读到名称';
        const reward = row.reward === 'coupon' ? '点券' : row.reward === 'copper' ? '铜币' : '奖励未知';
        let hit = '未填名单';
        if (row.match !== null) hit = '第 ' + row.match + ' 项' + (row.ambiguous ? ' · 重名' : prefix.checked ? ' · 前缀命中' : row.partial ? ' · 部分相同' : ' · 完整相同');
        else if (!row.name) hit = '无法匹配';
        else if (row.filtered) hit = row.reward === 'unknown' ? '名称命中，奖励待确认' : '名称命中，非点券';
        else if (list.value.trim()) hit = '未匹配';
        const fee = row.cost ? '有消耗' : row.free ? '标注免费' : '消耗未知';
        const control = attackLabels[row.attack] || '未识别';
        for (const text of ['第 ' + (i+1) + ' 行', who, reward + '\n' + fee, control, hit]) {
          const cell = document.createElement('span');
          cell.textContent = text;
          line.appendChild(cell);
        }
        rows.appendChild(line);
      });
    }
    async function refresh() {
      if (!id || id !== activeGuestId()) { clear(messages.changed); return; }
      // Keep the focused button in the tab order until the asynchronous read finishes.
      if (read.hasAttribute('aria-disabled')) return;
      const version = ++revision;
      read.setAttribute('aria-disabled','true');
      get('.ew-fold').disabled = true;
      clear('正在读取本屏…');
      const options = { list:list.value, exact:exact.checked, couponsOnly:coupons.checked,
        prefix:prefix.checked, ignoreDecorations:prefix.checked && ignore.checked };
      let result;
      try { result = await invoke('escort-watch', id, options); }
      catch { result = { state:'unavailable' }; }
      read.removeAttribute('aria-disabled');
      get('.ew-fold').disabled = false;
      if (version !== revision) return;
      if (id !== activeGuestId()) { close(); return; }
      render(result);
    }
    function expand() {
      host.classList.remove('ew-collapsed');
      dialog.hidden = false;
      mini.hidden = true;
      list.focus();
      refresh();
    }
    if (owner) owner._closeEscortWatch = close;
    current = { close, expand };
    host.querySelectorAll('.daily-close').forEach(button => button.addEventListener('click', close));
    get('.ew-fold').addEventListener('click', () => {
      revision++;
      clear('');
      dialog.hidden = true;
      mini.hidden = false;
      host.classList.add('ew-collapsed');
      get('.ew-expand').focus();
    });
    get('.ew-expand').addEventListener('click', expand);
    [list, contains, prefix, exact, ignore, coupons].forEach(field => field.addEventListener('input', () => {
      revision++;
      get('.ew-prefix-options').hidden = !prefix.checked;
      if (!prefix.checked) ignore.checked = false;
      clear('名单或筛选已更改，请重新读取。');
    }));
    read.addEventListener('click', refresh);
    host.addEventListener('focusin', () => setFocus(true));
    host.addEventListener('focusout', event => {
      if (!host.contains(event.relatedTarget)) setFocus(false);
    });
    host.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab' || dialog.hidden) return;
      const first = get('.daily-close'), last = read;
      if (event.shiftKey && event.target === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus(); }
    });
    document.body.appendChild(host);
    expand();
  }
  return { open, dismiss };
})();
