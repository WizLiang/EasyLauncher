'use strict';
const api = window.easyIPC;
const message = document.getElementById('message');
const versionLink = document.getElementById('versionLink');
const releaseDialog = document.getElementById('releaseDialog');
const releaseError = document.getElementById('releaseError');
document.getElementById('releaseClose').onclick = () => releaseDialog.close();
async function openReleaseTarget(channel) {
  releaseError.textContent = '';
  try {
    const error = await api.invoke(channel);
    if (error) throw new Error(error);
  } catch (error) { showError(error, releaseError); }
}
document.getElementById('releaseFolder').onclick = () => openReleaseTarget('open-install-directory');
document.getElementById('releaseDownload').onclick = () => openReleaseTarget('open-latest-release');
function showError(error, target = message) {
  const text = error.message || String(error);
  target.textContent = text.replace(/^(?:Uncaught Error: )?Error invoking remote method 'set-setting': (?:Error: )?/, '');
}
function applyTheme(t) {
  for (const [key, value] of Object.entries({ accent:t.accent, 'accent-hover':t.accentHover, selection:t.selection, 'selection-hover':t.selectionHover, online:t.online, 'switch-off':t.switchOff, text:t.text, sub:t.sub, panel:t.panel, surface:t.surface, line:t.border, 'on-accent':t.onAccent })) if (value !== undefined) document.documentElement.style.setProperty('--' + key, value);
  document.body.style.background = t.gradient;
  document.documentElement.dataset.theme = t.mode; document.documentElement.style.colorScheme = t.scheme || t.mode;
  document.getElementById('followSystem').checked = t.followSystem;
  const theme = document.getElementById('theme'); theme.disabled = t.followSystem; theme.value = t.mode;
}
api.on('theme-update', (_event, t) => applyTheme(t));
api.on('operation-error', (_event, text) => showError(text));
document.getElementById('minimize').onclick = () => api.send('launcher-minimize');
document.getElementById('close').onclick = () => api.send('launcher-close');
const launchGame = document.getElementById('launchGame');
const startup = document.getElementById('startupAccount');
launchGame.onclick = () => api.send('launch-game', startup.value);
document.getElementById('quit').onclick = () => api.invoke('quit').catch(showError);
document.getElementById('openData').onclick = () => api.invoke('open-data').then(error => { if (error) throw new Error(error); }).catch(showError);
document.getElementById('projectHome').onclick = event => { event.preventDefault(); api.invoke('open-project-home').catch(showError); };
document.getElementById('projectReleases').onclick = event => { event.preventDefault(); api.invoke('open-project-releases').catch(showError); };
versionLink.onclick = () => {
  if (document.getElementById('releaseTitle').textContent) return releaseDialog.showModal();
  api.invoke('open-project-releases').catch(showError);
};
function cacheSizeLabel(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024;
    unit++;
  }
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: unit ? 2 : 0 }).format(bytes) + ' ' + units[unit];
}
let measureVersion=0;
async function measureCache(){
  const target=document.getElementById('cacheUsage'),version=++measureVersion;
  target.textContent='统计中…';
  try{
    const report=await api.invoke('clear-cache','inspect');
    if(version!==measureVersion)return;
    target.textContent='网页 '+cacheSizeLabel(report.cacheBytes)+' · 奥义 '+(report.videoBytes===null?'不可用':cacheSizeLabel(report.videoBytes))+
      ' · 旧临时分区 '+report.removed+' 个（'+cacheSizeLabel(report.removedBytes)+'）'+(report.unmeasured?'，部分大小未知':'');
  }catch(e){if(version===measureVersion)target.textContent=e.message;}
}
document.getElementById('inspectCache').onclick=measureCache;
document.getElementById('clearLegacy').onclick=document.getElementById('clearCache').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  message.textContent = '正在清理浏览器缓存…';
  try {
    const legacy=button.id==='clearLegacy';
    const report = await api.invoke('clear-cache',legacy?'legacy':'web');
    if(!report){message.textContent='';return;}
    const total = cacheSizeLabel(report.cacheBytes + report.removedBytes);
    const details = [
      (report.unmeasured ? '已统计的清理量约 ' : '合计清理约 ') + total,
      '网页缓存（' + report.cacheSessions + ' 个浏览器会话）　' + cacheSizeLabel(report.cacheBytes),
      '旧临时标签分区（' + report.removed + ' 个，含缓存、Cookie 和网页本地数据）　' + cacheSizeLabel(report.removedBytes)
    ];
    details.splice(legacy?1:2,1);
    if (report.unmeasured) details.push('有 ' + report.unmeasured + ' 项大小未能统计。');
    details.push('', '已保留账号、角色卡登录态、自动日常配置和奥义视频。');
    message.textContent = '';
    await window.EasyHelp.show({ title: legacy?'旧临时分区清理完成':'网页缓存清理完成', message: details.join('\n'), accept: '确定' });
  } catch (error) { showError(error); }
  finally { button.disabled = false; measureCache(); }
};
document.getElementById('importUltimateVideos').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const pending = api.invoke('import-ultimate-videos');
    message.textContent = '请选择奥义视频 ZIP，选择后会自动校验并导入。';
    const count = await pending;
    if(count)measureCache();
    message.textContent = count ? '已导入 ' + count + ' 部奥义视频。' : '';
  } catch (error) { showError(error); }
  finally { button.disabled = false; }
};
document.getElementById('clearVideoCache').onclick = async event => {
  event.target.disabled = true;
  try { await api.invoke('clear-video-cache'); measureCache(); message.textContent = '奥义缓存已清理。需要时可重新导入视频 ZIP。'; }
  catch (error) { showError(error); }
  finally { event.target.disabled = false; }
};
async function initialize() {
  // Subscribe first so a tab opened during the initial IPC call isn't missed.
  const assistant = window.createAssistantPanel();
  let pagesOpen, closeChoices;
  const pageControls = [], saving = new Set();
  function updatePageControls() {
    if (pagesOpen) closeChoices?.();
    for (const el of document.querySelectorAll('.page-settings-note')) el.hidden = !pagesOpen;
    for (const input of pageControls) {
      input.disabled = pagesOpen || saving.has(input);
      if (pagesOpen) input.setAttribute('aria-describedby', input.closest('details').id + 'Note');
      else input.removeAttribute('aria-describedby');
      const row = input.closest('label');
      row.classList.toggle('page-locked', pagesOpen);
      row.title = pagesOpen ? '关闭所有游戏标签后即可修改' : '';
    }
    assistant.syncLocks(pagesOpen);
  }
  api.on('game-pages-open', (_event, open) => {
    if (pagesOpen === open) return;
    pagesOpen = open;
    updatePageControls();
  });
  const launchHint = document.getElementById('launchHint');
  const startupNote = document.getElementById('startupAccountNote');
  let state, revision = 0, refreshPending = false, previousChoices;
  function updateLaunchHint() {
    const label = startup.value ? startup.selectedOptions[0]?.label : '';
    launchHint.textContent = label ? '启动游戏 · ' + label : '启动游戏 · 支持多账号';
    startup.title = label || (startup.disabled ? startupNote.textContent : '每次手动选择');
    launchGame.title = label ? '打开 ' + label : '';
  }
  function updateAccounts(snapshot) {
    const items = snapshot.startupAccounts || [];
    const signature = JSON.stringify(items);
    if (previousChoices !== signature) {
      if (startup.getAttribute('aria-expanded') === 'true') {
        closeChoices?.(!!items.length);
        if (!items.length) launchGame.focus({ preventScroll: true });
      }
      previousChoices = signature;
      startup.replaceChildren(new Option('每次手动选择', ''), ...items.map(row => new Option(row.label, row.value)));
    }
    startup.disabled = !items.length;
    startupNote.hidden = !!items.length;
    if (startupNote.hidden) startup.removeAttribute('aria-describedby');
    else startup.setAttribute('aria-describedby', startupNote.id);
    startup.value = snapshot.settings.startupAccount || '';
    if (startup.selectedIndex < 0) startup.value = '';
    snapshot.settings.startupAccount = startup.value;
    updateLaunchHint();
  }
  async function refreshAccounts() {
    if (!state || saving.has(startup)) { refreshPending = true; return; }
    const current = ++revision;
    try {
      const snapshot = await api.invoke('launcher-state');
      if (current !== revision) return;
      updateAccounts(snapshot);
      state.settings.startupAccount = startup.value;
    } catch (error) { if (current === revision) showError(error); }
  }
  api.on('accounts-changed', refreshAccounts);
  state = await api.invoke('launcher-state');
  updateAccounts(state);
  if (refreshPending) { refreshPending = false; refreshAccounts(); }
  if (pagesOpen === undefined) pagesOpen = !!state.gamePagesOpen;
  for (const key of state.reloadSettings || []) {
    const input = document.getElementById(key);
    if (!input) continue;
    pageControls.push(input);
  }
  updatePageControls();
  document.getElementById('usageNoticeTitle').textContent = state.usageNoticeTitle;
  document.getElementById('usageNotice').replaceChildren(...state.usageNotice.map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  }));
  document.getElementById('appVersion').textContent = 'v' + state.version;
  versionLink.setAttribute('aria-label', '当前版本 ' + state.version + '，查看版本发布');
  window.createShortcutSettings(api, state.settings.shortcuts, showError, next => { state.settings = next; });
  api.on('tab-display-mode-update', (_event, mode) => {
    state.settings.tabDisplayMode = mode;
    document.getElementById('tabDisplayMode').value = mode;
  });
  if (state.development) {
    document.title = 'EasyLauncher · 开发模式';
    const badge = document.createElement('small'); badge.textContent = '开发模式'; document.querySelector('.brand').appendChild(badge);
  }
  const theme = document.getElementById('theme');
  api.on('render-config-update', (_event, config) => {
    state.settings.renderWidth = config.renderWidth;
    document.getElementById('renderWidth').value = config.renderWidth;
  });
  const densityChoice = document.getElementById('gameRenderDensity');
  const densityForm = document.getElementById('customRenderDensityForm');
  const densityInput = document.getElementById('customRenderDensity');
  const densityApply = densityForm.querySelector('button');
  function syncDensityChoice() {
    const density = state.settings.gameRenderDensity;
    const custom = typeof density === 'number' && density < 1;
    densityChoice.value = custom ? 'custom' : String(density);
    densityForm.hidden = !custom;
    if (custom) densityInput.value = density;
  }
  async function saveDensity(value) {
    densityChoice.disabled = densityInput.disabled = densityApply.disabled = true;
    try {
      state.settings = await api.invoke('set-setting', 'gameRenderDensity', value);
      message.textContent = '';
      syncDensityChoice();
    } catch (error) {
      if (densityChoice.value !== 'custom') syncDensityChoice();
      showError(error);
    } finally {
      densityChoice.disabled = densityInput.disabled = densityApply.disabled = false;
    }
  }
  syncDensityChoice();
  densityChoice.addEventListener('change', () => {
    if (densityChoice.value === 'custom') {
      densityForm.hidden = false;
      densityInput.focus();
      return;
    }
    densityForm.hidden = true;
    saveDensity(densityChoice.value === 'auto' ? 'auto' : 1);
  });
  densityInput.addEventListener('input', () => densityInput.setCustomValidity(''));
  densityForm.addEventListener('submit', event => {
    event.preventDefault();
    const value = densityInput.valueAsNumber;
    if (!Number.isFinite(value) || value < 0.4 || value >= 1) {
      densityInput.setCustomValidity('请输入大于等于 0.4 且小于 1 的值');
      densityInput.reportValidity();
      return;
    }
    saveDensity(value);
  });
  for (const [value, label] of Object.entries(state.themes)) theme.add(new Option(label, value));
  document.getElementById('dataPath').textContent = state.dataPath;
  for (const [key, value] of Object.entries(state.settings)) {
    if (key === 'gameRenderDensity') continue;
    const input = document.getElementById(key); if (!input) continue;
    if (key === 'speedToggleRate' && ![...input.options].some(option => Number(option.value) === value)) input.add(new Option(String(value), String(value)));
    if (input.type === 'checkbox') input.checked = value; else input.value = value;
    const thresholdRow = key === 'carnivalOdds' && document.getElementById('carnivalThresholdRow');
    if (thresholdRow) thresholdRow.hidden = !input.checked;
    const dailyStep = key === 'dailyTasks' && document.getElementById('dailyGuideStep');
    if (dailyStep) dailyStep.hidden = !input.checked;
    const thresholdError = key === 'carnivalThreshold' && document.getElementById('carnivalThresholdError');
    const feedback = thresholdError || (key === 'speedMode' ? document.getElementById('speedModeError') : message);
    if (thresholdError) input.addEventListener('input', () => { thresholdError.textContent = ''; });
    input.addEventListener('change', async () => {
      const previous = state.settings[key];
      if (thresholdError && !input.validity.valid) {
        input.value = previous;
        thresholdError.textContent = '未保存。请填 2 至 4，最多两位小数。';
        return;
      }
      saving.add(input);
      if (input === startup) {
        ++revision;
        launchGame.disabled = true;
      }
      const numeric = (key === 'carnivalThreshold' && input.value !== '') || key === 'speedToggleRate' || key === 'gameFrameRate' || (key === 'renderWidth' && input.value !== 'auto');
      const next = input.type === 'checkbox' ? input.checked : numeric ? Number(input.value) : input.value;
      input.disabled = true;
      try {
        if ((key === 'forceGpu' && !next) || (key === 'softwareRender' && next)) {
          input.checked = previous;
          const accepted = await window.EasyHelp.show({ confirm: true,
            title: key === 'forceGpu' ? '关闭强制 GPU？' : '开启软件渲染？',
            message: key === 'forceGpu' ? '一般情况下推荐开启强制 GPU。只有遇到显卡或显示兼容问题时，才建议尝试关闭。\n确定关闭吗？修改在重启软件后生效。' : '软件渲染一般应保持关闭。开启后可能增加 CPU 负担，建议仅在显卡或显示兼容问题时使用。\n确定开启吗？修改在重启软件后生效。',
            accept: key === 'forceGpu' ? '仍然关闭' : '仍然开启' });
          if (!accepted) return;
          input.checked = next;
        }
        state.settings = await api.invoke('set-setting', key, next); feedback.textContent = '';
        if (thresholdRow) thresholdRow.hidden = !state.settings.carnivalOdds;
        if (dailyStep) dailyStep.hidden = !state.settings.dailyTasks;
      }
      catch (error) {
        if (dailyStep) {
          // The setting can already be saved when stopping an active queue fails.
          let saved = previous;
          try { saved = (await api.invoke('launcher-state')).settings.dailyTasks; } catch { /* keep the last known value */ }
          state.settings.dailyTasks = input.checked = saved;
          dailyStep.hidden = !saved;
        } else if (input.type === 'checkbox') input.checked = previous;
        else input.value = previous;
        showError(error, feedback);
      }
      finally {
        saving.delete(input);
        input.disabled = pagesOpen && pageControls.includes(input);
        theme.disabled = state.settings.followSystem;
        if (input === startup) {
          launchGame.disabled = false;
          updateLaunchHint();
          if (refreshPending) { refreshPending = false; refreshAccounts(); }
        }
        if (input.type === 'checkbox') assistant.refresh();
      }
    });
  }
  assistant.refresh();
  if (state.runningInWine) closeChoices = window.enableSettingChoices();
  applyTheme(state.appearance);
  if(state.bossError)showError(state.bossError);
  const previewLink = document.getElementById('previewLink');
  const previewDot = document.getElementById('previewDot');
  const previewBanner = document.getElementById('previewBanner');
  const previewBannerTitle = document.getElementById('previewBannerTitle');
  const previewBannerSummary = document.getElementById('previewBannerSummary');
  const previewToggle = document.getElementById('wednesdayCdnPreview');
  function syncPreviewState(snap) {
    if (!snap || typeof snap !== 'object') return;
    previewDot.hidden = !snap.unread;
    const tip = snap.hasAhead && snap.report
      ? ('周三更新前瞻：' + snap.report.aheadVersion.replace(/^NarutoBeta/, '') + '（' + snap.summaryText + '）')
      : '查看周三更新前瞻（腾讯公开 CDN 增量对比）';
    previewLink.title = tip;
    if (snap.unread) previewLink.setAttribute('aria-label', '更新前瞻（有未读预告），' + tip);
    else previewLink.removeAttribute('aria-label');
    if (previewToggle && !saving.has(previewToggle)) {
      state.settings.wednesdayCdnPreview = snap.enabled !== false;
      previewToggle.checked = state.settings.wednesdayCdnPreview;
      assistant.refresh();
    }
    if (!snap.unread) previewBanner.hidden = true;
  }
  function showPreviewBanner(payload) {
    if (!payload || typeof payload !== 'object') return;
    const shortVer = String(payload.aheadVersion || '').replace(/^NarutoBeta/, '');
    previewBannerTitle.textContent = (payload.reason === 'realtime' ? '实时捕获下周前瞻' : '周三更新前瞻') + (shortVer ? (' · ' + shortVer) : '');
    previewBannerSummary.textContent = payload.summaryText || '发现领先正式服的新版本资源，点击查看详情';
    previewBanner.hidden = false;
  }
  previewLink.onclick = () => { previewBanner.hidden = true; api.invoke('cdn-preview', 'open').catch(showError); };
  document.getElementById('previewBannerOpen').onclick = () => { previewBanner.hidden = true; api.invoke('cdn-preview', 'open').catch(showError); };
  document.getElementById('previewBannerClose').onclick = () => { previewBanner.hidden = true; };
  api.on('cdn-preview-state', (_event, snap) => syncPreviewState(snap));
  api.on('cdn-preview-notify', (_event, payload) => {
    if (payload?.snapshot) syncPreviewState(payload.snapshot);
    if (payload?.snapshot && payload.snapshot.unread === false) return;
    showPreviewBanner(payload);
  });
  api.invoke('cdn-preview', 'state').then(syncPreviewState).catch(() => {});
  api.invoke('check-for-update').then(update => {
    if (!update) return;
    const notice = '发现新版本 v' + update.latest;
    document.getElementById('updateDot').hidden = false;
    versionLink.title = notice + '，查看更新内容';
    versionLink.setAttribute('aria-label', '当前版本 ' + state.version + '，' + versionLink.title);
    document.getElementById('releaseTitle').textContent = notice;
    document.getElementById('releaseNotes').textContent = update.notes || '请前往下载页查看本次更新内容。';
    if (update.announce && !document.querySelector('dialog[open]')) releaseDialog.showModal();
  }).catch(showError);
}
initialize().catch(showError);

document.getElementById('shareDiagnostics').onclick=()=>runDiagnostics('share-diagnostics');
document.getElementById('diagnostics').onclick=()=>runDiagnostics('export-diagnostics');
async function runDiagnostics(channel){
  const status=document.getElementById('diagnosticStatus');
  const buttons=['diagnostics','shareDiagnostics'].map(id=>document.getElementById(id));
  buttons.forEach(button=>{button.disabled=true;});
  status.textContent='';
  try{
    const result=await api.invoke(channel);
    if(result)status.textContent=result.message;
  }
  catch{status.textContent='无法生成诊断报告，请重试。';}
  finally{buttons.forEach(button=>{button.disabled=false;});}
}
document.getElementById('importBattleStatus').onclick=async event=>{
  const button=event.currentTarget;
  const status=document.getElementById('battleStatusResult');
  status.textContent='';
  button.disabled=true;
  try {
    const message=await api.invoke('import-battle-status');
    if(message)status.textContent=message;
  } catch { status.textContent='无法导入战斗状态名称，请重试。'; }
  finally { button.disabled=false; }
};
async function manageBackup(action,name) {
  const status = document.getElementById('backupStatus');
  const history = document.getElementById('backupHistory');
  try {
    const result = await api.invoke('account-backups',action,name);
    if (action==='check') { status.textContent=result; return; }
    if (action==='restore') {
      if (result!==null) status.textContent='已补回 '+result+' 个角色';
      return;
    }
    const warning=document.getElementById('backupWarning');
    warning.textContent=result.warning;
    warning.hidden=!result.warning;
    status.textContent=action==='create'?'备份已保存':result.rows.length?'本机备份':'暂无可恢复备份';
    history.textContent='';
    for (const row of result.rows) {
      const button=document.createElement('button');
      button.type='button';
      const label=row.name.startsWith('daily-')?'自动':row.name.startsWith('manual-')?'手动':'迁移';
      button.textContent='恢复 · '+label+' · '+new Date(row.time).toLocaleString();
      button.onclick=()=>manageBackup('restore',row.name);
      history.appendChild(button);
    }
  } catch(error) { showError(error,status); }
}
document.getElementById('localPanel').ontoggle=event=>{
  if (event.target.open) {manageBackup('list');measureCache();}
};
document.getElementById('backupNow').onclick=()=>manageBackup('create');
document.getElementById('checkOriginal').onclick=()=>manageBackup('check');
