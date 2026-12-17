'use strict';
const fs = require('fs');
const { runningInWine } = require('./wine-compat');
const crypto = require('crypto');
const { execFile } = require('child_process');
const RATES = [0.5, 1, 2, 4, 6, 10];
function validRate(rate) { return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0.5 && rate <= 20; }
class SpeedControl {
  constructor(app, resource, temp, log, wine = runningInWine) {
    this.wine = wine;
    this.app = app; this.log = log; this.rate = 1; this.stopped = false;
    this.executable = resource('native', 'easy-clockctl.exe'); this.dll = resource('native', 'easy-clock.dll'); this.temp = temp;
    this.contents = new Set(); this.injected = new Map(); this.pending = new Set(); this.applied = new Map();
    this.rescans = new Set(); this.timer = null; this.queue = Promise.resolve(); this.scanTask = null;
    this.mode = 'global'; this.entries = new Map(); this.onUpdate = () => {};
  }
  available() {
    if (!this.executable || !this.dll) return false;
    return fs.existsSync(this.executable) && fs.existsSync(this.dll);
  }
  run(args, quiet = false) {
    return new Promise(resolve => execFile(this.executable, args, {
      cwd: this.temp, windowsHide: true, timeout: 16000, maxBuffer: 16 * 1024
    }, (error, stdout, stderr) => {
      let state;
      try { state = JSON.parse(String(stdout)); } catch (_) {}
      const pid = Number(args[1]);
      const identifying = args[0] === 'identify';
      if (error || !state || !state.ok || state.pid !== pid || state.owner !== process.pid ||
          (identifying ? typeof state.found !== 'boolean' : !state.ready || state.hooks < 4 || !validRate(state.rate))) {
        if (!quiet) this.log('Flash 变速失败：' + args[0] + ' PID=' + pid + ' ' + String(stderr || error && error.message || '组件未就绪').trim().slice(0, 300));
        resolve(null);
      } else {
        if (!quiet && !identifying) this.log('Flash 变速：PID=' + pid + ' rate=' + state.rate + ' hooks=' + state.hooks + ' scaledHits=' + state.hits);
        resolve(state);
      }
    }));
  }
  set(rate, id) {
    rate = Number(rate);
    if (!validRate(rate)) return Promise.reject(new Error('倍率必须在 0.5～20 之间'));
    this.queue = this.queue.catch(() => {}).then(() => this.change(rate, id)); return this.queue;
  }
  toggle(target, id) {
    if (!validRate(target)) return Promise.reject(new Error('倍率必须在 0.5～20 之间'));
    this.queue = this.queue.catch(() => {}).then(() => this.change(this.getRate(id) === 1 ? target : 1, id)); return this.queue;
  }
  getRate(id) { return this.mode === 'global' ? this.rate : (this.entries.get(id) || {}).rate || 1; }
  reset() {
    this.queue=this.queue.catch(()=>{}).then(async()=>{
      if(this.stopped)return;
      if(this.scanTask)await this.scanTask;
      this.rate=1;for(const entry of this.entries.values())entry.rate=1;
      if(!await this.scan())throw new Error('还原 Flash 倍率失败');
      this.updateTimer();this.onUpdate();
    });return this.queue;
  }
  async change(rate, id) {
    if (this.mode === 'global') { const result = await this.applyRate(rate); this.onUpdate(); return result; }
    const entry = this.entries.get(id);
    if (!entry || entry.contents.isDestroyed()) throw new Error('请先选择一个已打开的游戏标签');
    let scanError;
    if (this.scanTask) {
      try { await this.scanTask; }
      catch (error) {
        if (!(this.wine && rate === 1 && entry.pid && this.injected.has(entry.pid))) throw error;
        scanError = error;
      }
    }
    if (this.wine && rate === 1 && entry.pid && this.injected.has(entry.pid)) {
      const pid = entry.pid, token = entry.token;
      if (this.hasUnboundDemand(this.targets())) {
        if (scanError) throw scanError;
        await this.resolveBindings();
      }
      if (this.entries.get(id) !== entry || entry.contents.isDestroyed() || entry.pid !== pid || entry.token !== token) {
        throw new Error('游戏标签已关闭或正在重新加载，请稍后重试');
      }
      if (this.hasUnboundDemand(this.targets()) || [...this.entries.values()].some(other => other !== entry && other.pid === pid && other.rate !== 1)) {
        throw new Error('其他标签仍可能使用这个 Flash 进程，请在标签就绪后再单独还原倍率');
      }
      if (!await this.restoreKnownRate(pid)) throw new Error('未能确认并还原当前标签的原倍率，请稍后重试');
      entry.rate = 1;
      this.updateTimer(); this.onUpdate(); return 1;
    }
    await this.resolveBindings();
    if (!entry.pid) throw new Error('当前标签的 Flash 尚未就绪，请进入游戏后重试');
    const previous = entry.rate; entry.rate = rate;
    try {
      if (!await this.scan()) throw new Error('当前标签倍率设置失败，请稍后重试');
    } catch (error) { entry.rate = previous; await this.scan().catch(() => {}); throw error; }
    this.updateTimer(); this.onUpdate(); return rate;
  }
  setMode(mode) {
    if (!['global','tab'].includes(mode)) return Promise.reject(new Error('无效的变速控制方式'));
    this.queue = this.queue.catch(() => {}).then(async () => {
      if (mode === this.mode) return;
      if (this.scanTask) await this.scanTask;
      const previous = {mode:this.mode,rate:this.rate,rates:new Map([...this.entries].map(([id,e])=>[id,e.rate]))};
      this.mode = mode; this.rate = 1; for (const entry of this.entries.values()) entry.rate = 1;
      try { if (!await this.scan()) throw new Error('还原部分标签倍率失败，控制方式未切换'); }
      catch (error) {
        this.mode = previous.mode; this.rate = previous.rate;
        for (const [id,rate] of previous.rates) if (this.entries.has(id)) this.entries.get(id).rate = rate;
        const restored = await this.scan().catch(() => false);
        if (!restored) throw new Error('控制方式未切换。部分标签可能尚未恢复原倍率，请稍后重试。');
        throw error;
      }
      this.updateTimer(); this.onUpdate();
    }); return this.queue;
  }
  needsRefreshTimer() {
    if (this.rate !== 1 || [...this.entries.values()].some(entry => entry.rate !== 1)) return true;
    // A closed Wine tab can leave a previously applied rate waiting to be reset.
    return this.wine && this.mode === 'tab' && [...this.applied.values()].some(rate => rate !== 1);
  }
  updateTimer() {
    clearInterval(this.timer); this.timer = null;
    if (!this.stopped && this.needsRefreshTimer()) {
      this.timer = setInterval(() => this.refresh(), 3000); this.timer.unref();
    }
    this.scheduleRescans();
  }
  async mark(entry) {
    await entry.ready;
    if (entry.contents.isDestroyed()) return 0;
    const expression = `(() => {let n=0;for(const el of document.querySelectorAll('embed,object')){try{
      if(typeof el.SetVariable==='function'){el.SetVariable('__easyLauncherTab',${JSON.stringify(entry.token)});n++;}
    }catch(_){}}return n;})()`;
    let count = 0;
    for (const contextId of entry.contexts) {
      let timeout;
      try {
        const result = await Promise.race([entry.api.sendCommand('Runtime.evaluate',{contextId,expression,returnByValue:true}),
          new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Flash busy')),1500);})]);
        count += Number(result.result && result.result.value) || 0;
      } catch (_) {} finally { clearTimeout(timeout); }
    }
    return count;
  }
  identify(id, pids) {
    this.queue=this.queue.catch(()=>{}).then(async()=>{
      if(this.stopped || !this.entries.has(id))return null;
      await this.resolveBindings(new Set([id]), pids);
      return (this.entries.get(id)||{}).pid || null;
    });return this.queue;
  }
  async resolveBindings(ids=null, pids=this.targets()) {
    for (const entry of this.entries.values()) {
      if(ids && !ids.has(entry.contents.id))continue;
      if (entry.pid && pids.has(entry.pid)) continue;
      entry.pid = null;
      const token=entry.token;
      if (!await this.mark(entry)) continue;
      if(entry.token!==token || !this.entries.has(entry.contents.id))throw new Error('标签正在重新加载，请稍后重试');
      const matches = [];
      let failedChecks = 0;
      for (const pid of pids) {
        const state = await this.run(['identify',String(pid),String(process.pid),token],true);
        if (!state) failedChecks++;
        else if (state.found) matches.push(pid);
      }
      if(entry.token!==token || !this.entries.has(entry.contents.id))throw new Error('标签正在重新加载，请稍后重试');
      if (this.wine && (failedChecks || matches.length !== 1)) {
        const detail = `候选 ${pids.size}，检查失败 ${failedChecks}，匹配 ${matches.length}`;
        if (pids.size > 0 && failedChecks === 0 && matches.length === 0) {
          throw new Error(`Wine 已检测到 Flash，但无法确认它属于哪个游戏标签（${detail}），本次未应用单标签倍速。只开一个账号时，可在启动器「辅助功能 → 变速设置」选择「统一控制」。此模式下所有游戏标签共用倍率。`);
        }
        throw new Error(`Wine 无法确认标签的 Flash 进程（${detail}），本次未应用单标签倍速`);
      }
      if (matches.length !== 1) throw new Error('无法确认标签的 Flash 进程，未修改任何其他标签，请稍后重试');
      entry.pid = matches[0];
      this.log('标签变速关联：WebContents=' + entry.contents.id + ' Flash PID=' + entry.pid);
    }
  }
  pluginInstances() {
    // Only Flash plugin processes. Never scale a Chromium page, UI, GPU or network process.
    return new Map(this.app.getAppMetrics().filter(m => m.pid > 0 && m.pid !== process.pid &&
      /^(ppapi plugin|pepper plugin)$/i.test(m.type)).map(m => [m.pid, m.creationTime]));
  }
  targets() { return new Set(this.pluginInstances().keys()); }
  hasUnboundDemand(pids) {
    return [...this.entries.values()].some(entry => entry.rate !== 1 && !pids.has(entry.pid));
  }
  async restoreKnownRate(pid) {
    const created = this.injected.get(pid);
    if (this.stopped || !Number.isFinite(created) || created <= 0 || this.pluginInstances().get(pid) !== created) return false;
    if (this.applied.get(pid) === 1) return true;
    const state = await this.run(['rate', String(pid), String(process.pid), '1']);
    if (!state || state.rate !== 1) return false;
    this.applied.set(pid, 1);
    return true;
  }
  async applyRate(rate) {
    if (this.stopped) return this.rate;
    if (rate !== 1 && !this.available()) throw new Error('缺少 Flash 变速组件，请运行 npm run build:native');
    if (this.scanTask) await this.scanTask;
    const previous = this.rate; this.rate = rate;
    const ok = await this.scan();
    if (this.stopped) return this.rate;
    if (!ok) {
      this.rate = previous; await this.scan();
      throw new Error('部分 Flash 进程未能设置倍率，请查看日志后重试');
    }
    clearInterval(this.timer); this.timer = null;
    if (rate !== 1) { this.timer = setInterval(() => this.refresh(), 3000); this.timer.unref(); }
    this.scheduleRescans(); return rate;
  }
  track(contents) {
    if (this.contents.has(contents)) return;
    this.contents.add(contents);
    let entry;
    if (Number.isInteger(contents.id)) {
      entry = {contents,token:'ELTAB_'+crypto.randomBytes(16).toString('hex'),pid:null,rate:1,contexts:new Set(),api:contents.debugger};
      this.entries.set(contents.id,entry);
      try {
        if (!entry.api.isAttached()) entry.api.attach('1.3');
        entry.message = (_event,method,params) => {
          if (method==='Runtime.executionContextCreated' && params.context.auxData && params.context.auxData.isDefault) entry.contexts.add(params.context.id);
          if (method==='Runtime.executionContextDestroyed') entry.contexts.delete(params.executionContextId);
          if (method==='Runtime.executionContextsCleared') entry.contexts.clear();
        };
        entry.api.on('message',entry.message);
        entry.ready = entry.api.sendCommand('Runtime.enable').catch(()=>{});
      } catch (_) { entry.ready = Promise.resolve(); }
    }
    const invalidate = () => {if(entry){entry.pid=null;entry.token='ELTAB_'+crypto.randomBytes(16).toString('hex');}};
    const ready = () => { invalidate(); this.refresh(); this.scheduleRescans(); this.onUpdate(); };
    contents.on('dom-ready', ready);
    contents.on('did-frame-navigate',invalidate);
    contents.once('destroyed', () => {
      contents.removeListener('dom-ready', ready); this.contents.delete(contents); this.entries.delete(contents.id);
      contents.removeListener('did-frame-navigate',invalidate);
      if(entry && entry.message)entry.api.removeListener('message',entry.message);
      const rateChanged = entry && entry.rate !== 1;
      if (rateChanged) this.updateTimer();
      // Reconcile again if a scan is still applying the closed tab's rate.
      if (rateChanged && this.scanTask) {
        const refresh = () => this.refresh();
        this.scanTask.then(refresh, refresh);
      } else this.refresh();
      this.onUpdate();
    });
    this.refresh();
  }
  refresh() {
    // Let a user-requested restore commit its new rate before a background refresh reads it.
    const refreshIfNeeded = () => {
      if (this.stopped || (this.rate === 1 && this.mode !== 'tab')) return;
      return this.scan().then(ok => {
        if (!ok) this.log('Flash 变速未完全就绪，将稍后重试');
        else if (this.wine && this.mode === 'tab' && this.timer && !this.needsRefreshTimer()) this.updateTimer();
      });
    };
    const refreshed = this.wine ? this.queue.then(refreshIfNeeded, refreshIfNeeded) : refreshIfNeeded();
    return refreshed?.catch(() => this.log('Flash 进程扫描失败，将稍后重试'));
  }
  scheduleRescans() {
    for (const timer of this.rescans) clearTimeout(timer);
    this.rescans.clear();
    if (this.stopped || (this.rate === 1 && ![...this.entries.values()].some(e=>e.rate!==1))) return;
    for (const delay of [3000, 8000, 15000]) {
      const timer = setTimeout(() => { this.rescans.delete(timer); this.refresh(); }, delay);
      timer.unref(); this.rescans.add(timer);
    }
  }
  scan() {
    if (this.scanTask) return this.scanTask;
    this.scanTask = this.scanTargets().finally(() => { this.scanTask = null; }); return this.scanTask;
  }
  async scanTargets() {
    if (this.stopped) return true;
    const instances = this.pluginInstances(), pids = new Set(instances.keys());
    for (const pid of this.injected.keys()) if (!pids.has(pid)) { this.injected.delete(pid); this.applied.delete(pid); }
    if (!this.available()) return this.rate === 1;
    if (this.mode === 'tab' && this.hasUnboundDemand(pids)) {
      await this.resolveBindings();
      // A partial Flash marker cannot prove that a running tab has stopped using an instance.
      if (this.wine && this.hasUnboundDemand(pids)) throw new Error('Wine 尚未确认所有变速标签，请在标签就绪后重试');
    }
    const rates = new Map([...pids].map(pid=>[pid,this.mode==='global'?this.rate:1]));
    if (this.mode==='tab') {
      const assigned = new Map();
      for(const entry of this.entries.values())if(entry.pid && pids.has(entry.pid)){
        if(assigned.has(entry.pid) && assigned.get(entry.pid)!==entry.rate)throw new Error('这些标签共用同一个 Flash 进程，无法设置不同倍率；请使用独立游戏会话');
        assigned.set(entry.pid,entry.rate); rates.set(entry.pid,entry.rate);
      }
    }
    let ok = true;
    // Serial injection avoids suspending several plugin processes simultaneously.
    for (const pid of pids) {
      if (this.stopped) break;
      if (!this.injected.has(pid)) {
        if (rates.get(pid) === 1) continue;
        this.pending.add(pid);
        try {
          const state = await this.run(['inject', String(pid), String(process.pid), this.dll]);
          if (!state) { if (this.targets().has(pid)) ok = false; continue; }
          this.injected.set(pid, instances.get(pid)); this.applied.set(pid, state.rate);
        } finally { this.pending.delete(pid); }
      }
      const target = this.stopped ? 1 : rates.get(pid);
      if (this.applied.get(pid) === target) continue;
      const state = await this.run(['rate', String(pid), String(process.pid), String(target)]);
      if (state && Math.abs(state.rate - target) < 1e-6) this.applied.set(pid, target);
      else if (this.targets().has(pid)) ok = false;
    }
    return ok;
  }
  stop() {
    this.stopped = true; clearInterval(this.timer); this.timer = null;
    for (const timer of this.rescans) clearTimeout(timer);
    this.rescans.clear(); this.contents.clear();
    // The DLL restores 1x if its owning launcher process exits unexpectedly.
  }
}
module.exports = { SpeedControl, RATES, validRate };
