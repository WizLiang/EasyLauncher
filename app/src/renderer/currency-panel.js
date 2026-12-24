'use strict';
window.EasyCurrencyPanel = (() => {
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const numberFormat = new Intl.NumberFormat('zh-CN');
  const timeFormat = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });

  let closeCurrent = null;

  function dayKey(date) {
    const d = date instanceof Date ? date : new Date(date + 'T12:00:00+08:00');
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(d);
    const get = type => parts.find(item => item.type === type)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  }

  function shiftDate(date, delta) {
    const d = new Date(date + 'T12:00:00+08:00');
    d.setDate(d.getDate() + delta);
    return dayKey(d);
  }

  function formatNumber(value) {
    return Number.isFinite(Number(value)) ? numberFormat.format(Math.round(Number(value))) : '—';
  }

  function formatDelta(value) {
    if (!Number.isFinite(Number(value)) || value === 0) return '0';
    return (value > 0 ? '+' : '-') + formatNumber(Math.abs(value));
  }

  function injectStyle() {
    if (document.getElementById('easy-currency-panel-style')) return;
    const style = document.createElement('style');
    style.id = 'easy-currency-panel-style';
    style.textContent = `
.currency-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(8,15,28,.42);padding:24px;font:13px/1.5 "Microsoft YaHei",sans-serif}
.currency-dialog{width:min(880px,94vw);max-height:86vh;display:flex;flex-direction:column;overflow:hidden;border:1px solid rgba(255,255,255,.18);border-radius:18px;background:var(--panel-bg,rgba(248,250,253,.98));color:var(--text,#172033);box-shadow:0 24px 80px rgba(0,0,0,.32)}
.currency-header{display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid var(--line,rgba(20,40,80,.1))}
.currency-header h2{margin:0;font-size:18px}.currency-header small{display:block;margin-top:3px;color:var(--sub,#6b778c);font-weight:400}
.currency-close{border:0;background:transparent;font-size:24px;line-height:1;color:inherit;cursor:pointer;padding:4px 10px;border-radius:10px}
.currency-body{padding:18px 22px;overflow:auto}.currency-toolbar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:16px}
.currency-toolbar button,.currency-toolbar input,.currency-toolbar select{height:34px;border:1px solid var(--line,rgba(20,40,80,.14));border-radius:9px;background:var(--input-bg,#fff);color:inherit;padding:0 11px;font:inherit}.currency-toolbar select{min-width:150px;max-width:220px}.currency-identities{display:flex;gap:6px;flex-wrap:wrap;max-width:300px}.currency-identity{height:34px;border:1px solid var(--line,rgba(20,40,80,.14));border-radius:9px;background:var(--input-bg,#fff);color:var(--sub,#667085);padding:0 11px;font:inherit;cursor:pointer;white-space:nowrap}.currency-identity.active{background:#2563eb;border-color:#2563eb;color:#fff;font-weight:700}
.currency-toolbar button{cursor:pointer}.currency-toolbar .spacer{flex:1}
.currency-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:14px;margin-bottom:18px}
.currency-card{border:1px solid var(--line,rgba(20,40,80,.1));border-radius:14px;padding:15px 16px;background:linear-gradient(180deg,rgba(255,255,255,.72),rgba(244,247,251,.72))}
.currency-card h3{margin:0 0 12px;font-size:15px;display:flex;align-items:center;gap:8px}.currency-dot{width:9px;height:9px;border-radius:50%;background:#c8862b}.currency-dot.coupon{background:#7a5af8}
.currency-net{font-size:26px;font-weight:800;letter-spacing:.2px;margin-bottom:10px}.currency-net.positive{color:#16844a}.currency-net.negative{color:#d14343}.currency-net.zero{color:var(--sub,#6b778c)}
.currency-metrics{display:grid;grid-template-columns:repeat(2,1fr);gap:7px 14px;color:var(--sub,#667085)}.currency-metrics b{float:right;color:var(--text,#172033);font-weight:700}
.currency-list{border:1px solid var(--line,rgba(20,40,80,.1));border-radius:14px;overflow:hidden}.currency-row{display:grid;grid-template-columns:86px 1fr auto;gap:12px;padding:10px 14px;border-top:1px solid var(--line,rgba(20,40,80,.08));align-items:center}.currency-row:first-child{border-top:0}
.currency-row time{color:var(--sub,#667085);font-variant-numeric:tabular-nums}.currency-change{font-weight:800;text-align:right}.currency-change.positive{color:#16844a}.currency-change.negative{color:#d14343}
.currency-balance{grid-column:2/4;color:var(--sub,#7a8497);font-size:12px}.currency-empty{padding:42px 20px;text-align:center;color:var(--sub,#667085)}.currency-status{margin:0 0 12px;padding:9px 12px;border-radius:10px;background:rgba(209,67,67,.1);color:#b42318;display:none}.currency-status.show{display:block}
@media(max-width:640px){.currency-row{grid-template-columns:70px 1fr}.currency-balance{grid-column:2}.currency-change{grid-column:2;text-align:left}}
`;
    document.head.append(style);
  }

  function open({ guestId, invoke, restoreFocus }) {
    if (closeCurrent) closeCurrent();
    injectStyle();
    const overlay = document.createElement('div');
    overlay.className = 'currency-overlay';
    overlay.innerHTML = `
      <section class="currency-dialog" role="dialog" aria-modal="true" aria-labelledby="currencyTitle">
        <header class="currency-header">
          <div><h2 id="currencyTitle">货币日报</h2><small data-role="identity">正在读取当前角色…</small></div>
          <button class="currency-close" type="button" aria-label="关闭货币日报">×</button>
        </header>
        <div class="currency-body">
          <p class="currency-status" data-role="error"></p>
          <div class="currency-toolbar">
            <div class="currency-identities" data-role="identities" aria-label="账号角色"></div>
            <button type="button" data-action="prev" aria-label="前一天">‹</button>
            <input type="date" data-role="date" aria-label="日期">
            <button type="button" data-action="next" aria-label="后一天">›</button>
            <button type="button" data-action="today">今天</button>
            <select data-role="dates" aria-label="有记录的日期"><option value="">历史日期</option></select>
            <span class="spacer"></span>
            <button type="button" data-action="folder">打开文件夹</button>
            <button type="button" data-action="refresh">刷新</button>
          </div>
          <div class="currency-cards" data-role="cards"></div>
          <div class="currency-list" data-role="list"></div>
        </div>
      </section>`;
    document.body.append(overlay);

    const $ = selector => overlay.querySelector(selector);
    const dateInput = $('[data-role="date"]');
    const identityTabs = $('[data-role="identities"]');
    const datesSelect = $('[data-role="dates"]');
    const identityEl = $('[data-role="identity"]');
    const errorEl = $('[data-role="error"]');
    const cardsEl = $('[data-role="cards"]');
    const listEl = $('[data-role="list"]');
    let closed = false;
    let timer = null;
    let requestVersion = 0;
    let currentDate = dayKey(new Date());
    let selectedIdentity = '';
    dateInput.value = currentDate;
    dateInput.max = currentDate;

    function setError(message) {
      errorEl.textContent = message || '';
      errorEl.classList.toggle('show', !!message);
    }

    function card(key, summary) {
      const s = summary || { label: key === 'money' ? '铜币' : '点券', count: 0, gains: 0, spent: 0, net: 0, opening: null, closing: null };
      const netClass = s.net > 0 ? 'positive' : s.net < 0 ? 'negative' : 'zero';
      const dotClass = key === 'dianquan' ? 'currency-dot coupon' : 'currency-dot';
      return `<article class="currency-card">
        <h3><span class="${dotClass}"></span>${escape(s.label)}</h3>
        <div class="currency-net ${netClass}">${formatDelta(s.net)}</div>
        <div class="currency-metrics">
          <span>获得<b>${formatNumber(s.gains)}</b></span>
          <span>消耗<b>${formatNumber(s.spent)}</b></span>
          <span>变动<b>${formatNumber(s.count)} 笔</b></span>
          <span>期末<b>${formatNumber(s.closing)}</b></span>
          <span>期初<b>${formatNumber(s.opening)}</b></span>
        </div>
      </article>`;
    }

    function render(data) {
      const summary = data.summary || {};
      cardsEl.innerHTML = card('money', summary.money) + card('dianquan', summary.dianquan);
      const records = (data.records || []).slice().reverse();
      if (!records.length) {
        listEl.innerHTML = '<div class="currency-empty">这一天还没有铜币/点券变化记录。<br>保持“记录铜币/点券变化”开启，刷新游戏后产生一次消费或收益即可自动记录。</div>';
      } else {
        listEl.innerHTML = records.map(item => {
          const positive = item.delta >= 0;
          const time = item.timestamp ? timeFormat.format(new Date(item.timestamp)) : escape(String(item.time || '').slice(11));
          return `<div class="currency-row">
            <time>${time}</time>
            <div>${escape(item.label)}${positive ? '增加' : '减少'} <strong>${formatNumber(Math.abs(item.delta))}</strong></div>
            <div class="currency-change ${positive ? 'positive' : 'negative'}">${formatDelta(item.delta)}</div>
            <div class="currency-balance">余额 ${formatNumber(item.newValue)}</div>
          </div>`;
        }).join('');
      }
      const dates = data.dates || [];
      const dateSignature = dates.join('|');
      if (datesSelect.dataset.signature !== dateSignature) {
        datesSelect.dataset.signature = dateSignature;
        datesSelect.innerHTML = '<option value="">历史日期</option>' + dates.map(date => `<option value="${escape(date)}">${escape(date)}</option>`).join('');
      }
      const dateSelectValue = dates.includes(currentDate) ? currentDate : '';
      if (datesSelect.value !== dateSelectValue) datesSelect.value = dateSelectValue;
      if (document.activeElement !== dateInput && dateInput.value !== currentDate) {
        dateInput.value = currentDate;
      }
      const identities = Array.isArray(data.identities) && data.identities.length
        ? data.identities
        : [{ qq: data.qq || '未知', zone: data.zone || '未知' }];
      const encodeIdentity = item => encodeURIComponent(`${item.qq}|${item.zone}`);
      if (!selectedIdentity || !identities.some(item => encodeIdentity(item) === selectedIdentity)) {
        selectedIdentity = encodeIdentity({ qq: data.qq, zone: data.zone });
      }
      const identitySignature = identities.map(encodeIdentity).join(',');
      if (identityTabs.dataset.signature !== identitySignature) {
        identityTabs.dataset.signature = identitySignature;
        identityTabs.innerHTML = identities.map(item => {
          const value = encodeIdentity(item);
          const active = value === selectedIdentity ? ' active' : '';
          return `<button type="button" class="currency-identity${active}" data-identity="${value}">${escape(item.zone)}区 · ${escape(item.qq)}</button>`;
        }).join('');
      }
      identityTabs.querySelectorAll('.currency-identity').forEach(button => {
        button.classList.toggle('active', button.dataset.identity === selectedIdentity);
      });
      identityEl.textContent = `QQ ${data.qq || '未知'} · ${data.zone || '未知'} 区 · ${data.date || currentDate}` + (data.enabled === false ? ' · 记录开关未开启' : '');
    }

    async function load() {
      if (closed || !guestId) {
        setError('请先选择游戏标签页。');
        return;
      }
      const version = ++requestVersion;
      try {
        const payload = { date: currentDate };
        if (selectedIdentity) {
          try {
            const [qq, zone] = decodeURIComponent(selectedIdentity).split('|');
            payload.qq = qq; payload.zone = zone;
          } catch (_) {}
        }
        const data = await invoke('currency-log', 'read', guestId, payload);
        if (closed || version !== requestVersion) return;
        currentDate = data.date || currentDate;
        dateInput.value = currentDate;
        setError('');
        render(data);
      } catch (error) {
        if (!closed && version === requestVersion) setError(error.message || '读取货币日志失败');
      }
    }

    function schedule() {
      clearInterval(timer);
      timer = setInterval(() => {
        const active = document.activeElement;
        if (active && overlay.contains(active) && (active.tagName === 'SELECT' || active.tagName === 'INPUT')) return;
        load();
      }, 5000);
    }

    function close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      popEscape?.();
      overlay.remove();
      closeCurrent = null;
      restoreFocus?.focus?.();
    }

    const popEscape = window.EasyPanelStack?.push(close);

    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    overlay.querySelector('.currency-close').addEventListener('click', close);
    $('[data-action="prev"]').addEventListener('click', () => { currentDate = shiftDate(currentDate, -1); dateInput.value = currentDate; load(); });
    $('[data-action="next"]').addEventListener('click', () => { currentDate = shiftDate(currentDate, 1); dateInput.value = currentDate; load(); });
    $('[data-action="today"]').addEventListener('click', () => { currentDate = dayKey(new Date()); dateInput.value = currentDate; load(); });
    dateInput.addEventListener('change', () => { if (dateInput.value) { currentDate = dateInput.value; load(); } });
    datesSelect.addEventListener('change', () => { if (datesSelect.value) { currentDate = datesSelect.value; dateInput.value = currentDate; load(); } });
    identityTabs.addEventListener('click', event => {
      const button = event.target.closest('[data-identity]');
      if (!button || button.dataset.identity === selectedIdentity) return;
      selectedIdentity = button.dataset.identity;
      load();
    });
    $('[data-action="refresh"]').addEventListener('click', load);
    $('[data-action="folder"]').addEventListener('click', async () => {
      try { await invoke('currency-log', 'openFolder'); } catch (error) { setError(error.message || '无法打开日志文件夹'); }
    });
    closeCurrent = close;
    overlay.tabIndex = -1;
    document.activeElement?.blur?.();
    overlay.querySelector('.currency-close').focus({ preventScroll: true });
    load();
    schedule();
    return { close, reload: load };
  }

  return { open, close: () => closeCurrent?.(), dismiss: () => { if (!closeCurrent) return false; closeCurrent(); return true; } };
})();
