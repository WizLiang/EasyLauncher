
    const container = document.getElementById('container');
    const gameLoadError = document.getElementById('game-load-error');
    const tabSidebar = document.getElementById('tab-sidebar');
    const tabSidebarList = document.getElementById('tab-sidebar-list');
    const btnTabSidebar = document.getElementById('btn-tab-sidebar');
    const btnTabSidebarAdd = document.getElementById('tab-sidebar-add');
    const accountSidebarEl = document.getElementById('account-sidebar');
    const sidebarBackdrop = document.getElementById('sidebarBackdrop');
    let openSidebar = null;   // 'tabs' | 'accounts' | null（两个侧边栏互斥）

    // 统一开关侧边栏：传同一个值再调用一次 = 关闭；传 null = 关闭
    function setSidebar(mode) {
      const next = (openSidebar === mode) ? null : mode;
      openSidebar = next;
      refreshResources();
      tabSidebar.classList.toggle('visible', next === 'tabs');
      if (accountSidebarEl) accountSidebarEl.classList.toggle('visible', next === 'accounts');
      if (sidebarBackdrop) sidebarBackdrop.classList.toggle('open', !!next);
      try { window.gameAPI.toggleSidebar(!!next); } catch (e) {}
      if (next === 'accounts') {
        try { window.gameAPI.getAccounts(); } catch (e) {}
      }
    }
    if (sidebarBackdrop) {
      sidebarBackdrop.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setSidebar(null);
      });
    }
    // 点侧边栏和两个开关按钮以外的任何位置，也关闭侧边栏（工具栏区域走这里）
    document.addEventListener('mousedown', (e) => {
      if (!openSidebar) return;
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#tab-sidebar') || t.closest('#account-sidebar') ||
          t.closest('#btn-tab-sidebar') || t.closest('#btn-accounts') ||
          t.closest('#sidebarBackdrop')) return;
      setSidebar(null);
    }, true);
    const tabsContainer = document.getElementById('tabs-container');
    const tabsList = document.getElementById('tabs-list');
    const tabAddH = document.getElementById('tab-add-h');
    const tabAddInline = document.getElementById('tab-add-inline');
    const speedSelect = document.getElementById('speed-select');
    const speedMenu = document.getElementById('speedMenu');
    const speedBackdrop = document.getElementById('speedBackdrop');
    const btnMore = document.getElementById('btn-more');
    const moreMenu = document.getElementById('moreMenu');
    const moreBackdrop = document.getElementById('moreBackdrop');
    const miTabMode = document.getElementById('miTabMode');
    const btnRefresh = document.getElementById('btn-refresh');
    const btnRecording = document.getElementById('btn-operation-recording');
    const btnDaily = document.getElementById('btn-daily');
    const btnCurrencyLog = document.getElementById('btn-currency-log');
    const btnMapPlayers = document.getElementById('btn-map-players');
    let mapPlayersEnabled = false, mapPlayersVersion = 0;
    async function refreshMapPlayers(toggle = false) {
      const version = ++mapPlayersVersion;
      const id = activeGuestId();
      btnMapPlayers.hidden = !mapPlayersEnabled;
      btnMapPlayers.disabled = true;
      if (!mapPlayersEnabled || !id) return;
      try {
        const hidden = await ipcRenderer.invoke('map-players', toggle ? 'toggle' : 'read', id);
        if (version !== mapPlayersVersion || id !== activeGuestId()) return;
        if (hidden?.error) { btnMapPlayers.disabled = false; window.alert(hidden.error); return; }
        if (typeof hidden !== 'boolean') return;
        const label = hidden ? '显示其他玩家' : '屏蔽其他玩家';
        btnMapPlayers.setAttribute('aria-pressed', String(hidden));
        btnMapPlayers.setAttribute('aria-label', label);
        btnMapPlayers.title = label;
        btnMapPlayers.disabled = false;
      } catch (error) {
        if (version !== mapPlayersVersion || id !== activeGuestId()) return;
        if (toggle) { btnMapPlayers.disabled = false; window.alert('无法切换其他玩家的显示状态，请查看启动器日志。'); }
      }
    }
    function setMapPlayersEnabled(enabled) {
      mapPlayersEnabled = !!enabled;
      refreshMapPlayers();
    }
    window.easyIPC.on('map-players-enabled', (_event, enabled) => setMapPlayersEnabled(enabled));
    btnMapPlayers.addEventListener('click', () => refreshMapPlayers(true));
    const miMeowQuiz = document.getElementById('miMeowQuiz');
    function setMeowQuizEnabled(enabled) {
      miMeowQuiz.hidden = enabled === false;
      if (miMeowQuiz.hidden) window.EasyMeowQuizPanel.close();
    }
    window.easyIPC.on('meow-quiz-enabled', (_event, enabled) => setMeowQuizEnabled(enabled));
    window.easyIPC.on('meow-quiz-changed', (_event, id, state) => window.EasyMeowQuizPanel.update(id, state));
    const reminders=document.createElement('div');
    reminders.className='activity-reminders';
    document.body.appendChild(reminders);
    const roundToasts=new Map();
    function clearActivityReminders(id,warOnly=false){
      if(!warOnly)roundToasts.get(id)?.();
      for(const item of Array.from(reminders.children)){
        if(item.dataset.guest===String(id)&&(!warOnly||item.dataset.war)){
          item.cancelCarnival?.();
          item.remove();
        }
      }
    }
    function showReminder(id,text,war=false){
      if(!text)return;
      const tab=tabs.find(item=>guestIdFor(item)===id);
      if(!tab)return;
      const toast=document.createElement('button');
      toast.className='activity-toast';
      toast.dataset.guest=String(id);
      if(war)toast.dataset.war='1';
      toast.textContent=(tab.name||'标签 '+id)+' · '+text+'　×';
      toast.onclick=()=>toast.remove();
      reminders.appendChild(toast);
      setTimeout(()=>toast.remove(),15000);
    }
    window.easyIPC.on('carnival-reminder',(_event,id,data)=>{
      const tab=tabs.find(item=>guestIdFor(item)===id);
      let toast=Array.from(reminders.children).find(el=>el.dataset.carnival && el.dataset.guest===String(id));
      toast?.cancelCarnival();
      function expire(text){
        toast.textContent=text;
        toast.setAttribute('aria-disabled','true');
        toast.onclick=null;
      }
      function dismiss(){
        toast.cancelCarnival?.();
        toast.remove();
      }
      function finish(){
        if(document.activeElement===toast)toast.onblur=dismiss;
        else dismiss();
      }
      if(!data || !tab){
        if(toast){expire('嘉年华 · 本轮提醒已失效');finish();}
        return;
      }
      if(!toast){
        toast=document.createElement('button');
        toast.className='activity-toast';
        toast.dataset.guest=String(id);
        toast.dataset.carnival='1';
        reminders.appendChild(toast);
      }
      const label=(tab.name||'标签 '+id)+' · 五折券单抽估算 '+data.percent+'%';
      const deadline=Date.now()+data.seconds*1000;
      const ended=()=>expire(label+' · 上一轮已结束');
      toast.removeAttribute('aria-disabled');
      toast.textContent=label+' · 免费 '+data.free+' 次　查看奖池';
      toast.onclick=()=>{
        if(Date.now()>=deadline)return ended();
        dismiss();
        if(tabs.includes(tab) && guestIdFor(tab)===id)switchTab(tab.id);
      };
      // Keep short-lived estimates readable, but never offer an expired pool.
      const expiry=setTimeout(ended,data.seconds*1000);
      const lifetime=setTimeout(finish,15000);
      toast.cancelCarnival=()=>{
        clearTimeout(expiry);
        clearTimeout(lifetime);
        toast.onclick=toast.onblur=null;
      };
    });
    window.easyIPC.on('gvg-status',(_event,id,text)=>text?showReminder(id,text,true):clearActivityReminders(id,true));
    window.easyIPC.on('daily-incomplete',(_event,id,text)=>showReminder(id,text));
    window.easyIPC.on('activity-round-status',(_event,id,message,running)=>{
      roundToasts.get(id)?.();
      const toast=document.createElement('button');
      toast.className='activity-toast';
      toast.dataset.guest=String(id);
      const source=tabs.find(t=>guestIdFor(t)===id);
      toast.textContent=(source&&tabs.length>1?source.name+' · ':'')+message+(running?' · 点击停止':' · 点击关闭');
      function dismiss(){
        clearTimeout(timer);
        if(roundToasts.get(id)===dismiss)roundToasts.delete(id);
        toast.remove();
      }
      // Keep Stop available throughout fox preparation. New status or a tab close
      // dismisses the old toast immediately. Use the job limit as a final fallback.
      const timer=setTimeout(dismiss,running===true?725000:48000);
      toast.onclick=()=>{if(running)ipcRenderer.invoke('activity-round',id,{action:'stop'}).catch(()=>{});dismiss();};
      reminders.appendChild(toast);
      roundToasts.set(id,dismiss);
    });
    let dailyEnabled = false;
    function setDailyEnabled(enabled) {
      dailyEnabled = enabled !== false; btnDaily.hidden = false;
      btnDaily.title=dailyEnabled?'自动日常':'限时活动';
      btnDaily.setAttribute('aria-label',btnDaily.title);
      if (!dailyEnabled) window.EasyDailyPanel.close();
    }
    window.easyIPC.on('daily-tasks-enabled', (_event, enabled) => setDailyEnabled(enabled));
    btnDaily.addEventListener('click', () => {
      closeMoreMenu(); closeSpeedMenu();
      window.EasyDailyPanel.open({activitiesOnly:!dailyEnabled,guestId:activeGuestId(),invoke:(...args)=>ipcRenderer.invoke(...args),restoreFocus:btnDaily});
    });
    window.easyIPC.on('currency-log-changed', () => window.EasyCurrencyPanel.changed());
    btnCurrencyLog.addEventListener('click', () => {
      closeMoreMenu(); closeSpeedMenu();
      window.EasyCurrencyPanel.open({guestId:activeGuestId(),invoke:(...args)=>ipcRenderer.invoke(...args),restoreFocus:btnCurrencyLog});
    });
    let recordingEnabled = false, recordingPanel, recordingModule;
    function setRecordingEnabled(enabled) {
      recordingEnabled = !!enabled;
      btnRecording.hidden = !recordingEnabled;
      if (!recordingEnabled) { recordingPanel?.dispose(); recordingPanel = null; }
    }
    window.easyIPC.on('operation-recording-enabled', (_event, enabled) => setRecordingEnabled(enabled));
    window.easyIPC.on('operation-recording-changed', () => recordingPanel?.refresh());
    btnRecording.addEventListener('click', async () => {
      if (!recordingEnabled) return;
      try {
        recordingModule = recordingModule || new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'operation-panel.js';
          script.onload = () => { script.remove(); resolve(window.createOperationPanel); };
          script.onerror = () => { script.remove(); reject(new Error('鼠标记忆界面加载失败')); };
          document.head.append(script);
        });
        const createOperationPanel = await recordingModule;
        if (!recordingEnabled) return;
        recordingPanel = recordingPanel || createOperationPanel(ipcRenderer, btnRecording, activeGuestId);
        recordingPanel.toggle();
      } catch (error) { btnRecording.title = error.message; recordingModule = null; }
    });
    const btnMute = document.getElementById('btn-mute');
    let toolbarShortcuts = {};

    let tabs = [];
    let activeTabId = null;
    let accounts = [];
    let accountGroups = [];
    const accountGroupCollapseOverrides = new Map();
    let currentGame = null;
    let renderWidth = 'auto';
    let easyPlusPlusMode = false;
    function setEasyPlusPlusMode(enabled) {
      easyPlusPlusMode = !!enabled;
      document.body.classList.toggle('easyplusplus-mode', easyPlusPlusMode);
    }
    let dragState = null;        // 标签拖拽状态
    let foregroundAudioOnly = true;
    let isMuted = false;
    let tabCounter = 0;
    let currentSpeed = 1;
    let speedMode = 'tab', globalSpeed = 1;
    let tabSpeeds = {};
    function guestIdFor(tab) {
      try { return tab?._webview?.getWebContentsId(); } catch (_) { return null; }
    }
    function activeGuestId() {
      return guestIdFor(tabs.find(tab => tab.id === activeTabId));
    }
    const fpsBadge = document.getElementById('game-fps');
    const miFps = document.getElementById('miFps');
    let fpsExpiry;
    function showFps(value) {
      clearTimeout(fpsExpiry);
      fpsBadge.textContent = Number.isFinite(value) ? value + ' FPS' : '— FPS';
      if (Number.isFinite(value)) fpsExpiry = setTimeout(() => showFps(null), 3500);
    }
    window.easyIPC.on('game-fps', (_event, id, value) => {
      if (!fpsBadge.hidden && (value === null || id === activeGuestId())) showFps(value);
    });
    function syncSpeedDisplay() {
      btnRefresh.disabled = !tabs.some(tab => tab.id === activeTabId && tab._webview);
      recordingPanel?.refresh();
      currentSpeed=speedMode==='global'?globalSpeed:Number(tabSpeeds[activeGuestId()])||1;
      renderSpeedMenu();
      speedSelect.title=speedMode==='global'?'统一控制全部标签':'仅控制当前标签';
    }
    let isWindowActive = true;
    let isWindowMinimized = false;
    const resourcePanel = document.getElementById('resourcePanel');
    const refreshResources = window.createResourceMonitor({
      visible: () => resourcePanel.open && openSidebar === 'accounts' && !document.hidden && !isWindowMinimized,
      sample: () => window.easyIPC.invoke('tab-resources'),
      name: id => tabs.find(tab => guestIdFor(tab) === id)?.name,
      render: text => { document.getElementById('resourceRows').textContent = text; }
    });
    resourcePanel.ontoggle = refreshResources;
    document.addEventListener('visibilitychange', refreshResources);
    let tabDisplayMode = 'taskbar';



    // IPC 通信
    const ipcRenderer = window.easyIPC;
    const awakeningPanel = window.EasyAwakeningPanel.install(ipcRenderer, activeGuestId);
    const shopPanel = window.EasyShopPanel.install({ container, activeGuestId, invoke: (...args) => ipcRenderer.invoke(...args) });
    ipcRenderer.on('shop-auto-purchase-enabled', (_event, enabled) => shopPanel.setEnabled(enabled));
    ipcRenderer.on('shop-visibility-changed', (_event, id, open) => shopPanel.setShopOpen(id, open));
    ipcRenderer.on('battle-replays-changed', () => window.EasyReplayPanel.refresh());

    // 游戏信息接口（与主进程通信）
    window.gameAPI = {
      // 请求账号列表
      getAccounts: function() {
        ipcRenderer.send('get-accounts-window');
      },
      // 保存账号
      saveAccounts: function(accountList) {
        ipcRenderer.send('save-accounts-window', accountList);
      },
      // 更新账号
      updateAccount: function(data) {
        ipcRenderer.send('update-account', data);
      },
      // 删除账号
      removeAccount: function(accountId) {
        ipcRenderer.send('remove-account', accountId);
      },
      // 启动账号
      launchAccount: function(accountId, zoneId) {
        ipcRenderer.send('launch-account-window', { accountId: accountId, zoneId: zoneId || '' });
      },
      setAccountZone: function(accountId, zoneId) {
        ipcRenderer.send('set-account-zone', accountId, zoneId);
      },
      // 填充账号到当前标签
      fillAccount: function(accountId) {
        const account = accounts.find(a => a.id === accountId);
        if (account) {
          const tab = tabs.find(t => t.id === activeTabId);
          if (tab && tab._webview) {
            injectQuickLogin(tab._webview, account.qq, account.qqPwd || '');
          }
        }
      },
      // 启动所有账号
      launchAllAccounts: async function(groupId) {
        try {
          await batch.request(groupId,()=>ipcRenderer.invoke('batch-settings',groupId));
        }
        catch(error){accountGroupFailure(error);}
      },
      prepareAccount: function(tabId, accountId, targetZone, mode) {
        return ipcRenderer.invoke('prepare-account', tabId, accountId, targetZone, mode);
      },
      // 忘记该账号卡的浏览器会话。
      clearLoginEnvironment: function(accountId, zoneId) {
        return ipcRenderer.invoke('clear-login-environment', accountId, zoneId || '');
      },
      // 切换侧边栏
      toggleSidebar: function(visible) {
        ipcRenderer.send('toggle-sidebar', visible);
      },
      // 显示/隐藏模态框
      showModal: function(show) {
        ipcRenderer.send('show-modal', show);
      },
      // 获取配置
      getConfig: function(key) {
        return new Promise((resolve) => {
          ipcRenderer.send('get-config', key);
          ipcRenderer.once('config-result', (event, value) => resolve(value));
        });
      },
      // 设置配置
      setConfig: function(key, value) {
        ipcRenderer.send('set-config', key, value);
      },
      // 变速
      setSpeed: function(speed) {
        ipcRenderer.send('set-game-speed', speed, activeGuestId());
      },
      // 刷新当前标签（只影响本标签，不再全局杀 Flash 插件进程）
      refreshPage: function() {
        var tab = tabs.find(function(t) { return t.id === activeTabId; });
        if (!tab || !tab._webview) return;
        tab.recovery?.refresh();
      },
      // 关闭窗口
      closeWindow: function() {
        ipcRenderer.send('close-window');
      },
      // 最小化
      minWindow: function() {
        ipcRenderer.send('min-window');
      },
      // 最大化
      maxWindow: function() {
        ipcRenderer.send('max-window');
      },
      // 新建标签
      newTab: function() {
        addTab();
      },
      // 关闭标签
      closeTab: function(index) {
        const tab = tabs.find(t => t.index === index);
        if (tab) {
          removeTab(tab.id);
        }
      },
      // 切换标签
      switchTab: function(index) {
        const tab = tabs.find(t => t.index === index);
        if (tab) {
          switchTab(tab.id);
        }
      },
      // 调试日志
      debugLog: function(level, category, message) {
        // 静默处理，不输出日志
      }
    };

    // 工具函数
    function escapeHtml(str) {
      if (!str) return '';
      return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // Limit background page scheduling; do not suspend Flash or change its multiplier.
    function setTabThrottle(tab, throttled) {
      if (!tab || !tab._webview) return;
      try {
        const id = tab._webview.getWebContentsId();
        if (id) ipcRenderer.send('set-tab-throttle', { webContentsId: id, throttled: !!throttled, selected: tab.id === activeTabId });
      } catch (e) {}
    }

    // 快速登录注入
    function injectQuickLogin(webview, qqNumber, password) {
      const js = [
        '(function() {',
        '  var qqNum = ' + JSON.stringify(qqNumber) + ';',
        '  var pwd = ' + JSON.stringify(password || '') + ';',
        '  function fillInput(doc, selector, value) {',
        '    try {',
        '      var input = doc.querySelector(selector);',
        '      if (input && input.offsetParent !== null) {',
        '        var nativeSetter = Object.getOwnPropertyDescriptor(',
        '          window.HTMLInputElement.prototype, "value").set;',
        '        nativeSetter.call(input, value);',
        '        input.dispatchEvent(new Event("input", { bubbles: true }));',
        '        input.dispatchEvent(new Event("change", { bubbles: true }));',
        '        input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));',
        '        return true;',
        '      }',
        '    } catch(e) {}',
        '    return false;',
        '  }',
        '  function tryFillInputs(doc) {',
        '    var qqSelectors = ["#u", "input[name=\\"u\\"]", "#qq_num",',
        '      "input[placeholder*=\\"QQ\\"]", "input[placeholder*=\\"账号\\"]",',
        '      "input[placeholder*=\\"号码\\"]", "input[placeholder*=\\"邮箱\\"]",',
        '      "input[placeholder*=\\"email\\"]", "input[type=\\"email\\"]",',
        '      "input[type=\\"text\\"]"];',
        '    for (var i = 0; i < qqSelectors.length; i++) {',
        '      if (fillInput(doc, qqSelectors[i], qqNum)) break;',
        '    }',
        '    if (pwd) {',
        '      var pwdSelectors = ["#p", "input[name=\\"p\\"]",',
        '        "input[type=\\"password\\"]", "input[placeholder*=\\"密码\\"]"];',
        '      for (var i = 0; i < pwdSelectors.length; i++) {',
        '        if (fillInput(doc, pwdSelectors[i], pwd)) break;',
        '      }',
        '    }',
        '  }',
        '  function searchAllFrames(win) {',
        '    try { if (win.location.protocol === "https:" && /^(?:(?:[a-z0-9-]+\\.)*ptlogin2|login|qlogin)\\.qq\\.com$/i.test(win.location.hostname)) tryFillInputs(win.document); } catch(e) {}',
        '    try {',
        '      for (var i = 0; i < win.frames.length; i++) {',
        '        try { searchAllFrames(win.frames[i]); } catch(e) {}',
        '      }',
        '    } catch(e) {}',
        '  }',
        '  searchAllFrames(window);',
        '})()'
      ].join('\n');
      webview.executeJavaScript(js).catch(function() {});
    }

    // 尝试自动登录
    function tryPendingInject(tab) {
      if (!tab._pendingAccount || (tab._officialOnly && !(tab._legacyPasswordFill && tab._pendingAccount.qqPwd))) return;
      if (!tab._webview) return;

      const acc = tab._pendingAccount;
      const attempt = () => {
        if (!tab._officialOnly) return injectQuickLogin(tab._webview, acc.qq, acc.qqPwd);
        if (tab._authenticated || tab._revoked || !acc.qqPwd) return;
        const guest = tab._webview;
        if (tab._pendingAccount !== acc) return;
        fillLegacyLogin(guest, acc, tab._legacyEntry).then(handled => {
          if (!handled || tab._pendingAccount !== acc || tab._webview !== guest) return;
          tab._pendingAccount = null;
          clearInterval(tab._injectTimer);
          tab._injectTimer = null;
        });
      };
      attempt();

      // 持续尝试直到成功或超时
      if (!tab._injectTimer) {
        let attempts = 0;
        tab._injectTimer = setInterval(function() {
          attempts++;
          if (!tab._pendingAccount || !tab._webview) {
            clearInterval(tab._injectTimer);
            tab._injectTimer = null;
            return;
          }
          attempt();
          if (attempts >= (tab._legacyPasswordFill ? 90 : 30)) {
            clearInterval(tab._injectTimer);
            tab._injectTimer = null;
            // A later official navigation can retry after a long QR wait.
            if (!tab._legacyPasswordFill) tab._pendingAccount = null;
          }
        }, 2000);
      }
    }

    // Old profiles may return to the hall after the official session expires.
    // Only fill a visible password form belonging to the original account.
    async function fillLegacyLogin(webview, account, entry) {
      if (!account.qqPwd || !account.qq) return;
      let url;
      try { url = new URL(webview.getURL()); } catch { return; }
      const loginHost = /^(?:(?:[a-z0-9-]+\.)*ptlogin2|login|qlogin)\.qq\.com$/i;
      if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
      if (!loginHost.test(url.hostname) &&
          !(url.hostname === 'huoying.qq.com' && url.pathname === '/') &&
          !(url.hostname === 'game.huoying.qq.com' && url.pathname === '/main.html' && url.href === entry) &&
          !(url.hostname === 'minigame.qq.com' && url.pathname === '/plat/social_hall/app_frame/' &&
            url.searchParams.get('appid') === '10190')) return;

      function fill(page, login, qq, password) {
        if (window.location.href !== page) return;
        function visit(frame) {
          try {
            const loc = frame.location;
            if (loc.protocol === 'https:' && !loc.port && !loc.username && !loc.password && login.test(loc.hostname)) {
              const user = frame.document.querySelector('input#u, input[name="u"], input#qq_num');
              const pass = frame.document.querySelector('input[type="password"]');
              const ready = input => input && !input.disabled && !input.readOnly && input.offsetParent !== null;
              if (ready(user) && ready(pass)) {
                if (pass.value || (user.value && user.value !== qq)) return true;
                const write = (field, value) => {
                  Object.getOwnPropertyDescriptor(frame.HTMLInputElement.prototype, 'value').set.call(field, value);
                  for (const name of ['input', 'change']) field.dispatchEvent(new frame.Event(name, { bubbles:true }));
                };
                if (!user.value) write(user, qq);
                if (user.value === qq && !pass.value && pass.isConnected && user.isConnected) write(pass, password);
                return true;
              }
            }
            for (let i = 0; i < frame.frames.length; i++) if (visit(frame.frames[i])) return true;
          } catch { /* Frame navigated or is inaccessible. */ }
          return false;
        }
        return visit(window);
      }
      const args = [JSON.stringify(url.href),loginHost.toString(),JSON.stringify(account.qq),JSON.stringify(account.qqPwd)];
      try {
        return await webview.executeJavaScript('(' + fill.toString() + ')(' + args.join(',') + ')');
      } catch { return false; }
    }

    const recoveryBar=document.getElementById('recoveryBar');
    const activeTab=()=>tabs.find(tab=>tab.id===activeTabId);
    const roleLoadBar = document.getElementById('role-load-bar');
    const reentryBar = document.getElementById('reentry-bar');
    const loginSafetyBar = document.getElementById('login-safety-bar');
    document.getElementById('login-safety-close').onclick = () => {
      const tab = activeTab();
      if (!tab || loginSafetyBar.hidden) return;
      tab._loginNoticeDismissed = true;
      renderLoginBars();
    };
    function renderLoginBars() {
      const tab = activeTab();
      const card = tab?._reentryCard && accounts.find(item => item.id === tab._reentryCard);
      const canPrompt = tab && !tab._authenticated && !tab._revoked && !tab._loadError && !tab.recovery?.state;
      const showReentry = !!(canPrompt && card && tab._pendingConfirmation && tab._lastConfirmed &&
        window.EasyAccountCards.qq(tab._lastConfirmed.qq) === window.EasyAccountCards.qq(card.qq) &&
        tab._lastConfirmed.zoneId === card.zoneId);
      if (showReentry) reentryBar.querySelector('span').textContent = '已返回登录页，是否重新进入 ' + card.zoneId + ' 区？';
      // 记住登录时会跳过选择页。扫码提醒与重进提示共用一行，避免重复占用游戏区域。
      const showLoad = !!(canPrompt && tab._stalledLoad && tab._webview && tab._officialEntry && !showReentry);
      if (showLoad) roleLoadBar.querySelector('span').textContent = tab._stalledLoad.resourceError
        ? '游戏资源加载出错。网络恢复后可刷新一次，仍卡住可从官网重进。'
        : '角色还没加载出来。刷新后仍卡住，可从官网重进，可能需要验证。';
      const showSafety = !!(canPrompt && tab._webview && !tab._chooseLogin && !showReentry && !showLoad && !tab._loginNoticeDismissed);
      if (roleLoadBar.hidden === showLoad || reentryBar.hidden === showReentry || loginSafetyBar.hidden === showSafety) {
        roleLoadBar.hidden = !showLoad;
        reentryBar.hidden = !showReentry;
        loginSafetyBar.hidden = !showSafety;
        syncGuestResize();
      }
    }
    function requestReentry(cardId) {
      const tab = activeTab();
      const card = accounts.find(item => item.id === cardId);
      const reentryGuest = guestIdFor(tab);
      if (!card || !reentryGuest || !tab._pendingConfirmation || tab._revoked || tab._authenticated ||
          tab._returnCard !== cardId || !tab._lastConfirmed || window.EasyAccountCards.qq(tab._lastConfirmed.qq) !== window.EasyAccountCards.qq(card.qq) || tab._lastConfirmed.zoneId !== card.zoneId) return;
      let existing = tabs.find(item => item._reentrySource === tab.id && !item._revoked);
      if (existing?._loadError && !existing._webview && !existing._preparing) {
        removeTab(existing.id);
        if (!tabs.includes(existing)) existing = null;
      }
      if (!existing && tabs.length >= 9) { window.alert('最多允许九个游戏标签页，请先关闭多余标签'); return; }
      tab._reentryCard = null;
      renderLoginBars();
      if (existing) {
        switchTab(existing.id);
        if (existing._loadError && existing._webview) {
          existing.recovery?.refresh();
        }
      } else {
        const next = addTab(accountTabName(card), card, { reentryGuest });
        if (next) next._reentrySource = tab.id;
      }
      setSidebar(null);
    }
    document.getElementById('reentry-now').onclick = () => requestReentry(activeTab()?._reentryCard);
    document.getElementById('reentry-later').onclick = () => {
      const tab = activeTab();
      if (tab) tab._reentryCard = null;
      renderLoginBars();
    };
    document.getElementById('role-load-wait').onclick = () => {
      const tab = activeTab();
      if (!tab || roleLoadBar.hidden) return;
      tab._stalledLoad = null;
      renderLoginBars();
    };
    document.getElementById('role-load-open').onclick = async () => {
      const tab = activeTab(), id = guestIdFor(tab);
      if (!id || roleLoadBar.hidden || !tab._stalledLoad || tab._authenticated || tab._revoked ||
          tab._refreshPending || tab._loadError || tab.recovery?.state) return;
      if (navigator.onLine === false) {
        showReminder(id,'当前网络已断开，恢复后再试。已保留原页面。');
        return;
      }
      const {serial} = tab._stalledLoad;
      tab._stalledLoad = null;
      renderLoginBars();
      try {
        const status = await ipcRenderer.invoke('open-official-login',id,tab._officialEntry,undefined,serial);
        if (status === 'changed' && tabs.includes(tab) && !tab._authenticated)
          showReminder(id,'页面状态已变化，已保留当前页面。');
      } catch {
        if (tabs.includes(tab) && !tab._revoked && !tab._authenticated && !tab._loadError)
          showReminder(id,'官方入口打开失败。网络恢复后，可从「…」重新打开官方登录页。');
      }
    };
    ipcRenderer.on('role-load-notice', (_event, id, step, offer) => {
      const tab = tabs.find(item => guestIdFor(item) === id);
      if (!tab) return;
      if (step === 'player' || step === 'timeout') {
        tab._stalledLoad = null;
        renderLoginBars();
        if (step === 'player') return;
      }
      if (tab._revoked || tab._authenticated || tab._loadError) return;
      if (offer && Number.isSafeInteger(offer.serial) && tab._officialEntry) {
        tab._stalledLoad = offer;
        renderLoginBars();
        return;
      }
      const messages = {
        loadSlow:'角色加载较慢，仍在检测。请检查网络，先别连续刷新。',
        loadTimeout:'角色还没加载完成。网络恢复后可在原标签刷新一次，无需清除登录。',
        timeout:'角色已加载，身份尚未确认。请查看官方登录提示。'
      };
      showReminder(id, messages[step]);
    });
    ipcRenderer.on('reentry-offer', (_event, id, cardId) => {
      const tab = tabs.find(item => guestIdFor(item) === id);
      if (!tab) return;
      tab._returnCard = cardId;
      tab._reentryCard = cardId;
      if (openSidebar === 'accounts') renderAccountSidebar();
      if (cardId && !accounts.some(item => item.id === cardId)) window.gameAPI.getAccounts();
      renderLoginBars();
    });
    ipcRenderer.on('reentry-complete', (_event, oldId, newId) => {
      const old = tabs.find(item => guestIdFor(item) === oldId);
      const next = tabs.find(item => guestIdFor(item) === newId);
      if (!old?._revoked || old._authenticated || old._pendingConfirmation ||
          !next?._authenticated || next._revoked || next._reentrySource !== old.id) return;
      if (activeTab() === old) switchTab(next.id);
      removeTab(old.id, true);
    });
    function renderRecovery(){
      renderLoginBars();
      const state=activeTab()?.recovery?.state;
      recoveryBar.hidden=!state;
      recoveryBar.firstElementChild.textContent=state?.text || '';
      recoveryBar.children[2].textContent=state?.scheduled?'取消自动重载':'收起';
    }
    recoveryBar.children[1].onclick=()=>activeTab()?.recovery?.refresh();
    recoveryBar.children[2].onclick=()=>activeTab()?.recovery?.cancel();
    recoveryBar.children[3].onclick=()=>removeTab(activeTabId);
    ipcRenderer.on('guest-crash',(_event,id,kind)=>{
      const tab=tabs.find(item=>guestIdFor(item)===id);
      if (tab) tab._stalledLoad = null;
      tab?.recovery?.crash(kind);
    });
    const loginChoice = document.getElementById('login-choice');
    loginChoice.addEventListener('click', event => {
      const mode = event.target.closest('button')?.dataset.mode;
      const tab = tabs.find(t => t.id === activeTabId);
      if (!mode || !tab?._chooseLogin) return;
      tab._chooseLogin = false;
      createWebview(tab, mode);
    });
    function renderGameLoadError() {
      renderRecovery();
      const tab = tabs.find(t => t.id === activeTabId);
      loginChoice.hidden = !tab?._chooseLogin;
      const legacy = document.getElementById('login-legacy');
      const same = document.getElementById('login-same-qq');
      legacy.hidden = !tab?._verifyLegacy;
      same.hidden = !tab?._sameAccountZone;
      same.querySelector('strong').textContent = same.hidden ? '' : '使用同一 QQ 换区（来自 ' + tab._sameAccountZone + ' 区）';
      const zone = tab?._account?.zoneName || (tab?._account?.zoneId ? tab._account.zoneId + ' 区' : '');
      const loginZone = document.getElementById('login-zone');
      const reason = legacy.hidden && same.hidden && tab?._account?.originalLoginStored && tab._account.originalLoginReason;
      loginZone.hidden = !zone && !reason;
      const fresh = !legacy.hidden && tab?._account?.chooseFreshLogin;
      if (fresh) loginZone.hidden = false;
      loginZone.textContent = (fresh ? '旧记录身份无法确认。可先验证旧版登录。若反复要求扫码，在个人电脑上选「记住此设备」，确认同一角色后替换旧绑定。' : reason ? reason + '。旧记录仍保留，无需点「忘记登录」。' : '') +
        (zone ? '请在官方页面登录并选择 ' + zone + '。' : '');
      const message = tab?._loadError;
      gameLoadError.textContent = message || '';
      gameLoadError.hidden = !message;
    }

    function setGameLoadError(tab, message) {
      clearTimeout(tab._loadTimer);
      const changed = !!tab._loadError !== !!message;
      tab._loadError = message;
      if (changed && openSidebar === 'accounts') renderAccountSidebar();
      if (tab.id === activeTabId) renderGameLoadError();
    }

    function watchGameLoad(tab) {
      setGameLoadError(tab, '');
      tab._loadTimer = setTimeout(() => {
        setGameLoadError(tab, tab._webview ? '等待游戏入口响应超时，请尝试刷新。' : '等待启动器准备游戏入口超时，请关闭此标签后重试。');
      }, 20000);
    }

    // 创建 webview
    async function createWebview(tab, mode) {
      watchGameLoad(tab);
      const pending = tab._pendingAccount;
      let plan;
      tab._preparing=true;
      try {
        // Only the explicit “验证并进入” action may skip the second choice.
        // Batch, startup and zone-switch tabs never opt in on the user's behalf.
        const verify = mode === 'resume-local' && pending?.canVerifyLegacy && !pending.targetZone;
        plan = await window.gameAPI.prepareAccount(tab.id, pending?.id, pending?.targetZone, verify ? undefined : mode);
        if (verify && !pending.chooseFreshLogin && plan?.chooseLogin && plan.verifyLegacy && !plan.sameAccountZone && tabs.includes(tab)) {
          plan = await window.gameAPI.prepareAccount(tab.id, pending.id, undefined, 'verify-legacy');
        }
      }
      catch (error) {
        if (tabs.includes(tab)) {
          setGameLoadError(tab, error.message.replace(/^Error invoking remote method '[^']+': Error: /, ''));
          return;
        }
      }
      finally {tab._preparing=false;}
      if (!tabs.includes(tab)) { ipcRenderer.send('cancel-account-tab', tab.id); return; }
      if (!plan) { setGameLoadError(tab, '无法准备游戏入口，请关闭此标签后重试。'); return; }
      if (plan.chooseLogin) {
        tab._chooseLogin = true;
        tab._verifyLegacy = plan.verifyLegacy;
        tab._sameAccountZone = plan.sameAccountZone;
        if (openSidebar === 'accounts') renderAccountSidebar();
        setGameLoadError(tab, '');
        return;
      }
      tab._officialEntry = plan.entry;
      tab._officialOnly = !!plan.officialOnly;
      tab._legacyPasswordFill = plan.legacyPasswordFill === true;
      if (tab._legacyPasswordFill) tab._legacyEntry = plan.url;
      tab._pendingConfirmation=plan.partition.startsWith('persist:');
      const webview = document.createElement('webview');
      webview.setAttribute('plugins', '');
      // 不设置 allowpopups，阻止 window.open 弹窗
      webview.setAttribute('partition', plan.partition);
      // nativeWindowOpen=no 阻止原生窗口打开
      webview.setAttribute('webpreferences', 'allowRunningInsecureContent=yes,webSecurity=no,nativeWindowOpen=no,backgroundThrottling=no');
      webview.src = plan.url;
      webview.dataset.tabId = tab.id;

      if (tab.id !== activeTabId) {
        webview.classList.add('hidden');
      }

      // 阻止新窗口/弹窗，在当前 webview 中打开
      webview.addEventListener('new-window', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.url) {
          webview.loadURL(e.url);
        }
        return false;
      });

      // 阻止页面内导航打开新窗口
      webview.addEventListener('will-navigate', (e) => {
        // 正常导航，不处理
      });

      webview.addEventListener('did-navigate', (e) => {
        if (!/^https?:\/\//i.test(e.url)) return;
        if (e.httpResponseCode >= 400) {
          setGameLoadError(tab, `游戏入口返回 HTTP ${e.httpResponseCode}，可以尝试刷新。`);
        } else setGameLoadError(tab, '');
        tryPendingInject(tab);
      });

      webview.addEventListener('did-navigate-in-page', () => {
        tryPendingInject(tab);
      });

      // QQ游戏大厅入口把游戏放在 iframe 里，iframe 导航时也要重新注入原生尺寸适配
      webview.addEventListener('did-frame-navigate', () => {
        tab._appliedZoom = null; syncGuestResize();
      });
      webview.addEventListener('dom-ready', () => {
        tab._appliedZoom = null;
        applyViewportZoom();
        syncGuestResize();
        syncSpeedDisplay();
        syncTabMute(tab);
        setTabThrottle(tab, !isWindowActive || tab.id !== activeTabId);
      });

      webview.addEventListener('did-stop-loading', () => {
        tab._loadSerial=(tab._loadSerial||0)+1;
        clearTimeout(tab._loadTimer);
        tab._entranceReady=true;
        tryPendingInject(tab);
        // Navigation can reset guest zoom; synchronize the viewport after loading.
        syncGuestResize();
        clearTimeout(tab._viewportLoadTimer);
        if (renderTarget().zoom > 1) {
          // The Flash container (also inside cross-origin frames) can finish layout after navigation.
          tab._viewportLoadTimer = setTimeout(() => {
            if (tab.id === activeTabId && tab._webview === webview && renderTarget().zoom > 1) syncGuestResize(true);
          }, 1200);
        }
      });

      webview.addEventListener('did-start-loading', () => {
        if(tab.id===activeTabId)setTabThrottle(tab,!isWindowActive);
        tab._entranceReady=false;
        clearTimeout(tab._viewportLoadTimer);
        syncTabMute(tab);
      });

      tab.recovery=window.createCrashRecovery({
        valid:()=>tabs.includes(tab) && tab._webview===webview && !tab._revoked,
        render:renderRecovery,
        online:()=>navigator.onLine!==false,
        warnOffline:text=>showReminder(guestIdFor(tab),text),
        canAuto:()=>!webview.isCrashed() && !webview.getURL().startsWith('https://minigame.qq.com/'),
        reload:manual=>{
          if(manual && !webview.isCrashed()){
            if(tab.id!==activeTabId || tab._refreshPending)return;
            setTabThrottle(tab,false);
            tab._refreshPending=true;
            const started=tab._loadSerial;
            ipcRenderer.invoke('refresh-game',guestIdFor(tab)).then(result=>{
              if(!tabs.includes(tab)||tab._webview!==webview||tab._revoked)return;
              if(result!=='loading'&&tab._loadSerial!==started)return;
              if(result==='frame'||result==='outer')watchGameLoad(tab);
              else if(result==='loading')showReminder(guestIdFor(tab),'刚刚已刷新，请等待角色加载。若进度不动，距上次刷新 10 秒后可重试。');
              else if(result==='uncertain')tab.recovery.notice('未确认内页已刷新。请检查游戏画面，必要时再试。');
              else if(result==='cancel')tab.recovery.notice('页面已变化，请重新选择标签后再试。');
            }).catch(()=>{
              if(tabs.includes(tab)&&tab._webview===webview)setGameLoadError(tab,'刷新失败，请稍后重试。');
            }).finally(()=>{tab._refreshPending=false;});
            return;
          }
          watchGameLoad(tab);
          webview.reload();
        }
      });
      webview.addEventListener('did-start-navigation',event=>{
        if(event.isMainFrame && !event.isInPlace && plan.partition.startsWith('persist:'))tab._pendingConfirmation=true;
        if(event.isMainFrame && !event.isInPlace){
          tab._closeEscortWatch?.();
          tab._stalledLoad=null;
          tab.recovery.cancel();
        }
      });

      // 处理页面加载失败
      webview.addEventListener('did-fail-load', (e) => {
        if (e.isMainFrame && e.errorCode !== -3) {
          setGameLoadError(tab, e.errorCode === -105 ?
            '游戏入口域名解析失败（-105）。请检查网络后在原标签刷新，无需清除登录。' :
            `游戏入口加载失败（${e.errorDescription} ${e.errorCode}），可以尝试刷新。`);
        }
      });

      tab._webview = webview;
      container.appendChild(webview);
      if (tab.id === activeTabId) {
        btnRefresh.disabled = false;
        renderLoginBars();
      }
    }

    // 添加标签
    function addTab(name, account, mode) {
      if (!currentGame) return;
      tabCounter++;
      const tab = {
        id: 'tab-' + Date.now() + '-' + tabCounter,
        index: tabs.length + 1,
        name: name || '窗口' + (tabs.length + 1),
        _webview: null,
        _entranceReady: false,
        _pendingAccount: account || null,
        _account: account || null,
        _injectTimer: null
      };

      tabs.push(tab);
      if (openSidebar === 'accounts') renderAccountSidebar();
      createWebview(tab, mode);
      switchTab(tab.id);
      renderTabs();

      window.gameAPI.debugLog('info', 'launcher', '启动: ' + tab.name);
      return tab;
    }

    // 移除标签
    async function removeTab(tabId, replaced = false) {
      const tab = tabs.find(t => t.id === tabId);
      if (!tab) return;
      // A verified replacement can retire its revoked predecessor. Empty
      // login pickers likewise have no game that could be disconnected.
      const retired = replaced && tab._revoked && !tab._authenticated && !tab._pendingConfirmation;
      if (tab._pendingConfirmation || (tab._webview && !retired)) {
        if (tab._confirmingClose) return;
        const page = tab._webview, index = tab.index, guest = guestIdFor(tab);
        const state = () => tab._pendingConfirmation ? (tab._officialOnly ? 'official' : 'pending') : 'game';
        const warning = state(), name = tab.name;
        const kept = text => {
          const id = guestIdFor(tab);
          if (id != null && tabs.includes(tab)) showReminder(id, text);
        };
        tab._confirmingClose = true;
        try {
          const confirmed = await ipcRenderer.invoke('confirm-close-tab', index, warning, name, guest);
          if (confirmed === false) return;
          if (confirmed !== true) return kept('无法显示关闭确认，已保留当前页面。请重试。');
          if (tab._webview !== page || guestIdFor(tab) !== guest || tab.index !== index ||
              state() !== warning || tab.name !== name || !tabs.includes(tab)) {
            return kept('标签或页面已变化，已保留当前页面。请重试。');
          }
        } catch {
          return kept('关闭确认失败，已保留当前页面。请重试。');
        } finally { tab._confirmingClose = false; }
      }
      const idx = tabs.indexOf(tab);
      if (idx === -1) return;
      tab._closeEscortWatch?.();
      clearActivityReminders(guestIdFor(tab));
      tab.recovery?.dispose();
      clearTimeout(tab._loadTimer);
      clearTimeout(tab._viewportLoadTimer);

      // 清理定时器
      if (tab._injectTimer) {
        clearInterval(tab._injectTimer);
        tab._injectTimer = null;
      }

      ipcRenderer.send('cancel-account-tab', tab.id);

      // 移除 webview：先显式停掉并清监听，促使 guest 与 Flash 插件进程及时回收
      if (tab._webview) {
        shopPanel.forget(guestIdFor(tab));
        try { tab._webview.stop(); } catch (e) {}
        try { tab._webview.removeAllListeners(); } catch (e) {}
        // Detach without starting another navigation during teardown.
        if (tab._webview.parentNode) {
          tab._webview.parentNode.removeChild(tab._webview);
        }
        tab._webview = null;
      }

      tabs.splice(idx, 1);
      if (openSidebar === 'accounts') renderAccountSidebar();

      // 关闭最后一个标签后回到空白页，不再创建游戏进程。
      if (tabs.length === 0) {
        activeTabId = null;
        shopPanel.refresh();
        refreshMapPlayers();
        syncSpeedDisplay();
        renderTabs();
        window.gameAPI.debugLog('info', 'launcher', '关闭: ' + tab.name);
        return;
      }

      // 如果关闭的是当前标签，切换到前一个
      if (activeTabId === tabId) {
        const newIdx = Math.max(0, idx - 1);
        switchTab(tabs[newIdx].id);
      }

      // 重新编号
      tabs.forEach((t, i) => {
        t.index = i + 1;
      });

      renderTabs();
      window.gameAPI.debugLog('info', 'launcher', '关闭: ' + tab.name);
    }

    // 切换标签
    function switchTab(tabId) {
      if (activeTabId === tabId) return;
      window.EasyEscortWatch.dismiss();

      const prevTab = tabs.find(t => t.id === activeTabId);
      const nextTab = tabs.find(t => t.id === tabId);

      activeTabId = tabId;
      renderLoginBars();
      if (!fpsBadge.hidden) showFps(null);
      syncSpeedDisplay();

      // 使用 CSS 控制显示/隐藏，而非销毁
      if (prevTab && prevTab._webview) {
        prevTab._webview.classList.add('hidden');
        syncTabMute(prevTab);
        setTabThrottle(prevTab, true);
      }
      if (nextTab && nextTab._webview) {
        nextTab._webview.classList.remove('hidden');
        syncTabMute(nextTab);
        setTabThrottle(nextTab, false);  // 新标签全速
      }
      shopPanel.refresh();

      refreshMapPlayers();
      renderTabs();
      syncGuestResize();
      if (openSidebar === 'accounts') renderAccountSidebar();
    }

    // 渲染标签（侧边栏 + 顶部任务栏）
    function renderTabs() {
      renderGameLoadError();
      document.getElementById('empty-game').hidden = tabs.length > 0;
      tabSidebarList.innerHTML = '';
      tabsList.querySelectorAll('.tab').forEach(tabEl => tabEl.remove());
      const topTabs = document.createDocumentFragment();

      tabs.forEach(tab => {
        const item = document.createElement('div');
        item.className = 'tab-sidebar-item' + (tab.id === activeTabId ? ' active' : '');
        item.dataset.tab = tab.index;
        item.dataset.tabId = tab.id;
        item.innerHTML = '<span class="tab-sidebar-name">' + escapeHtml(tab.name) + '</span><span class="tab-sidebar-close" data-tab="' + tab.index + '">×</span>';
        bindTabDrag(item, tab);
        tabSidebarList.appendChild(item);

        const tabEl = document.createElement('div');
        tabEl.className = 'tab' + (tab.id === activeTabId ? ' active' : '');
        tabEl.dataset.tab = tab.index;
        tabEl.dataset.tabId = tab.id;
        tabEl.title = tab.name;
        tabEl.innerHTML = '<span>' + escapeHtml(tab.name) + '</span><span class="tab-close" data-tab="' + tab.index + '">×</span>';
        bindTabDrag(tabEl, tab);
        topTabs.appendChild(tabEl);
      });

      tabsList.insertBefore(topTabs, tabAddInline);
    }

    // 拖拽：同一栏内拖动 = 调整顺序（不拆窗口）
    let dropLineEl = null;
    function getDropLine() {
      if (!dropLineEl) {
        dropLineEl = document.createElement('div');
        dropLineEl.className = 'tab-drop-line';
        document.body.appendChild(dropLineEl);
      }
      return dropLineEl;
    }
    function hideDropLine() { if (dropLineEl) dropLineEl.style.display = 'none'; }

    // 计算插入位置时排除正在拖动的标签，否则第一项往下拖会被 `from < insertIndex` 抵消
    function getDragItems(listEl) {
      return Array.prototype.slice.call(listEl.children).filter(function (x) {
        return x.dataset && x.dataset.tabId && (!dragState || x.dataset.tabId !== dragState.tabId);
      });
    }

    function computeDropIndex(listEl, vertical, clientX, clientY) {
      const items = getDragItems(listEl);
      const rect = listEl.getBoundingClientRect();
      const pos = vertical ? clientY : clientX;
      let idx = items.length;
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        const mid = vertical ? (r.top + r.height / 2) : (r.left + r.width / 2);
        if (pos < mid) { idx = i; break; }
      }
      return { idx: idx, items: items, rect: rect };
    }

    function showDropLine(listEl, vertical, info) {
      const line = getDropLine();
      const items = info.items;
      const rect = info.rect;
      line.style.display = 'block';
      if (vertical) {
        // 侧边栏是竖排：画一条横线
        let y;
        if (!items.length) y = rect.top + 10;
        else if (info.idx <= 0) y = items[0].getBoundingClientRect().top - 2;
        else if (info.idx >= items.length) y = items[items.length - 1].getBoundingClientRect().bottom + 1;
        else y = (items[info.idx - 1].getBoundingClientRect().bottom + items[info.idx].getBoundingClientRect().top) / 2;
        line.style.left = (rect.left + 8) + 'px';
        line.style.top = (y - 1) + 'px';
        line.style.width = Math.max(40, rect.width - 16) + 'px';
        line.style.height = '3px';
      } else {
        // 顶栏是横排：画一条竖线（和 Chrome 一样）
        let x;
        if (!items.length) x = rect.left + 4;
        else if (info.idx <= 0) x = items[0].getBoundingClientRect().left - 2;
        else if (info.idx >= items.length) x = items[items.length - 1].getBoundingClientRect().right + 1;
        else x = (items[info.idx - 1].getBoundingClientRect().right + items[info.idx].getBoundingClientRect().left) / 2;
        const h = items.length ? items[0].getBoundingClientRect().height : rect.height;
        line.style.left = (x - 1) + 'px';
        line.style.top = (rect.top + (rect.height - h) / 2) + 'px';
        line.style.width = '3px';
        line.style.height = h + 'px';
      }
    }

    function bindTabDrag(el, tab) {
      el.draggable = true;
      el.addEventListener('dragstart', function (e) {
        const r = el.getBoundingClientRect();
        dragState = { tabId: tab.id, dropped: false, hidePending: true, over: null, preview: null, lastX: e.clientX, lastY: e.clientY, sourceEl: el, placeholder: null };
        dragState.prevActiveEls = Array.prototype.slice.call(document.querySelectorAll('.tab.active, .tab-sidebar-item.active')).filter(function (x) { return x !== el; });
        dragState.prevActiveEls.forEach(function (x) { x.classList.remove('active'); });
        if (!el.classList.contains('active')) { el.classList.add('active'); dragState.sourceActiveAdded = true; }
        try {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', tab.id);
          // 原生拖拽图设为透明，改用下面自己画的 ghost，才能把它限制在标签栏内
          const blank = document.createElement('img');
          blank.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
          blank.style.position = 'fixed';
          blank.style.left = '-10px';
          blank.style.top = '-10px';
          blank.style.width = '1px';
          blank.style.height = '1px';
          document.body.appendChild(blank);
          e.dataTransfer.setDragImage(blank, 0, 0);
          setTimeout(function () { if (blank.parentNode) blank.parentNode.removeChild(blank); }, 0);
        } catch (err) {}
        // 插入一个同尺寸占位块，再把原标签隐藏：拖动时其它标签会实时让位
        const cs = window.getComputedStyle(el);
        const ph = document.createElement('div');
        ph.className = 'tab-placeholder';
        ph.style.width = r.width + 'px';
        ph.style.height = r.height + 'px';
        ph.style.flex = '0 0 auto';
        ph.style.margin = cs.margin;
        ph.style.boxSizing = 'border-box';
        dragState.placeholder = ph;
        // 跟随鼠标的 ghost（只允许在标签栏矩形内移动）
        const ghost = el.cloneNode(true);
        ghost.classList.add('tab-drag-ghost');
        ghost.classList.add('active');
        ghost.classList.remove('hidden', 'dragging');
        ghost.style.width = r.width + 'px';
        ghost.style.height = r.height + 'px';
        ghost.style.left = r.left + 'px';
        ghost.style.top = r.top + 'px';
        ghost.style.boxSizing = 'border-box';
        ghost.style.margin = '0';
        document.body.appendChild(ghost);
        dragState.ghost = ghost;
        dragState.ghostW = r.width;
        dragState.ghostH = r.height;
        dragState.grabDX = e.clientX - r.left;
        dragState.grabDY = e.clientY - r.top;
        el.classList.add('dragging');
      });
      el.addEventListener('dragend', function (e) {
        el.classList.remove('dragging');
        cleanupDragPlaceholder();
        hideDropLine();
        const st = dragState;
        dragState = null;
        if (!st || st.dropped) return;
        // 偶尔 drop 事件没触发：只要最终位置还在标签栏里，就按最后预览的位置排序；栏外松手则不动
        if (st.over) {
          const r = st.over.rect;
          const fx = (e && typeof e.clientX === 'number') ? e.clientX : st.lastX;
          const fy = (e && typeof e.clientY === 'number') ? e.clientY : st.lastY;
          if (fx >= r.left && fx <= r.right && fy >= r.top && fy <= r.bottom) {
            reorderTab(st.tabId, (st.preview && st.preview.listEl === st.over.listEl) ? st.preview.idx : st.over.idx);
            if (activeTabId !== st.tabId) switchTab(st.tabId);
          }
        }

      });
    }

    function cleanupDragPlaceholder() {
      const st = dragState;
      if (!st) return;
      if (st.placeholder && st.placeholder.parentNode) st.placeholder.parentNode.removeChild(st.placeholder);
      if (st.sourceEl) st.sourceEl.style.display = '';
      st.placeholder = null;
      if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
      hideDragOverlay();
      st.ghost = null;
      if (st.sourceActiveAdded && st.sourceEl) st.sourceEl.classList.remove('active');
      if (st.prevActiveEls) st.prevActiveEls.forEach(function (x) { if (x && x.parentNode) x.classList.add('active'); });
    }

    let dragOverlayEl = null;
    function getDragOverlay() {
      if (!dragOverlayEl) {
        dragOverlayEl = document.createElement('div');
        dragOverlayEl.className = 'tab-drag-overlay';
        dragOverlayEl.addEventListener('dragover', onOverlayDragOver);
        dragOverlayEl.addEventListener('drop', onOverlayDrop);
        document.body.appendChild(dragOverlayEl);
      }
      return dragOverlayEl;
    }
    function showDragOverlay() { getDragOverlay().classList.add('active'); }
    function hideDragOverlay() { if (dragOverlayEl) dragOverlayEl.classList.remove('active'); }

    function updateDragAt(listEl, vertical, clientX, clientY) {
      if (!dragState) return;
      if (dragState.hidePending) {
        dragState.hidePending = false;
        const src = dragState.sourceEl;
        const ph = dragState.placeholder;
        if (src && ph && src.parentNode) {
          src.parentNode.insertBefore(ph, src);
          src.style.display = 'none';
        }
      }
      // ghost 只夹在源标签栏内，鼠标跑到游戏画面时它停在边缘
      if (dragState.ghost) {
        const src = dragState.sourceEl;
        const lr = (src && src.parentNode ? src.parentNode : listEl).getBoundingClientRect();
        let left = clientX - dragState.grabDX;
        let top = clientY - dragState.grabDY;
        left = Math.max(lr.left, Math.min(left, lr.right - dragState.ghostW));
        top = Math.max(lr.top, Math.min(top, lr.bottom - dragState.ghostH));
        dragState.ghost.style.left = left + 'px';
        dragState.ghost.style.top = top + 'px';
      }
      // 鼠标在栏外时 computeDropIndex 会自然夹到第一/最后，拖动不会中断
      const info = computeDropIndex(listEl, vertical, clientX, clientY);
      dragState.lastX = clientX;
      dragState.lastY = clientY;
      dragState.over = { listEl: listEl, vertical: vertical, idx: info.idx, rect: info.rect };
      if (dragState.placeholder && dragState.placeholder.parentNode === listEl) {
        listEl.insertBefore(dragState.placeholder, info.items[info.idx] || (vertical ? null : tabAddInline));
        dragState.preview = { listEl: listEl, idx: info.idx };
        hideDropLine();
      } else {
        showDropLine(listEl, vertical, info);
      }
    }

    function finishDrag() {
      if (!dragState) return;
      const st = dragState;
      st.dropped = true;
      const idx = st.preview ? st.preview.idx : (st.over ? st.over.idx : 0);
      cleanupDragPlaceholder();
      hideDropLine();
      hideDragOverlay();
      reorderTab(st.tabId, idx);
      if (activeTabId !== st.tabId) switchTab(st.tabId);
    }

    function onOverlayDragOver(e) {
      if (!dragState) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
      const src = dragState.sourceEl;
      if (!src || !src.parentNode) return;
      const listEl = src.parentNode;
      updateDragAt(listEl, listEl === tabSidebarList, e.clientX, e.clientY);
    }

    function onOverlayDrop(e) {
      if (!dragState) return;
      e.preventDefault();
      finishDrag();
    }

    function bindDropZone(listEl, vertical) {
      listEl.addEventListener('dragover', function (e) {
        if (!dragState) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
        // 第一次进入列表后，用全屏透明遮罩接管拖拽：鼠标移到游戏画面上也能继续跟踪
        showDragOverlay();
        updateDragAt(listEl, vertical, e.clientX, e.clientY);
      });
      listEl.addEventListener('drop', function (e) {
        if (!dragState) return;
        e.preventDefault();
        finishDrag();
      });
    }

    function reorderTab(tabId, insertIndex) {
      const from = tabs.findIndex(function (t) { return t.id === tabId; });
      if (from < 0) return;
      const moved = tabs.splice(from, 1)[0];
      // insertIndex 已经是「排除被拖动项之后」的位置，直接插入即可
      const idx = Math.max(0, Math.min(tabs.length, insertIndex));
      tabs.splice(idx, 0, moved);
      tabs.forEach(function (t, i) { t.index = i + 1; });
      renderTabs();
    }

    bindDropZone(tabSidebarList, true);
    bindDropZone(tabsList, false);

    function setTabDisplayMode(mode) {
      tabDisplayMode = mode === 'sidebar' ? 'sidebar' : 'taskbar';
      mode = tabDisplayMode;
      const isTaskbar = (mode === 'taskbar');
      tabsContainer.style.display = isTaskbar ? 'flex' : 'none';
      if (openSidebar === 'tabs') setSidebar(null);
      btnTabSidebar.style.display = isTaskbar ? 'none' : '';
      if (miTabMode) miTabMode.textContent = '标签栏：' + (isTaskbar ? '顶栏' : '侧栏');
    }
    ipcRenderer.on('tab-display-mode-update', (_event, mode) => setTabDisplayMode(mode));

    // 账号侧边栏
    function accountTabName(account) {
      const alias = account.windowName?.trim();
      if (alias) return alias;
      const prefix = account.qq.slice(0, 4);
      return account.zoneId ? prefix + '-' + account.zoneId + '区' : prefix;
    }
    const accountListElement = document.getElementById('account-sidebar-list');
    const accountSearch = document.getElementById('accountSearch');
    const progress=document.getElementById('launchProgress');
    const [pauseBatch,cancelBatch]=progress.querySelectorAll('button');
    const batch=window.createLaunchBatch({
      lookup:(id,group)=>ipcRenderer.invoke('batch-card',id,group),
      loading:()=>tabs.filter(t=>!t._entranceReady && !t._chooseLogin && (!!t._webview || !t._loadError || !!t._preparing)).length,
      open:card=>{
        if(window.EasyAccountCards.findTab(tabs,card))return false;
        return addTab(accountTabName(card),card);
      },
      render:state=>{
        progress.hidden=!state;
        if(!state)return;
        progress.firstElementChild.textContent=(state.failed?'查询失败，继续可重试。':state.blocked?'入口加载超过 30 秒，检查或关闭卡住的标签后点继续。':'')+'已开 '+state.opened+' · 跳过 '+state.skipped+' · 等待 '+state.remaining+(state.pending?'。其中 '+state.pending+' 个待验证，确认角色后请单独启动。':'');
        pauseBatch.hidden=!state.remaining;
        pauseBatch.textContent=state.paused?'继续':'暂停';
        cancelBatch.textContent=state.remaining?'取消剩余':'收起';
      }
    });
    pauseBatch.onclick=batch.pause;
    cancelBatch.onclick=batch.cancel;
    window.addEventListener('pagehide',batch.cancel);
    const batchButton = document.getElementById('accountBatch');
    const targets = document.getElementById('accountTargets');
    let selectedCards = null;
    function renderAccountSidebar() {
      const search = accountSearch.value.trim();
      if (selectedCards) {
        for (const id of selectedCards) if (!accounts.some(a => a.id === id)) selectedCards.delete(id);
      }
      const focusedCard = document.activeElement?.dataset?.choose;
      window.EasyAccountCards.renderGroups(accountListElement, accountGroups, accounts, accountGroupCollapseOverrides,
        { tabs, search, selected:selectedCards, active:activeTab() });
      if (focusedCard) {
        const inputs = accountListElement.querySelectorAll('input[data-choose]');
        Array.from(inputs).find(input => input.dataset.choose === focusedCard)?.focus({preventScroll:true});
      }
      document.getElementById('accountLaunchAll').disabled = !accounts.length || !!search || !!selectedCards;
      batchButton.textContent = selectedCards ? '取消选择' : '批量移动';
      targets.hidden = !selectedCards;
      targets.replaceChildren();
      if (!selectedCards) return;
      targets.textContent = '已选 ' + selectedCards.size + ' 个角色，移动到';
      for (const group of accountGroups) {
        const button = document.createElement('button');
        button.textContent = group.name;
        button.className = 'account-sidebar-btn';
        button.disabled = !selectedCards.size;
        button.onclick = async () => {
          const selection = selectedCards;
          const ids = [...selection];
          if (!window.confirm('将所选 ' + ids.length + ' 个角色移至「' + group.name + '」？')) return;
          try {
            await ipcRenderer.invoke('update-account-group','moveMany',{ids,groupId:group.id});
            if (selectedCards === selection) {
              selectedCards = null;
              accountGroupCollapseOverrides.set(group.id,false);
            }
            window.gameAPI.getAccounts();
          } catch (error) { accountGroupFailure(error); }
        };
        targets.appendChild(button);
      }
    }
    accountSearch.oninput = renderAccountSidebar;
    batchButton.onclick = () => { selectedCards = selectedCards ? null : new Set(); renderAccountSidebar(); };
    accountListElement.addEventListener('change', event => {
      const id = event.target.dataset.choose;
      if (!id || !selectedCards) return;
      selectedCards = new Set(selectedCards);
      if (event.target.checked) selectedCards.add(id);
      else selectedCards.delete(id);
      renderAccountSidebar();
    });
    accountListElement.addEventListener('dragstart', event => {
      const group = event.target.closest('.account-group');
      if (selectedCards || accountSearch.value.trim() || (event.target.closest('.account-sidebar-item') &&
          accounts.some(a => a.groupId === group?.dataset.groupId && a.pinned))) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    function accountGroupFailure(error) {
      window.alert(error.message || '分组操作失败，请重试');
      window.gameAPI.getAccounts();
    }
    window.EasyAccountCards.bindDrag(accountListElement, {
      selector: '.account-sidebar-item', key: el => el.dataset.accountId,
      scope: el => el.closest('.account-group'),
      order: group => accounts.filter(card => card.groupId === group.dataset.groupId).map(card => card.id),
      save: (group, ids) => ipcRenderer.invoke('reorder-account-group-cards', group.dataset.groupId, ids).catch(accountGroupFailure)
    });
    window.EasyAccountCards.bindDrag(accountListElement, {
      selector: '.account-group-header', key: el => el.dataset.sortId,
      scope: () => accountListElement, order: () => accountGroups.map(group => group.id),
      save: (_list, ids) => ipcRenderer.invoke('update-account-group', 'reorder', { ids }).catch(accountGroupFailure)
    });
    accountListElement.addEventListener('click', event => {
      const pin = event.target.closest('[data-pin]');
      if (pin) {
        ipcRenderer.invoke('update-account-group','pin',{accountId:pin.dataset.pin,pinned:pin.getAttribute('aria-pressed') !== 'true'})
          .catch(accountGroupFailure);
        return;
      }
      const launch = event.target.closest('[data-launch-group]');
      if (launch) window.gameAPI.launchAllAccounts(launch.dataset.launchGroup);
      const toggle = event.target.closest('[data-toggle-group]');
      if (!toggle) return;
      const groupId = toggle.dataset.toggleGroup;
      const closed = toggle.getAttribute('aria-expanded') === 'true';
      if (!accountSearch.value.trim()) accountGroupCollapseOverrides.set(groupId, closed);
      toggle.setAttribute('aria-expanded', String(!closed));
      document.getElementById(toggle.getAttribute('aria-controls')).hidden = closed;
    });
    accountListElement.addEventListener('contextmenu', async event => {
      const card = event.target.closest('.account-sidebar-item');
      const header = event.target.closest('.account-group-header');
      event.preventDefault();
      const accountId = card?.dataset.accountId;
      try {
        const choice = await ipcRenderer.invoke('account-context-menu', card ? 'card' : header ? 'group' : 'blank', accountId || header?.dataset.sortId);
        if (!choice) return;
        const { action, groupId } = choice;
        if (action === 'create' || action === 'rename') showGroupNameModal(action, groupId);
        else if (action === 'other-zone') showOtherZoneModal(accountId);
        else await ipcRenderer.invoke('update-account-group', action, { groupId, accountId });
      } catch (error) { accountGroupFailure(error); }
    });

    function showOtherZoneModal(accountId) {
      const account = accounts.find(card => card.id === accountId);
      if (!account) return;
      const modal = document.createElement('div');
      modal.className = 'add-account-modal';
      modal.innerHTML = `<form class="add-account-box" aria-label="进入其他区服">
        <h3>进入其他区服</h3>
        <p class="account-zone-owner"></p>
        <label class="account-zone-field">大区<select name="category">
          <option value="standard">不删档</option><option value="public">公测</option><option value="alliance">联盟</option>
        </select></label>
        <label class="account-zone-field">区号<input name="number" inputmode="numeric" pattern="[1-9][0-9]{0,7}" maxlength="8" required></label>
        <p class="account-group-error" role="alert" hidden></p>
        <div class="add-account-actions"><button type="button" class="btn-cancel">取消</button><button class="btn-confirm">进入</button></div>
      </form>`;
      modal.querySelector('.account-zone-owner').textContent = 'QQ ' + account.qq;
      const form = modal.querySelector('form');
      const { category, number } = form.elements;
      const submit = form.querySelector('.btn-confirm');
      const message = form.querySelector('[role="alert"]');
      const close = () => { modal.remove(); window.gameAPI.showModal(false); };
      form.querySelector('.btn-cancel').onclick = close;
      modal.onclick = event => { if (event.target === modal) close(); };
      modal.onkeydown = event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
      form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        const targetZone = { category: category.value, number: number.value };
        submit.disabled = true;
        message.hidden = true;
        try {
          const destination = await ipcRenderer.invoke('resolve-account-zone', accountId, targetZone);
          if (!modal.isConnected) return;
          if (destination.pending) throw Error('该角色正在重新登录，请确认角色后重试');
          const existing = window.EasyAccountCards.findTab(tabs,destination);
          if (existing) await checkAccountSwitch(destination,existing);
          if (!modal.isConnected) return;
          close();
          if (existing) switchTab(existing.id);
          else addTab(accountTabName(destination), { ...destination, targetZone });
        } catch (error) {
          if (!modal.isConnected) return;
          message.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
          message.hidden = false;
          submit.disabled = false;
          number.focus();
        }
      };
      window.gameAPI.showModal(true);
      document.body.appendChild(modal);
      category.focus();
    }

    function showWeeklyPower(card) {
      const sample = window.EasyWeeklyPower.current(card?.weeklyPower);
      if (!sample) return;
      const message = (card.zoneName || card.zoneId + '区') + ' · 每周战力记录\n' +
        '本周最高 ' + (sample.peak || '未记录') + '，上周最高 ' + (sample.previous || '未记录') +
        '\n清除这两周的记录？开启自动记录时会继续采样。';
      if (window.confirm(message)) {
        ipcRenderer.invoke('clear-weekly-power', card.id, card.zoneId, sample.week)
          .catch(error => window.alert(error.message || '清除失败'));
      }
    }

    function showGroupNameModal(action, groupId) {
      const title = action === 'create' ? '新增分组' : '更改分组名';
      const modal = document.createElement('div');
      modal.className = 'add-account-modal';
      modal.innerHTML = `<form class="add-account-box" aria-label="${title}"><h3>${title}</h3>
        <input type="text" maxlength="40" required aria-label="分组名称" placeholder="分组名称">
        <p class="account-group-error" role="alert" hidden></p>
        <div class="add-account-actions"><button type="button" class="btn-cancel">取消</button><button class="btn-confirm">保存</button></div></form>`;
      const form = modal.querySelector('form'), input = modal.querySelector('input');
      const save = modal.querySelector('.btn-confirm'), errorMessage = modal.querySelector('.account-group-error');
      input.value = accountGroups.find(group => group.id === groupId)?.name || '';
      const close = () => { modal.remove(); window.gameAPI.showModal(false); };
      modal.querySelector('.btn-cancel').onclick = close;
      modal.onclick = event => { if (event.target === modal) close(); };
      modal.onkeydown = event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
      form.onsubmit = async event => {
        event.preventDefault(); save.disabled = true;
        try { await ipcRenderer.invoke('update-account-group', action, { groupId, name: input.value }); close(); }
        catch (error) {
          errorMessage.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
          errorMessage.hidden = false; save.disabled = false; input.focus();
        }
      };
      window.gameAPI.showModal(true); document.body.appendChild(modal); input.focus(); input.select();
    }

    // QQ and server identify the original login environment; only metadata is editable.
    function showEditAccountModal(accountId) {
      const account=accounts.find(a=>a.id===accountId);if(!account)return;
      window.gameAPI.showModal(true);
      const modal=document.createElement('div');modal.className='add-account-modal';
      modal.innerHTML='<div class="add-account-box account-edit-box"><h3>编辑账号</h3>'+
        '<label class="account-edit-field"><span>QQ 账号</span><input class="modal-qq-input" readonly aria-label="QQ 账号" /></label>'+
        '<label class="account-edit-field"><span>区服</span><input class="modal-zone-display" readonly aria-label="区服" /></label>'+
        '<input class="modal-pwd-input" type="password" placeholder="密码（可选）" aria-label="密码" />'+
        '<input class="modal-winname-input" placeholder="窗口名（可选）" aria-label="窗口名" />'+
        '<p class="account-edit-hint">共用电脑请勿保存密码。同一 QQ 各区服共用这份密码。清空后点「保存」可从本机移除。</p>'+
        '<div class="add-account-actions"><button class="btn-cancel" id="modalCancel">取消</button><button class="btn-confirm" id="modalSave">保存</button></div></div>';
      modal.querySelector('.modal-qq-input').value=account.qq;
      modal.querySelector('.modal-zone-display').value=account.zoneName || (account.zoneId?account.zoneId+'区':'未识别区服');
      const password=modal.querySelector('.modal-pwd-input'),alias=modal.querySelector('.modal-winname-input');
      password.value=account.qqPwd||'';alias.value=account.windowName||'';
      const close=()=>{modal.remove();window.gameAPI.showModal(false);};
      modal.querySelector('#modalCancel').onclick=close;
      modal.querySelector('#modalSave').onclick=()=>{
        window.gameAPI.updateAccount({id:account.id,password:password.value,windowName:alias.value.trim()});close();
      };
      modal.onclick=event=>{if(event.target===modal)close();};document.body.appendChild(modal);
    }

    // 事件绑定
    document.getElementById('empty-game-add').addEventListener('click', () => addTab());
    btnTabSidebarAdd.addEventListener('click', () => {
      addTab();
    });

    btnTabSidebar.addEventListener('click', () => {
      setSidebar('tabs');
    });

    tabSidebarList.addEventListener('click', (e) => {
      const target = e.target;
      const item = target.closest('.tab-sidebar-item');
      if (!item) return;
      const tabIndex = parseInt(item.dataset.tab);
      if (target.classList.contains('tab-sidebar-close')) {
        removeTabByIndex(tabIndex);
      } else {
        const tabObj = tabs.find(t => t.index === tabIndex);
        if (tabObj) switchTab(tabObj.id);
      }
    });

    function removeTabByIndex(index) {
      const tab = tabs.find(t => t.index === index);
      if (tab) removeTab(tab.id);
    }

    tabAddH.addEventListener('click', () => addTab());
    tabAddInline.addEventListener('click', () => addTab());

    tabsList.addEventListener('click', (e) => {
      const target = e.target;
      const tabEl = target.closest('.tab');
      if (!tabEl) return;
      const tabIndex = parseInt(tabEl.dataset.tab);
      if (target.classList.contains('tab-close')) {
        removeTabByIndex(tabIndex);
      } else {
        const tabObj = tabs.find(t => t.index === tabIndex);
        if (tabObj) switchTab(tabObj.id);
      }
    });

    function closeSpeedMenu(focus) {
      speedMenu.classList.remove('open'); speedBackdrop.classList.remove('open'); speedSelect.setAttribute('aria-expanded', 'false');
      if (focus) speedSelect.focus();
    }
    function renderSpeedMenu() {
      speedSelect.value = String(currentSpeed);
      document.getElementById('speedLabel').textContent = currentSpeed + 'x' + (currentSpeed === 1 ? ' 还原' : currentSpeed === 0.5 ? ' 减速' : '');
      speedMenu.replaceChildren();
      const rates = [0.5, 1, 2, 4, 6, 10];
      const choices = rates.includes(currentSpeed) ? rates : [...rates, currentSpeed];
      choices.forEach(rate => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'speed-option'; button.dataset.rate = rate;
        button.setAttribute('role', 'menuitemradio'); button.setAttribute('aria-checked', String(rate === currentSpeed));
        button.disabled = !rates.includes(rate);
        button.textContent = rate + 'x' + (rate === 1 ? ' 还原' : rate === 0.5 ? ' 减速' : button.disabled ? ' 当前自定义' : '');
        button.onclick = () => { window.gameAPI.setSpeed(rate); closeSpeedMenu(true); }; speedMenu.append(button);
      });
    }
    speedSelect.onclick = () => {
      if (speedMenu.classList.contains('open')) { closeSpeedMenu(); return; }
      closeMoreMenu(); speedMenu.classList.add('open'); speedBackdrop.classList.add('open'); speedSelect.setAttribute('aria-expanded', 'true');
      (speedMenu.querySelector('[aria-checked="true"]:not(:disabled)') || speedMenu.querySelector('button:not(:disabled)')).focus();
    };
    speedBackdrop.onclick = () => closeSpeedMenu();
    speedMenu.onkeydown = event => {
      const items = [...speedMenu.querySelectorAll('button:not(:disabled)')], at = items.indexOf(document.activeElement);
      let index;
      if (event.key === 'ArrowDown') index = (at + 1) % items.length;
      if (event.key === 'ArrowUp') index = (at - 1 + items.length) % items.length;
      if (event.key === 'Home') index = 0;
      if (event.key === 'End') index = items.length - 1;
      if (index !== undefined) { event.preventDefault(); items[index].focus(); }
      if (event.key === 'Tab') closeSpeedMenu();
    };
    renderSpeedMenu();

    function syncMuteLabel() {
      btnMute.setAttribute('aria-pressed', String(isMuted));
      const label = isMuted ? '取消静音' : '静音';
      btnMute.setAttribute('aria-label', label);
      btnMute.title = label + (toolbarShortcuts.mute ? '（' + toolbarShortcuts.mute + '）' : '');
    }

    function syncTabMute(tab) {
      const guest = tab._webview;
      if (!guest) return;
      try {
        guest.setAudioMuted(isMuted || (foregroundAudioOnly && tab.id !== activeTabId) || isWindowMinimized);
      } catch (e) { /* The guest may still be attaching. */ }
    }

    ipcRenderer.on('foreground-audio', (_event, enabled) => {
      foregroundAudioOnly = enabled !== false;
      tabs.forEach(syncTabMute);
    });
    function applyMute(muted) {
      isMuted = muted;
      syncMuteLabel();
      tabs.forEach(syncTabMute);
    }

    function toggleMute() {
      applyMute(!isMuted);
      window.gameAPI.setConfig('muted', isMuted);
    }

    btnRefresh.addEventListener('click', () => window.gameAPI.refreshPage());
    btnMute.addEventListener('click', toggleMute);
    const volumeSlider = document.getElementById('audio-volume');
    volumeSlider.addEventListener('input', () => {
      volumeSlider.title = '音量 ' + volumeSlider.value + '%';
    });
    volumeSlider.addEventListener('change', () => window.gameAPI.setConfig('audioVolume', Number(volumeSlider.value)));
    ipcRenderer.on('audio-volume-update', (_event, volume) => {
      volumeSlider.value = String(volume);
      volumeSlider.title = '音量 ' + volume + '%';
    });

    document.getElementById('btn-min').addEventListener('click', () => {
      window.gameAPI.minWindow();
    });

    document.getElementById('btn-max').addEventListener('click', () => {
      window.gameAPI.maxWindow();
    });

    document.getElementById('btn-close').addEventListener('click', () => {
      window.gameAPI.closeWindow();
    });

    // 更多菜单
    function updateShortcutHints(map) {
      const bindings = window.EasyShortcutKeys.validate(map || {});
      toolbarShortcuts = bindings;
      const hint = (label, action) => label + (bindings[action] ? '（' + bindings[action] + '）' : '');
      btnTabSidebar.title = hint('标签栏', 'toggle-tabs');
      document.getElementById('btn-accounts').title = hint('账号管理', 'toggle-accounts');
      btnMore.title = hint('更多', 'more');
      moreMenu.querySelector('[data-act="fullscreen"]').textContent = hint('全屏', 'fullscreen');
      const refreshKeys = [bindings.refresh, bindings['refresh-alternate']].filter(Boolean).join(' / ');
      btnRefresh.title = '刷新游戏（可能需要重新登录）' + (refreshKeys ? '（' + refreshKeys + '）' : '');
      syncMuteLabel();
    }
    ipcRenderer.on('shortcuts-update', (_event, map) => updateShortcutHints(map));

    function closeMoreMenu() {
      moreMenu.classList.remove('open');
      moreBackdrop.classList.remove('open');
    }

    function openMoreMenu() {
      closeSpeedMenu();
      const tab = tabs.find(t => t.id === activeTabId);
      moreMenu.querySelector('[data-act="official-login"]').hidden = !tab?._webview;
      moreMenu.classList.add('open');
      moreBackdrop.classList.add('open');
    }

    btnMore.addEventListener('click', (e) => {
      e.stopPropagation();
      if (moreMenu.classList.contains('open')) {
        closeMoreMenu();
      } else {
        openMoreMenu();
      }
    });

    // 点击弹窗之外的任意位置关闭
    moreBackdrop.addEventListener('click', closeMoreMenu);

    moreMenu.addEventListener('click', (e) => {
      const mi = e.target.closest('.mi');
      if (!mi) return;
      const act = mi.dataset.act;
      closeMoreMenu();
      if (act === 'official-login') {
        const tab = tabs.find(t => t.id === activeTabId);
        if (tab?._webview && tab._officialEntry) {
          if (navigator.onLine === false) {
            showReminder(guestIdFor(tab),'当前网络已断开，请联网后再打开官方登录页。');
            return;
          }
          tab._pendingAccount = tab._account;
          if(tab._webview.getAttribute('partition')?.startsWith('persist:'))tab._pendingConfirmation=true;
          ipcRenderer.invoke('open-official-login', guestIdFor(tab), tab._officialEntry)
            .catch(error => alert(error.message || '打开官方登录页失败'));
        }
      } else if (act === 'tabmode') {
        ipcRenderer.invoke('set-setting', 'tabDisplayMode', tabDisplayMode === 'sidebar' ? 'taskbar' : 'sidebar')
          .catch(() => alert('标签栏设置保存失败，请重试'));
      } else if (act === 'escort-watch') {
        window.EasyEscortWatch.open({ notify:showReminder, owner:tabs.find(t => t.id === activeTabId), activeGuestId,
          setFocus:held => ipcRenderer.send('escort-watch-focus', held),
          invoke: (...args) => ipcRenderer.invoke(...args), restoreFocus: btnMore });
      } else if (act === 'meow-quiz' && !miMeowQuiz.hidden) {
        window.EasyMeowQuizPanel.open({ guestId: activeGuestId(), invoke: (...args) => ipcRenderer.invoke(...args), restoreFocus: btnMore });
      } else if (act === 'awakening') {
        awakeningPanel.open();
      } else if (act === 'replays') {
        window.EasyReplayPanel.open({guestId:activeGuestId(),invoke:(...args)=>ipcRenderer.invoke(...args),restoreFocus:btnMore});
      } else if (act === 'fps') {
        const enabled = fpsBadge.hidden;
        fpsBadge.hidden = !enabled;
        miFps.textContent = enabled ? '隐藏帧率' : '显示帧率';
        showFps(null);
        ipcRenderer.send('show-game-fps', enabled);
      } else if (act === 'cdn-preview') {
        ipcRenderer.invoke('cdn-preview', 'open').catch(() => alert('无法打开周三更新前瞻，请重试'));
      } else if (act === 'udon-wiki') {
        ipcRenderer.invoke('open-udon-wiki').catch(() => alert('无法打开乌冬wiki，请重试'));
      } else if (act === 'fullscreen') {
        ipcRenderer.send('toggle-fullscreen');
      }
    });

    // 账号按钮
    document.getElementById('btn-accounts').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setSidebar('accounts');
    });

    document.getElementById('accountLaunchAll').addEventListener('click', () => {
      window.gameAPI.launchAllAccounts();
    });

    document.getElementById('account-sidebar-list').addEventListener('click', (e) => {
      const target = e.target;

      const retry = target.closest('[data-retry-login]');
      if (retry) {
        const card = accounts.find(item => item.id === retry.dataset.retryLogin);
        const tab = card && window.EasyAccountCards.findTab(tabs,card);
        if (!tab?._loadError || !tab._officialEntry) {
          window.gameAPI.getAccounts();
          return;
        }
        switchTab(tab.id);
        setSidebar(null);
        watchGameLoad(tab);
        ipcRenderer.invoke('open-official-login', guestIdFor(tab), tab._officialEntry, card.id)
          .catch(() => {
            if (tabs.includes(tab) && tab._pendingConfirmation && !tab._authenticated && !tab._revoked)
              setGameLoadError(tab, '登录页未打开，请关闭此标签后从原账号卡重试。');
          });
        return;
      }
      const reenter = target.closest('[data-reenter]');
      if (reenter) { requestReentry(reenter.dataset.reenter); return; }
      const powerButton = target.closest('[data-power-id]');
      if (powerButton) {
        showWeeklyPower(accounts.find(card => card.id === powerButton.dataset.powerId));
        return;
      }
      if (target.classList.contains('open') || target.closest('.open')) {
        const btn = target.classList.contains('open') ? target : target.closest('.open');
        const accountId = btn.dataset.openId;
        const item = btn.closest(".account-sidebar-item");
        const sel = item ? item.querySelector(".account-zone-select") : null;
        const zoneId = sel ? sel.value : (btn.dataset.openZone || "");
        window.gameAPI.launchAccount(accountId, zoneId);
        return;
      }

      if (target.classList.contains('edit') || target.closest('.edit')) {
        const btn = target.classList.contains('edit') ? target : target.closest('.edit');
        showEditAccountModal(btn.dataset.editId);
        return;
      }

      if (target.classList.contains('delete') || target.closest('.delete')) {
        const btn = target.classList.contains('delete') ? target : target.closest('.delete');
        if (accounts.find(a => a.id === btn.dataset.deleteId)?.originalLoginStored &&
            !window.confirm('删除此卡也会清除这个 QQ 的原版共享登录记录。其他区服已确认的独立会话会保留。继续删除？')) return;
        window.gameAPI.removeAccount(btn.dataset.deleteId);
        return;
      }

      if (target.dataset.clearCredId || target.closest('[data-clear-cred-id]')) {
        const btn = target.dataset.clearCredId ? target : target.closest('[data-clear-cred-id]');
        const legacyNote = accounts.find(a => a.id === btn.dataset.clearCredId)?.originalLoginStored ?
          '同时清除此 QQ 的原版共享登录记录，其他区服已确认的独立会话会保留。\n' : '';
        if (!window.confirm('忘记这张账号卡在本机的登录状态？\n' + legacyNote + '如果还有标签使用此登录状态，关闭这些标签后才会清理。\n手动保存的密码会保留，其他设备不受影响。')) return;
        window.gameAPI.clearLoginEnvironment(btn.dataset.clearCredId, btn.dataset.clearZone || '')
          .catch(error => window.alert(error.message || '清理浏览器会话失败'));
        return;
      }

      if (target.closest('.account-zone-select') || target.closest('.account-sidebar-zone')) return;

      // Card backgrounds are reserved for drag sorting. Login is explicit through “进入”.
    });

    document.getElementById('account-sidebar-list').addEventListener('change', (e) => {
      const sel = e.target.closest('.account-zone-select');
      if (!sel) return;
      const accountId = sel.dataset.accountId;
      const zoneId = sel.value;
      const acc = accounts.find(a => a.id === accountId);
      if (acc) {
        acc.lastZoneId = zoneId;
        try { window.gameAPI.setAccountZone(accountId, zoneId); } catch (err) {}
        renderAccountSidebar();
      }
    });

    // IPC 事件监听
    ipcRenderer.on('accounts-update', (event, accountList, groups) => {
      accounts = accountList || [];
      renderLoginBars();
      accountGroups = groups || [];
      // Pending fill timers hold references to their launch objects. Refresh just
      // the password by QQ, without changing a live tab's identity or target zone.
      tabs.forEach(tab => {
        [tab._account, tab._pendingAccount].forEach(account => {
          if (!account) return;
          const shared = accounts.find(a => a.qq === account.qq);
          account.qqPwd = shared ? shared.qqPwd : '';
        });
      });
      renderAccountSidebar();
    });

    // 账号资料变更后刷新侧栏
    ipcRenderer.on('accounts-changed', () => {
      try { window.gameAPI.getAccounts(); } catch (e) {}
    });

    ipcRenderer.on('theme-update', (event, colors) => {
      applyTheme(colors);
    });

    const previewNoticeBar = document.getElementById('preview-notice-bar');
    const previewNoticeText = document.getElementById('preview-notice-text');
    const moreUnreadDot = document.getElementById('moreUnreadDot');
    const miCdnPreview = document.getElementById('miCdnPreview');
    function setPreviewBarVisible(visible) {
      if (previewNoticeBar.hidden === !visible) return;
      previewNoticeBar.hidden = !visible;
      syncGuestResize();
    }
    function syncGamePreviewState(snap) {
      if (!snap || typeof snap !== 'object') return;
      if (moreUnreadDot) moreUnreadDot.hidden = !snap.unread;
      if (miCdnPreview) miCdnPreview.textContent = snap.unread ? '周三更新前瞻（有新预告）' : '周三更新前瞻';
      if (!snap.unread) setPreviewBarVisible(false);
    }
    document.getElementById('preview-notice-open').onclick = () => {
      setPreviewBarVisible(false);
      ipcRenderer.invoke('cdn-preview', 'open').catch(() => {});
    };
    document.getElementById('preview-notice-close').onclick = () => setPreviewBarVisible(false);
    ipcRenderer.on('cdn-preview-state', (_event, snap) => syncGamePreviewState(snap));
    ipcRenderer.on('cdn-preview-notify', (_event, payload) => {
      if (payload?.snapshot) syncGamePreviewState(payload.snapshot);
      if (payload?.snapshot && payload.snapshot.unread === false) return;
      const shortVer = String(payload?.aheadVersion || '').replace(/^NarutoBeta/, '');
      const prefix = payload?.reason === 'realtime' ? '实时捕获下周前瞻' : '周三更新前瞻';
      previewNoticeText.textContent = prefix + (shortVer ? ('（' + shortVer + '）：') : '：') + (payload?.summaryText || '发现下周更新预告');
      setPreviewBarVisible(true);
    });
    ipcRenderer.invoke('cdn-preview', 'state').then(syncGamePreviewState).catch(() => {});

    ipcRenderer.on('speed-update', (event, speed) => {
      if(typeof speed==='number'){globalSpeed=speed;speedMode='global';}
      else {speedMode=speed.mode;globalSpeed=speed.rate;tabSpeeds=speed.tabs||{};}
      syncSpeedDisplay();
    });

    ipcRenderer.on('mute-update', (event, muted) => {
      applyMute(!!muted);
    });

    ipcRenderer.on('fullscreen-changed', (event, on) => {
      document.body.classList.toggle('fullscreen', !!on);
      syncGuestResize();
    });
    ipcRenderer.on('render-config-update',(_event,config)=>{
      renderWidth=config.renderWidth;setEasyPlusPlusMode(config.easyPlusPlusMode);syncGuestResize();
    });

    ipcRenderer.on('game-info', (event, data) => {
      setEasyPlusPlusMode(data.easyPlusPlusMode);
      setRecordingEnabled(data.operationRecording);
      setDailyEnabled(data.dailyTasks);
      setMeowQuizEnabled(data.meowQuizAssist);
      setMapPlayersEnabled(data.isolateMapPlayers);
      shopPanel.setEnabled(data.shopAutoPurchase !== false, data.runningInWine === true);
      updateShortcutHints(data.shortcuts);
      setTabDisplayMode(data.tabDisplayMode);
      currentGame = data.game;
      accounts = data.accounts || [];
      accountGroups = data.groups || [];
      renderAccountSidebar();
      renderWidth = window.EasyViewport.widths.includes(data.renderWidth)?data.renderWidth:'auto';
      document.title = data.development ? 'EasyLauncher · 开发模式' : 'EasyLauncher';
      document.getElementById('windowTitle').textContent = document.title;

      const initialAccount = data.account || null;
      if (initialAccount) {
        addTab(accountTabName(initialAccount), initialAccount);
      }
      document.getElementById('empty-game-add').disabled = false;
      tabAddInline.disabled = false;
      renderTabs();
    });



    ipcRenderer.on('easyplusplus-command', async (_event, id, command) => {
      try {
        if (command.type === 'open-card') {
          let tab = tabs.find(item => item._account?.id === command.account?.id);
          if (!tab) {
            if (tabs.length >= 9) throw new Error('最多允许九个游戏标签页，请先关闭多余标签');
            tab = addTab(accountTabName(command.account), command.account);
          }
          if (!tab) throw new Error('游戏页面尚未就绪');
          switchTab(tab.id);
        } else if (command.type === 'select-tab') {
          const tab = tabs[command.index - 1];
          if (!tab) throw new Error('指定标签页不存在：' + command.index);
          switchTab(tab.id);
        } else if (command.type !== 'tabs') throw new Error('不支持的标签页操作');
        await ipcRenderer.invoke('easyplusplus-result', id, {
          tabs: tabs.map(tab => ({ id: tab.id, accountId: tab._account?.id || null, ready: !!tab._authenticated })),
          active: tabs.findIndex(tab => tab.id === activeTabId) + 1
        });
      } catch (error) {
        await ipcRenderer.invoke('easyplusplus-result', id, { error: error.message });
      }
    });

    async function checkAccountSwitch(account,tab) {
      const guestId = guestIdFor(tab);
      if (guestId) await ipcRenderer.invoke('check-account-switch',account.id,account.qq,account.zoneId || '',guestId);
      if (guestIdFor(tab) !== guestId || window.EasyAccountCards.findTab(tabs,account) !== tab)
        throw Error('标签状态已变更，请重试');
    }
    ipcRenderer.on('focus-account-tab', (_event, target) => {
      const tab = tabs.find(item => target.tabId ? item.id === target.tabId : guestIdFor(item) === target.guestId);
      if (tab && !tab._revoked) {
        switchTab(tab.id);
        setSidebar(null);
      }
    });

    ipcRenderer.on('launch-account', async (event, account) => {
      if (account.pending) { accountGroupFailure(Error('该角色正在重新登录，请确认角色后重试')); return; }
      const existing = window.EasyAccountCards.findTab(tabs,account);
      if (existing) {
        try { await checkAccountSwitch(account,existing); }
        catch (error) { accountGroupFailure(error); return; }
        switchTab(existing.id); setSidebar(null); return;
      }
      addTab(accountTabName(account), account, account.canVerifyLegacy ? 'resume-local' : undefined);
    });

    ipcRenderer.on('game-authenticated', (_event, guestId, identity, revoked, pending) => {
      const tab = tabs.find(tab => guestIdFor(tab) === guestId);
      if (!tab) return;
      tab._closeEscortWatch?.();
      if (revoked) tab._revoked = true;
      if ((identity || revoked) && tab._legacyPasswordFill) {
        clearInterval(tab._injectTimer);
        tab._injectTimer = null;
        tab._pendingAccount = null;
      }
      tab._pendingConfirmation = !!pending;
      tab._authenticated = !!identity;
      tab._identity = identity || null;
      // Pending navigation clears live identity, but the original card can still request re-entry.
      if (revoked) tab._lastConfirmed = null;
      else if (identity) tab._lastConfirmed = identity;
      if (identity || revoked) tab._stalledLoad = tab._returnCard = tab._reentryCard = null;
      renderLoginBars();
      if (openSidebar === 'accounts') renderAccountSidebar();
      if (guestId === activeGuestId()) refreshMapPlayers();
      if (!identity) return;
      const name = accountTabName(identity);
      if (tab.name === name) return;
      tab.name = name;
      renderTabs();
    });

    ipcRenderer.on('window-blur', () => {
      isWindowActive = false;
      tabs.forEach(tab => {
        if (tab._webview && tab.id !== activeTabId) {
          tab._webview.classList.add('paused');
        }
        if (tab.id !== activeTabId) setTabThrottle(tab, true);
      });
    });

    // 窗口重新可用（聚焦 / 从最小化恢复）：活跃标签必须解除 paused 并恢复声音，
    // 否则 webview 还是 pointer-events:none，游戏里点任何地方都没反应。
    function markWindowActive() {
      isWindowActive = true;
      isWindowMinimized = false;
      refreshResources();
      tabs.forEach(tab => {
        if (!tab._webview) return;
        const active = tab.id === activeTabId;
        tab._webview.classList.remove('paused');
        syncTabMute(tab);
        setTabThrottle(tab, !active);
      });
    }

    ipcRenderer.on('window-focus', () => {
      markWindowActive();
    });

    ipcRenderer.on('window-minimized', () => {
      isWindowActive = false;
      isWindowMinimized = true;
      refreshResources();
      tabs.forEach(tab => {
        if (tab._webview) {
          tab._webview.classList.add('paused');
          syncTabMute(tab);
        }
      });
    });

    ipcRenderer.on('window-restored', () => {
      markWindowActive();
      syncGuestResize();
    });

    // Resize paints on the next frame, then verifies the actual guest viewport after layout settles.
    let viewportFrame = 0, viewportTimer = null, viewportRevision = 0;
    function renderTarget() {
      return window.EasyViewport.target(container.clientWidth,container.clientHeight,easyPlusPlusMode?'auto':renderWidth);
    }
    function applyViewportZoom() {
      const target=renderTarget();
      for(const tab of tabs) {
        const view=tab._webview;if(!view||!view.isConnected)continue;
        if(tab._appliedZoom!==target.zoom) {
          try { view.setZoomFactor(target.zoom);tab._appliedZoom=target.zoom; } catch(_) {}
        }
        if(tab._densityZoom!==target.zoom){
          try{const id=view.getWebContentsId();if(id){ipcRenderer.send('set-render-zoom',{webContentsId:id,zoom:target.zoom});tab._densityZoom=target.zoom;}}catch(_){}
        }
      }
      window.__easyLauncherViewportZoom=target.zoom;
      window.__easyLauncherViewport={...target,tabId:activeTabId,status:'pending'};
    }
    function syncGuestResize(reflowAfterLoad = false) {
      const revision=++viewportRevision;
      if(!viewportFrame)viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;applyViewportZoom();});
      clearTimeout(viewportTimer);
      viewportTimer=setTimeout(()=>verifyViewport(revision,0,reflowAfterLoad),220);
    }
    async function verifyViewport(revision,attempt,reflowAfterLoad=false) {
      if(revision!==viewportRevision)return;
      const tab=tabs.find(item=>item.id===activeTabId), view=tab&&tab._webview;
      if(!view||!view.isConnected)return;
      const expected=renderTarget();
      try {
        const actual=await view.executeJavaScript(`(() => {
          window.dispatchEvent(new Event("resize"));
          const root = document.scrollingElement;
          return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio,
            overflowX:root ? root.scrollWidth-root.clientWidth : 0,
            overflowY:root ? root.scrollHeight-root.clientHeight : 0};
        })()`);
        if(revision!==viewportRevision||tab._webview!==view||!view.isConnected)return;
        const matched=Math.abs(actual.width-expected.width)<=2&&Math.abs(actual.height-expected.height)<=2;
        const overflow=expected.zoom>1&&(actual.overflowX>1||actual.overflowY>1);
        window.__easyLauncherViewport={...expected,actual,tabId:tab.id,status:matched&&!overflow&&!reflowAfterLoad?'matched':'mismatch'};
        if(matched&&!overflow&&!reflowAfterLoad){shopPanel.refresh();return;}
        if(attempt>=2) {
          window.gameAPI.debugLog('warn','viewport','视口未同步：'+actual.width+'×'+actual.height+'，目标 '+expected.width+'×'+expected.height+
            '，页面溢出 '+actual.overflowX+'×'+actual.overflowY);
          return;
        }
        if(!matched){tab._appliedZoom=null;applyViewportZoom();}
        // Give Chromium a frame at the temporary size so it delivers a native resize to the guest.
        view.style.width='calc(100% - 4px)';
        view.style.height='calc(100% - 4px)';
        requestAnimationFrame(()=>{
          requestAnimationFrame(()=>{
            if(tab._webview!==view||!view.isConnected)return;
            view.style.removeProperty('width');
            view.style.removeProperty('height');
            if(revision===viewportRevision)viewportTimer=setTimeout(()=>verifyViewport(revision,attempt+1),180);
          });
        });
      } catch(_) { /* Navigation or closing can destroy a guest while verification is pending. */ }
    }
    window.addEventListener('resize',()=>syncGuestResize());
    // ---------- 全局快捷键（主进程 before-input-event 统一拦截后发过来）----------
    function cycleTab(dir) {
      if (!tabs.length) return;
      const i = tabs.findIndex(function (t) { return t.id === activeTabId; });
      const n = tabs.length;
      const next = tabs[((i < 0 ? 0 : i) + dir + n) % n];
      if (next) switchTab(next.id);
    }

    // 启动器 UI 都关闭后，把 Esc 转发给当前游戏页，交给游戏关闭自己的窗口
    function forwardEscapeToGame() {
      const tab = tabs.find(function (t) { return t.id === activeTabId; });
      if (!tab || !tab._webview) return;
      try { tab._webview.focus(); } catch (e) {}
      try {
        const id = tab._webview.getWebContentsId();
        if (id) ipcRenderer.send('send-escape-to-guest', id);
      } catch (e) {}
    }

    ipcRenderer.on('shortcut', function (e, action) {
      if (!action) return;

      if (action.indexOf('switch-tab:') === 0) {
        const idx = parseInt(action.split(':')[1], 10) - 1;
        const tab = tabs[idx];
        if (tab) switchTab(tab.id);
        return;
      }

      if (action === 'escape') {
        if (window.EasyEscortWatch.dismiss() || shopPanel.dismiss() || awakeningPanel.dismiss() || window.EasyCurrencyPanel.dismiss() || window.EasyDailyPanel.dismiss()) return;
        const modal = document.querySelector('.add-account-modal');
        if (modal) {
          const cancel = document.getElementById('modalCancel');
          if (cancel) cancel.click(); else modal.remove();
          return;
        }
        if (speedMenu.classList.contains('open')) { closeSpeedMenu(true); return; }
        if (moreMenu && moreMenu.classList.contains('open')) { closeMoreMenu(); return; }
        if (openSidebar) { setSidebar(null); return; }
        if (dragState) {
          cleanupDragPlaceholder();
          hideDropLine();
          hideDragOverlay();
          dragState = null;
          return;
        }
        forwardEscapeToGame();
        return;
      }

      if (action === 'new-tab') { addTab(); return; }
      if (action === 'close-tab') { if (activeTabId) removeTab(activeTabId); return; }
      if (action === 'next-tab') { cycleTab(1); return; }
      if (action === 'prev-tab') { cycleTab(-1); return; }
      if (action === 'toggle-tabs') { setSidebar('tabs'); return; }
      if (action === 'toggle-accounts') { setSidebar('accounts'); return; }
      if (action === 'refresh') { try { window.gameAPI.refreshPage(); } catch (err) {} return; }
      if (action === 'mute') { toggleMute(); return; }
      if (action === 'toggle-speed') { ipcRenderer.send('toggle-game-speed',activeGuestId()); return; }
      if (action === 'more') { openMoreMenu(); return; }
      if (action === 'fullscreen') { ipcRenderer.send('toggle-fullscreen'); return; }
      if (action === 'close-window') { try { window.gameAPI.closeWindow(); } catch (err) {} }
    });

    // 主题应用：颜色由主进程统一下发（main.js 的 THEMES 是唯一数据源）
    function applyTheme(c) {
      if (!c) return;
      const root = document.documentElement;
      root.dataset.theme = c.mode || 'light'; root.style.colorScheme = c.scheme || c.mode || 'light';
      root.style.setProperty('--bg1', c.bg1);
      root.style.setProperty('--bg2', c.bg2);
      root.style.setProperty('--border', c.border);
      root.style.setProperty('--text', c.text);
      root.style.setProperty('--sub', c.sub);
      root.style.setProperty('--btnBg', c.btnBg);
      root.style.setProperty('--btnHover', c.btnHover);
      root.style.setProperty('--btnBorder', c.btnBorder);
      root.style.setProperty('--separator', c.separator);
      root.style.setProperty('--accent', c.accent);
      for(const [key,value] of Object.entries({'accent-hover':c.accentHover,selection:c.selection,'selection-hover':c.selectionHover,online:c.online,'switch-off':c.switchOff,panel:c.panel,surface:c.surface,'on-accent':c.onAccent}))if(value !== undefined)root.style.setProperty('--'+key,value);
    }

    // 页面加载完成后请求游戏信息
    document.addEventListener('DOMContentLoaded', () => {
      // 等待主进程发送游戏信息
    });
  
window.easyIPC.on('operation-error', (_event, message) => { window.alert(message); });
