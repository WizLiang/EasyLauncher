'use strict';

(function () {
  const api = window.easyIPC;
  const pillAhead = document.getElementById('pillAhead');
  const pillLive = document.getElementById('pillLive');
  const metaUpload = document.getElementById('metaUpload');
  const metaChecked = document.getElementById('metaChecked');
  const chkEnabled = document.getElementById('chkEnabled');
  const btnCheck = document.getElementById('btnCheck');
  const btnCloseTop = document.getElementById('btnCloseTop');
  const btnCloseFoot = document.getElementById('btnCloseFoot');
  const tabBar = document.getElementById('tabBar');
  const mainBody = document.getElementById('mainBody');
  const lightbox = document.getElementById('lightbox');
  const lightboxClose = document.getElementById('lightboxClose');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxCap = document.getElementById('lightboxCap');

  const SAFE_IMAGE_RE = /^https:\/\/res\.huoying\.qq\.com\/NarutoBeta\d+\.\d+Build\d+\/assets\/[A-Za-z0-9_./-]+\.(?:jpg|jpeg|png)$/i;

  let currentSnap = null;
  let activeTab = '';
  let savingEnabled = false;
  let lastFocusBeforeLightbox = null;

  function isSafeCdnImage(url) {
    return typeof url === 'string' && !url.includes('..') && SAFE_IMAGE_RE.test(url);
  }

  function applyTheme(t) {
    if (!t || typeof t !== 'object') return;
    const vars = {
      accent: t.accent,
      'accent-hover': t.accentHover,
      selection: t.selection,
      'selection-hover': t.selectionHover,
      online: t.online,
      'switch-off': t.switchOff,
      text: t.text,
      sub: t.sub,
      panel: t.panel,
      surface: t.surface,
      line: t.border,
      'on-accent': t.onAccent
    };
    for (const [k, v] of Object.entries(vars)) {
      if (v !== undefined) document.documentElement.style.setProperty('--' + k, v);
    }
    document.documentElement.dataset.theme = t.mode || 'light';
    document.documentElement.style.colorScheme = t.scheme || t.mode || 'light';
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function openLightbox(url, caption) {
    if (!isSafeCdnImage(url)) return;
    lastFocusBeforeLightbox = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lightboxImg.src = url;
    lightboxImg.alt = caption || '原图预览';
    lightboxCap.textContent = caption || '点击任意空白处或按 Esc 关闭';
    lightbox.hidden = false;
    if (lightboxClose) lightboxClose.focus();
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lightboxImg.removeAttribute('src');
    lightboxImg.alt = '';
    if (lastFocusBeforeLightbox && document.contains(lastFocusBeforeLightbox)) {
      lastFocusBeforeLightbox.focus();
    }
    lastFocusBeforeLightbox = null;
  }

  lightbox.addEventListener('click', ev => {
    if (ev.target === lightbox || ev.target === lightboxClose) closeLightbox();
  });
  if (lightboxClose) lightboxClose.addEventListener('click', closeLightbox);
  document.addEventListener('focusin', ev => {
    if (!lightbox.hidden && !lightbox.contains(ev.target) && lightboxClose) {
      lightboxClose.focus();
    }
  });

  function shortVer(ver) {
    return String(ver || '').replace(/^NarutoBeta/, '');
  }

  function skillTagClass(typeLabel) {
    if (typeLabel === '奥义') return 'tag tag-amber';
    if (typeLabel === '追打') return 'tag tag-blue';
    if (typeLabel === '被动') return 'tag tag-purple';
    return 'tag tag-gray';
  }

  function getTabDefs(report) {
    const acts = Array.isArray(report?.activities) ? report.activities : [];
    const posters = Array.isArray(report?.media?.posters) ? report.media.posters : [];
    const loadings = Array.isArray(report?.media?.loadingImages) ? report.media.loadingImages : [];
    const ninjas = Array.isArray(report?.newNinjas) ? report.newNinjas : [];
    const modSkills = Array.isArray(report?.skillChanges?.modifiedSkills) ? report.skillChanges.modifiedSkills : [];
    const kwChanges = Array.isArray(report?.skillChanges?.keywordChanges) ? report.skillChanges.keywordChanges : [];
    const items = Array.isArray(report?.items) ? report.items : [];
    return [
      { id: 'activities', label: '活动档期', count: acts.length },
      { id: 'media', label: '海报与新图', count: posters.length + loadings.length },
      { id: 'ninjas', label: '新忍者', count: ninjas.length },
      { id: 'skills', label: '技能与词条', count: modSkills.length + kwChanges.length },
      { id: 'items', label: '道具变动', count: items.length }
    ];
  }

  function renderTabs(report, focusActiveTab) {
    tabBar.textContent = '';
    const defs = getTabDefs(report);
    if (!activeTab) {
      const firstNonEmpty = defs.find(d => d.count > 0);
      activeTab = firstNonEmpty ? firstNonEmpty.id : 'activities';
    }
    let activeBtn = null;
    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
      const isSelected = activeTab === def.id;
      const btn = el('button', 'tab-btn' + (isSelected ? ' active' : ''));
      btn.type = 'button';
      btn.id = 'tab-' + def.id;
      btn.tabIndex = isSelected ? 0 : -1;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.append(el('span', '', def.label), el('span', 'tab-count', String(def.count)));
      btn.addEventListener('click', () => {
        activeTab = def.id;
        render(true);
      });
      btn.addEventListener('keydown', ev => {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft' || ev.key === 'Home' || ev.key === 'End') {
          ev.preventDefault();
          const nextIdx = ev.key === 'Home'
            ? 0
            : ev.key === 'End'
              ? defs.length - 1
              : (i + (ev.key === 'ArrowRight' ? 1 : -1) + defs.length) % defs.length;
          activeTab = defs[nextIdx].id;
          render(true);
        }
      });
      if (isSelected) activeBtn = btn;
      tabBar.appendChild(btn);
    }
    mainBody.setAttribute('aria-labelledby', 'tab-' + activeTab);
    if (focusActiveTab && activeBtn) activeBtn.focus();
  }

  function renderEmpty(title, desc) {
    const box = el('div', 'empty-state');
    box.append(el('div', 'empty-title', title), el('div', 'empty-desc', desc));
    mainBody.appendChild(box);
  }

  function renderActivities(report) {
    const list = Array.isArray(report?.activities) ? report.activities : [];
    if (!list.length) {
      renderEmpty('本期未检测到活动档期变动', '当前解包版本中 ActivityTimeCFG.xml 无新增或改期活动。');
      return;
    }
    const grid = el('div', 'act-grid');
    for (const a of list) {
      const card = el('div', 'act-card');
      const top = el('div', 'act-top');
      top.appendChild(el('div', 'act-name', a.name || ('活动 #' + a.id)));
      const badges = el('div', 'act-badges');
      if (a.isNew) badges.appendChild(el('span', 'tag tag-green', '新增'));
      if (a.durationDays > 0) badges.appendChild(el('span', 'tag tag-amber', a.durationDays + '天'));
      top.appendChild(badges);
      card.appendChild(top);

      const timeStr = (a.beginText ? a.beginText.slice(0, 16) : a.beginShort) + '  →  ' + (a.endText ? a.endText.slice(0, 16) : a.endShort);
      card.appendChild(el('div', 'act-time', timeStr));

      const sub = el('div', 'act-sub');
      sub.appendChild(el('span', '', 'ID #' + a.id));
      if (a.prevBeginText && a.prevEndText) {
        sub.appendChild(el('span', '', '上期 ' + a.prevBeginText.slice(0, 5) + ' ~ ' + a.prevEndText.slice(0, 5)));
      }
      card.appendChild(sub);
      grid.appendChild(card);
    }
    mainBody.appendChild(grid);
  }

  function renderMedia(report) {
    const posters = Array.isArray(report?.media?.posters) ? report.media.posters : [];
    const loadings = Array.isArray(report?.media?.loadingImages) ? report.media.loadingImages : [];
    if (!posters.length && !loadings.length) {
      renderEmpty('本期未检测到新海报或加载图', '本周资源清单中暂无新增的活动宣传海报或登录加载图。');
      return;
    }
    if (posters.length) {
      mainBody.appendChild(el('div', 'section-title', '新活动宣传海报（点击查看大图）'));
      const pGrid = el('div', 'media-grid');
      for (const p of posters) {
        const card = el('button', 'media-card');
        card.type = 'button';
        const thumb = el('div', 'media-thumb');
        if (isSafeCdnImage(p.imageUrl)) {
          const img = document.createElement('img');
          img.src = p.imageUrl;
          img.alt = p.title || '活动海报';
          thumb.appendChild(img);
        }
        const cap = el('div', 'media-cap');
        cap.appendChild(el('span', '', p.title || ('海报 #' + p.activityId)));
        if (p.ctaLabel) cap.appendChild(el('span', 'tag tag-amber', p.ctaLabel));
        card.append(thumb, cap);
        card.addEventListener('click', () => openLightbox(p.imageUrl, (p.title || '活动海报') + (p.ctaLabel ? (' · ' + p.ctaLabel) : '')));
        pGrid.appendChild(card);
      }
      mainBody.appendChild(pGrid);
    }
    if (loadings.length) {
      mainBody.appendChild(el('div', 'section-title', '新增游戏加载界面图（点击查看大图）'));
      const lGrid = el('div', 'media-grid');
      for (const l of loadings) {
        const card = el('button', 'media-card');
        card.type = 'button';
        const thumb = el('div', 'media-thumb');
        if (isSafeCdnImage(l.imageUrl)) {
          const img = document.createElement('img');
          img.src = l.imageUrl;
          img.alt = l.name || '加载图';
          thumb.appendChild(img);
        }
        const cap = el('div', 'media-cap');
        cap.append(el('span', '', '加载界面 · ' + l.name), el('span', 'tag tag-blue', '新图'));
        card.append(thumb, cap);
        card.addEventListener('click', () => openLightbox(l.imageUrl, '新增游戏加载图 · ' + l.name));
        lGrid.appendChild(card);
      }
      mainBody.appendChild(lGrid);
    }
  }

  function renderNinjas(report) {
    const list = Array.isArray(report?.newNinjas) ? report.newNinjas : [];
    if (!list.length) {
      renderEmpty('本期未检测到新忍者', '当前解包版本中暂无新增可收集忍者档案。');
      return;
    }
    for (const n of list) {
      const card = el('div', 'ninja-card');
      const hero = el('div', 'ninja-hero');
      const portraitUrl = n.bigImgUrl || n.previewImgUrl || n.headImgUrl || '';
      if (isSafeCdnImage(portraitUrl)) {
        const box = el('button', 'ninja-portrait');
        box.type = 'button';
        box.title = '点击查看原图';
        const img = document.createElement('img');
        img.src = portraitUrl;
        img.alt = n.name;
        box.appendChild(img);
        box.addEventListener('click', () => openLightbox(portraitUrl, n.name + ' · 立绘原图'));
        hero.appendChild(box);
      }

      const info = el('div', 'ninja-info');
      const nameRow = el('div', 'ninja-name-row');
      nameRow.appendChild(el('div', 'ninja-name', n.name + (n.title ? (' [' + n.title + ']') : '')));
      if (n.starLevel > 0) nameRow.appendChild(el('span', 'tag tag-amber', n.starLevel + '星'));
      if (n.element) nameRow.appendChild(el('span', 'tag tag-blue', n.element + '属性'));
      if (n.fragNum > 0) nameRow.appendChild(el('span', 'tag tag-green', n.fragNum + '碎片招募'));
      nameRow.appendChild(el('span', 'tag tag-gray', 'ID ' + n.id));
      info.appendChild(nameRow);
      if (n.introDesc) info.appendChild(el('div', 'ninja-tip', '官方搭配提示：' + n.introDesc));
      if (n.words) info.appendChild(el('div', 'ninja-quote', '“' + n.words + '”'));
      hero.appendChild(info);
      card.appendChild(hero);

      const skills = Array.isArray(n.skills) ? n.skills : [];
      if (skills.length) {
        const sList = el('div', 'skill-list');
        for (const sk of skills) {
          const row = el('div', 'skill-row');
          const iconBox = el('div', 'skill-icon');
          if (isSafeCdnImage(sk.iconUrl)) {
            const sImg = document.createElement('img');
            sImg.src = sk.iconUrl;
            sImg.alt = sk.name;
            iconBox.appendChild(sImg);
          } else {
            iconBox.textContent = sk.typeLabel;
          }
          const sBody = el('div', 'skill-body');
          const sHead = el('div', 'skill-head');
          sHead.append(el('span', skillTagClass(sk.typeLabel), sk.typeLabel), el('span', 'skill-name', sk.name));
          if (sk.isImmediately) sHead.appendChild(el('span', 'tag tag-red', '瞬发'));
          if (sk.mp > 0) sHead.appendChild(el('span', 'tag tag-blue', sk.mp + '查克拉'));
          if (sk.typeLabel === '奥义' || sk.cd > 0 || sk.enterCd > 0) {
            sHead.appendChild(el('span', 'tag tag-gray', '进场' + sk.enterCd + ' / 冷却' + sk.cd));
          }
          sBody.append(sHead, el('div', 'skill-desc', sk.desc));
          row.append(iconBox, sBody);
          sList.appendChild(row);
        }
        card.appendChild(sList);
      }
      mainBody.appendChild(card);
    }
  }

  function renderSkills(report) {
    const modSkills = Array.isArray(report?.skillChanges?.modifiedSkills) ? report.skillChanges.modifiedSkills : [];
    const kwChanges = Array.isArray(report?.skillChanges?.keywordChanges) ? report.skillChanges.keywordChanges : [];
    if (!modSkills.length && !kwChanges.length) {
      renderEmpty('本期未检测到老忍者技能或词条调整', '已自动过滤纯内部展示编号变动，仅展示描述、冷却、查克拉与词条的实质调整。');
      return;
    }
    if (modSkills.length) {
      mainBody.appendChild(el('div', 'section-title', '老忍者技能调整（' + modSkills.length + '）'));
      for (const s of modSkills) {
        const card = el('div', 'diff-card');
        const head = el('div', 'diff-head');
        head.append(el('span', skillTagClass(s.typeLabel), s.typeLabel), el('span', 'skill-name', s.name), el('span', 'tag tag-gray', '#' + s.id));
        card.appendChild(head);
        for (const ch of s.changes) {
          const oldBox = el('div', 'diff-box diff-old');
          oldBox.append(el('span', 'diff-label', '旧 · ' + ch.label), document.createTextNode(ch.before || '（无）'));
          const newBox = el('div', 'diff-box diff-new');
          newBox.append(el('span', 'diff-label', '新 · ' + ch.label), document.createTextNode(ch.after || '（无）'));
          card.append(oldBox, newBox);
        }
        mainBody.appendChild(card);
      }
    }
    if (kwChanges.length) {
      mainBody.appendChild(el('div', 'section-title', '技能关键词 / 机制词条变动（' + kwChanges.length + '）'));
      for (const kw of kwChanges) {
        const kCard = el('div', 'diff-card');
        const kHead = el('div', 'diff-head');
        kHead.append(el('span', kw.isNew ? 'tag tag-green' : 'tag tag-amber', kw.isNew ? '新增词条' : '词条调整'), el('span', 'skill-name', kw.key));
        kCard.appendChild(kHead);
        if (!kw.isNew && kw.before) {
          const kOld = el('div', 'diff-box diff-old');
          kOld.append(el('span', 'diff-label', '旧'), document.createTextNode(kw.before));
          kCard.appendChild(kOld);
        }
        const kNew = el('div', 'diff-box diff-new');
        kNew.append(el('span', 'diff-label', kw.isNew ? '说明' : '新'), document.createTextNode(kw.after));
        kCard.appendChild(kNew);
        mainBody.appendChild(kCard);
      }
    }
  }

  function renderItems(report) {
    const list = Array.isArray(report?.items) ? report.items : [];
    if (!list.length) {
      renderEmpty('本期未检测到新道具或限时道具变动', 'CommonItemCFG.xml 与 CardItemCFG.xml 暂无变动。');
      return;
    }
    const wrap = el('div', 'item-list');
    for (const it of list) {
      const card = el('div', 'item-card');
      const iconBox = el('div', 'item-icon');
      if (isSafeCdnImage(it.iconUrl)) {
        const img = document.createElement('img');
        img.src = it.iconUrl;
        img.alt = it.name;
        iconBox.appendChild(img);
      } else {
        iconBox.textContent = it.kind === 'card' ? '碎片' : '道具';
      }
      const body = el('div', 'item-body');
      const head = el('div', 'item-head');
      head.append(
        el('span', 'item-name', it.name),
        el('span', it.isNew ? 'tag tag-green' : 'tag tag-amber', it.isNew ? '新增' : '限时更新'),
        el('span', 'tag tag-gray', '#' + it.id)
      );
      body.appendChild(head);
      if (it.desc) body.appendChild(el('div', 'item-desc', it.desc));
      if (it.expireText) {
        body.appendChild(el('div', 'item-expire', '有效期更新至：' + it.expireText + (it.prevExpireText ? ('（原：' + it.prevExpireText.slice(0, 10) + '）') : '')));
      }
      card.append(iconBox, body);
      wrap.appendChild(card);
    }
    mainBody.appendChild(wrap);
  }

  function render(focusActiveTab = false) {
    const snap = currentSnap;
    if (!snap) return;
    const rep = snap.report || null;

    if (!savingEnabled) chkEnabled.checked = snap.enabled !== false;
    btnCheck.disabled = !!snap.checking;
    btnCheck.textContent = snap.checking ? '检测中…' : '立即检测';

    if (rep && rep.aheadVersion) {
      pillAhead.hidden = false;
      pillAhead.textContent = shortVer(rep.aheadVersion) + (snap.hasAhead ? '' : '（已上线）');
    } else {
      pillAhead.hidden = true;
    }

    if (snap.liveVersion) {
      pillLive.hidden = false;
      pillLive.textContent = '当前正式服 ' + shortVer(snap.liveVersion);
    } else {
      pillLive.hidden = true;
    }

    if (rep && rep.uploadedAtText) {
      metaUpload.textContent = '官方上传时间：' + rep.uploadedAtText;
    } else if (snap.checking) {
      metaUpload.textContent = '正在探测腾讯公开静态 CDN…';
    } else {
      metaUpload.textContent = '每周三 08:30–22:30 自动探测，周四至周二静默不发请求';
    }
    metaChecked.textContent = snap.checkedAtText ? ('最近检测：' + snap.checkedAtText.slice(5, 16)) : '';

    renderTabs(rep, focusActiveTab);
    mainBody.textContent = '';

    if (snap.lastError) {
      mainBody.appendChild(el('div', 'error-banner', '检测失败：' + snap.lastError));
    }

    if (!rep) {
      if (snap.checking) {
        renderEmpty('正在对比腾讯公开 CDN 资源清单…', '首次解析约需 3–5 秒，请稍候。');
      } else {
        renderEmpty(
          '当前暂未发现领先正式服的前瞻版本',
          '腾讯通常在每周三上午 09:00–10:30 提前将周四版本上传到公开 CDN。你也可以随时点击右上角「立即检测」手动探测。'
        );
      }
      return;
    }

    if (activeTab === 'activities') renderActivities(rep);
    else if (activeTab === 'media') renderMedia(rep);
    else if (activeTab === 'ninjas') renderNinjas(rep);
    else if (activeTab === 'skills') renderSkills(rep);
    else if (activeTab === 'items') renderItems(rep);
  }

  function applySnapshot(next) {
    if (!next || typeof next !== 'object') return;
    const prevVer = currentSnap?.report?.aheadVersion || '';
    currentSnap = next;
    const nextVer = next?.report?.aheadVersion || '';
    if (nextVer && nextVer !== prevVer) activeTab = '';
    render();
  }

  btnCheck.addEventListener('click', () => {
    api.invoke('cdn-preview', 'check').then(res => {
      if (res && res.snapshot) applySnapshot(res.snapshot);
    }).catch(() => {});
  });

  chkEnabled.addEventListener('change', () => {
    if (savingEnabled) return;
    const next = chkEnabled.checked;
    savingEnabled = true;
    chkEnabled.disabled = true;
    api.invoke('set-setting', 'wednesdayCdnPreview', next).catch(() => {
      chkEnabled.checked = !next;
    }).finally(() => {
      savingEnabled = false;
      chkEnabled.disabled = false;
    });
  });

  const closeWin = () => api.send('close-window');
  btnCloseTop.addEventListener('click', closeWin);
  btnCloseFoot.addEventListener('click', closeWin);
  window.addEventListener('keydown', ev => {
    if (!lightbox.hidden && ev.key === 'Tab') {
      ev.preventDefault();
      if (lightboxClose) lightboxClose.focus();
      return;
    }
    if (ev.key === 'Escape') {
      if (!lightbox.hidden) closeLightbox();
      else closeWin();
    }
  });

  api.on('theme-update', (_event, colors) => applyTheme(colors));
  api.on('cdn-preview-state', (_event, snap) => applySnapshot(snap));

  api.invoke('cdn-preview', 'init').then(payload => {
    if (payload?.appearance) applyTheme(payload.appearance);
    if (payload?.preview) applySnapshot(payload.preview);
  }).catch(() => {});
})();
