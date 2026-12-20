'use strict';
const { installFlashQuality,installCrewRefresh } = require('../preload/flash-quality');

class FlashQuality {
  constructor(contents, quality, log, renderMode) {
    this.contents = contents; this.quality = quality; this.log = log; this.contexts = new Set(); this.script = null;
    this.queue = Promise.resolve();
    this.renderMode = renderMode;
    const debuggerApi = contents.debugger;
    try {
      if (!debuggerApi.isAttached()) debuggerApi.attach('1.3');
      debuggerApi.on('message', (_event, method, params) => {
        if (method === 'Runtime.executionContextCreated' && params.context.auxData && params.context.auxData.isDefault) {
          this.contexts.add(params.context.id); this.apply(params.context.id);
        }
        if (method === 'Runtime.executionContextDestroyed') this.contexts.delete(params.executionContextId);
        if (method === 'Runtime.executionContextsCleared') this.contexts.clear();
      });
      this.queue = debuggerApi.sendCommand('Page.enable').then(() => debuggerApi.sendCommand('Runtime.enable')).then(() => this.register()).catch(() => log('Flash 画质初始化失败'));
    } catch (_) { log('Flash 画质初始化失败'); }
  }
  source() { return "if(location.hostname==='game.huoying.qq.com')("+installCrewRefresh.toString()+")(window);" + '(' + installFlashQuality.toString() + ')(' + JSON.stringify(this.quality) + ',' + JSON.stringify(this.renderMode) + ');'; }
  async register(applyToCurrent = true) {
    const api = this.contents.debugger;
    if (this.script) await api.sendCommand('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.script });
    const result = await api.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: this.source() });
    this.script = result.identifier;
    if (applyToCurrent) await Promise.all([...this.contexts].map(id => this.apply(id)));
  }
  async apply(contextId) {
    if (this.contents.isDestroyed()) return;
    try { await this.contents.debugger.sendCommand('Runtime.evaluate', { expression: this.source(), contextId }); }
    catch (_) { /* Navigation may destroy a frame between notification and evaluation. */ }
  }
  set(quality) {
    this.quality = quality;
    this.queue = this.queue.then(() => { if (!this.contents.isDestroyed()) return this.register(); }).catch(() => this.log('Flash 画质更新失败'));
  }
  setRenderMode(renderMode) {
    if (this.renderMode === renderMode) return this.queue;
    this.renderMode = renderMode;
    this.queue = this.queue.then(() => {
      if (!this.contents.isDestroyed()) return this.register(false);
    }).catch(() => this.log('Flash 渲染模式更新失败'));
    return this.queue;
  }
}
module.exports = { FlashQuality };
