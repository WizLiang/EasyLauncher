'use strict';

window.EasyEscortWatch = (() => {
  let current, sequence = 0;
  const messages = {
    closed:'请先在游戏里打开「劫掠任务」。', other:'当前窗口未识别为劫掠任务。',
    offer:'已识别委托页。是否接受委托由你决定。', panel:'已找到劫掠面板，尚未识别出列表。',
    multiple:'有多个游戏弹窗，请只保留劫掠面板。', busy:'当前在战斗、押镖或切换场景，暂不读取。',
    changed:'请先进入角色，保持原标签在前台。', pending:'本次读取还没有结束。',
    unavailable:'Flash 只读组件尚未就绪，请确认游戏已加载。', invalid:'本次读数无效，请等列表稳定后再读。',
    sceneError:'未能读取游戏场景，请等画面稳定后重读。', panelError:'游戏已连接，未能解析当前面板。请重新打开劫掠任务。',
    bridgeError:'Flash 读取调用失败，请保持原标签并重读。', limit:'面板内容过多，已停止读取。', timeout:'读取超时，本次没有结果。',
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

  function open({ owner, activeGuestId, invoke, restoreFocus, setFocus, notify }) {
    if (current) { current.expand(); return; }
    const id = activeGuestId();
    const host = document.createElement('div');
    host.className = 'daily-overlay escort-watch';
    host.innerHTML = `
      <section class="daily-page" role="dialog" aria-modal="true" aria-labelledby="escortWatchTitle">
        <header class="daily-header">
          <div><h2 id="escortWatchTitle">劫掠查找</h2><span class="ew-badge">默认只提醒</span></div>
          <button type="button" class="daily-close" aria-label="关闭并清空名单">×</button>
        </header>
        <div class="ew-body">
          <div class="ew-options">
            <label for="escortWatchList">角色名单 <span>按填写顺序匹配 · 只读本屏可留空</span></label>
            <textarea id="escortWatchList" maxlength="1024" rows="2" autocomplete="off" spellcheck="false"
              placeholder="角色名或区服-角色名，每行一个，也可用逗号、顿号分隔"></textarea>
            <div class="ew-match" role="radiogroup" aria-label="匹配方式">
              <label><input type="radio" name="ewMatch" class="ew-contains" checked>包含</label>
              <label><input type="radio" name="ewMatch" class="ew-prefix">前缀</label>
              <label><input type="radio" name="ewMatch" class="ew-exact">完整匹配</label>
            </div>
            <label><input type="checkbox" class="ew-coupons">只匹配明确标有点券的行</label>
            <label><input type="checkbox" class="ew-transfer" disabled>仅本次免费传送攻击（需完整匹配，如「12区-木叶」）</label>
            <div class="ew-prefix-options" hidden>
              <label><input type="checkbox" class="ew-ignore">忽略前缀装饰符号</label>
              <span>勾选后填「风、火、雷」，也能找到「【风】甲」「☆火☆乙」「雷丙」。</span>
            </div>
          </div>
          <div class="ew-snapshot">
            <div class="ew-title"><strong></strong><span></span></div>
            <div class="ew-rows"></div>
            <p class="ew-detail"></p>
          </div>
        </div>
        <div class="ew-toolbar">
          <div class="ew-notice ew-progress"></div>
          <div class="ew-notice ew-result" role="status" aria-live="polite" aria-atomic="true"></div>
          <div class="ew-actions">
            <button type="button" class="ew-fold">收起，手动翻页</button>
            <button type="button" class="ew-search" disabled>持续查找</button>
            <button type="button" class="ew-read">读取当前屏</button>
          </div>
        </div>
        <footer class="daily-footer">持续查找会翻页和刷新。免费传送可能开战并消耗押镖共用次数。收费或费用不明时只提醒。</footer>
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
    const search = get('.ew-search'), fold = get('.ew-fold'), notice = get('.ew-result'), activity = get('.ew-progress');
    let running = null;
    const reasons = {
      options:'名单不能为空，请检查匹配方式和字数。', closed:'原列表已关闭或无法读取。',
      changed:'请保持原角色标签在前台，并暂停日常和其他活动。', empty:'今日没有剩余次数。',
      quota:'次数不明或已有变化。', incomplete:'部分角色名还没有对应到行。',
      unavailable:'未收到列表读数，请保持劫掠列表打开后重读。', unconfirmed:'列表或控件已变化，请手动核对。',
      noProgress:'未等到列表就绪，请核对游戏画面。', clock:'等待过久或系统时间有变化。', gap:'翻页后有行未扫到，请手动核对。',
      owner:'只读到本屏，未确认劫掠窗口。', layout:'只读到本屏，未确认列表控件。',
      provider:'本屏未命中，读不到列表总人数，请手动翻页。', entries:'未确认列表条目，请手动翻页。',
      unbound:'未确认本屏和完整列表的对应关系，请手动翻页。', controls:'未确认列表控件，请手动核对。',
      inactive:'列表暂不可操作，请等游戏恢复后重读。',
      scroll:'无法安全翻页，请手动滚动后重读。', refresh:'未找到可用的刷新按钮。',
      ambiguous:'命中信息不完整，或出现重名。请核对区服。', reward:'名字已命中，点券奖励待确认。',
      busy:'另一次查找仍在进行。', pending:'前一次读取尚未结束。', cooldown:'请等待游戏允许刷新。'
    };
    const progress = {covered:'列表暂被遮挡，正在重新核对…', settling:'正在核对名单…', up:'正在返回首屏…', down:'正在翻页…', turning:'正在核对翻页位置…',
      probe:'正在确认列表是否到底…', refresh:'已请求刷新，1 秒后重读…', oldList:'正在等待新列表…', cooldown:'正在等待刷新按钮恢复…'};
    const transfer = get('.ew-transfer');
    const options = () => ({list:list.value, exact:exact.checked, couponsOnly:coupons.checked,
      prefix:prefix.checked, ignoreDecorations:prefix.checked && ignore.checked});
    function updateActions() {
      const reading = read.hasAttribute('aria-disabled');
      const terms = list.value.split(/[\n,，、]/u).map(s => s.trim()).filter(Boolean);
      transfer.disabled = !!running || !exact.checked || !terms.length ||
        !terms.every(term => /^[0-9]{1,6}区-.+$/u.test(term));
      read.disabled = !!running;
      fold.disabled = reading || !!running;
      search.disabled = !running && (reading || !terms.length);
      search.textContent = running ? '停止查找' : '持续查找';
      search.classList.toggle('ew-stop', !!running);
      host.classList.toggle('ew-running', !!running);
    }
    function status(message, found = false, summaryOnly = false) {
      activity.textContent = '';
      notice.classList.toggle('ew-summary', summaryOnly);
      notice.textContent = message;
      notice.classList.toggle('ew-found', found);
    }
    function stop(quiet = false) {
      const job = running;
      if (!job) return;
      running = null;
      clearTimeout(job.timer);
      updateActions();
      if (!quiet) {
        invoke('escort-search', id, {action:'stop', id:job.id}).catch(() => {});
        clear('已停止查找，请重新读取本屏。');
        status(title.textContent, false, true);
      }
    }
    function blur() { stop(); }
    async function poll(job, start = false) {
      if (running !== job) return;
      if (id !== activeGuestId()) { close(); return; }
      const request = {action:start ? 'start' : 'step', id:job.id};
      if (start) {
        request.options = {...options(), transferOnce:job.transferOnce};
      }
      let reply;
      try { reply = await invoke('escort-search', id, request); }
      catch {
        if (running === job) { stop(); status('连接中断，已停止查找。'); }
        return;
      }
      if (running !== job) return;
      if (id !== activeGuestId()) { close(); return; }
      if (reply.result) render(reply.result);
      if (reply.state === 'waiting') {
        if (!reply.result) clear('等待新画面');
        activity.textContent = '第 ' + (reply.round || job.round) + ' 轮 · ' + (progress[reply.reason] || progress.settling);
        job.round = reply.round || job.round;
        job.timer = setTimeout(() => poll(job), Math.max(100, reply.delay));
        return;
      }
      stop(true);
      if (reply.state === 'found') {
        const row = reply.result.rows[reply.row-1];
        const match = row.match;
        const message = {sent:'已发出一次传送攻击，请核对游戏。', uncertain:'未确认传送结果，已停止，请勿重复点击。',
          manual:'未满足免费传送条件，仅提醒。'}[reply.transfer] ||
          (row.cost ? '该行需要消耗，未传送。' : !row.free ? '消耗未知，未传送。' : '已停止，请自行核对。');
        const summary = '劫掠命中名单第 ' + match + ' 项，本屏第 ' + reply.row + ' 行。' + message;
        status(summary, true);
        notify?.(id, summary);
        rows.querySelector('.ew-first')?.scrollIntoView({block:'nearest'});
        fold.focus();
      } else {
        if (!reply.result) clear('已停止查找');
        status('查找停止 · ' + (reasons[reply.reason] || reasons.unavailable));
      }
    }
    search.addEventListener('click', () => {
      if (running) { stop(); return; }
      if (search.disabled || !id || dialog.hidden) return;
      running = {id:++sequence, round:1, transferOnce:!transfer.disabled && transfer.checked};
      transfer.checked = false;
      revision++;
      updateActions();
      clear('正在读取本屏…');
      status('');
      activity.textContent = '正在查找…';
      poll(running, true);
    });
    window.addEventListener('blur', blur);
    function close() {
      stop();
      window.removeEventListener('blur', blur);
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
        const action = !buttons && s.controls ? '传送攻击按钮未核实'
          : result.rows?.length ? '传送攻击按钮 ' + buttons + '/' + result.rows.length : '传送攻击标记 ' + s.controls;
        detail.textContent = '路线 ' + s.routes + ' · 名称 ' + s.names + ' · ' + action + ' · ' + reward;
      }
      if (result.paging) {
        const { scroll, refresh, total, first } = result.paging;
        const paging = document.createElement('span');
        const range = first ? '第 ' + first + '–' + (first + result.rows.length - 1) + ' 行，' : '';
        const scope = total !== undefined ? range + '列表共 ' + total + ' 人' : '仅统计当前屏';
        paging.textContent = result.evidence?.layout === 'fallback' ? '已保留本屏文字，列表控件读取异常，请手动翻页。'
          : scope + ' · 滚动条 ' + scrollLabels[scroll] + ' · 刷新列表 ' + refreshLabels[refresh];
        detail.append(document.createElement('br'), paging);
      }
      if (result.state === 'options' && prefix.checked)
        title.textContent = ignore.checked ? '忽略装饰后每项须含文字或数字。只查符号请取消勾选。最多 30 项，每项 48 字。'
          : '请填写有效的角色名前缀，最多 30 项，每项 48 字。';
      if (result.state !== 'list') return;
      const named = result.rows.filter(row => row.name).length;
      if (!result.rows.length) { title.textContent = '当前列表暂无镖车'; return; }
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
      if (running || read.hasAttribute('aria-disabled')) return;
      status('');
      const version = ++revision;
      read.setAttribute('aria-disabled','true');
      updateActions();
      clear('正在读取本屏…');
      let result;
      try { result = await invoke('escort-watch', id, options()); }
      catch { result = { state:'unavailable' }; }
      read.removeAttribute('aria-disabled');
      updateActions();
      if (version !== revision) return;
      if (id !== activeGuestId()) { close(); return; }
      render(result);
      status(title.textContent, false, true);
    }
    function expand() {
      if (running) { search.focus(); return; }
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
      status('');
      clear('');
      dialog.hidden = true;
      mini.hidden = false;
      transfer.checked = false;
      host.classList.add('ew-collapsed');
      get('.ew-expand').focus();
    });
    get('.ew-expand').addEventListener('click', expand);
    [list, contains, prefix, exact, ignore, coupons].forEach(field => field.addEventListener('input', () => {
      stop();
      status('');
      updateActions();
      revision++;
      transfer.checked = false;
      get('.ew-prefix-options').hidden = !prefix.checked;
      if (!prefix.checked) ignore.checked = false;
      clear('名单或筛选已更改，请重新读取。');
    }));
    read.addEventListener('click', refresh);
    host.addEventListener('focusin', () => setFocus(true));
    host.addEventListener('focusout', event => {
      if (!host.contains(event.relatedTarget)) {
        stop();
        setFocus(false);
      }
    });
    host.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab' || dialog.hidden) return;
      const first = get('.daily-close'), last = running ? search : read;
      if (event.shiftKey && event.target === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus(); }
    });
    document.body.appendChild(host);
    expand();
  }
  return { open, dismiss };
})();
