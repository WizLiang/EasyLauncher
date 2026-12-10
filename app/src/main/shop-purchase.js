'use strict';

const fs = require('fs'), path = require('path'), { randomBytes } = require('crypto');
const groups = require('../shared/shop-items');
const keys = groups.flatMap(group => group.items.map(([key]) => key));

function normalize(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw Error('购买配置无效');
  const result = {};
  for (const key of Object.keys(plan)) {
    const quantity = plan[key];
    if (!keys.includes(key) || (quantity !== null && (!Number.isInteger(quantity) || quantity <= 0 || quantity > 2147483647)))
      throw Error('购买数量须为正整数，或选择购买剩余');
    result[key] = quantity;
  }
  return result;
}

class ShopPlans {
  constructor(file) {
    this.file = file;
    const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { format: 1, plans: {} };
    if (saved?.format !== 1 || !saved.plans || typeof saved.plans !== 'object' || Array.isArray(saved.plans)) throw Error('杂货屋配置格式错误');
    this.plans = saved.plans;
  }
  read(key) { return normalize(this.plans[key] || {}); }
  write(key, plan) {
    const next = { ...this.plans, [key]: normalize(plan) };
    const temp = this.file + '.tmp';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify({ format: 1, plans: next }, null, 2));
    fs.renameSync(temp, this.file);
    this.plans = next;
    return this.read(key);
  }
}

function movieCall(action, value, token) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyShop !== 'function') continue;
    try {
      const state = JSON.parse(movie.easyShop(action, value, token));
      if (action !== 'locate' || !state.open) return state;
      const rect = movie.getBoundingClientRect();
      return {
        open: true,
        x: (rect.left + rect.width * state.x) / innerWidth,
        y: (rect.top + rect.height * state.y) / innerHeight,
      };
    } catch (_) {}
  }
  return { status: 'unsupported' };
}

class ShopPurchase {
  constructor(controller) { this.controller = controller; }

  async stop() {
    if (!this.session) return;
    this.session.stopping = true;
    await this.call('cancel', '', this.session.role);
  }

  async call(action, value, role) {
    const controller = this.controller;
    if (action !== 'locate' && this.session?.contextId !== undefined && !controller.readyContexts.has(this.session.contextId))
      this.session = null;
    if (action === 'start') {
      if (this.session && this.session.role !== role) await this.call('cancel', '', this.session.role);
      if (this.session) throw Error('已有一批采购正在进行');
      this.session = { token: randomBytes(12).toString('hex'), role };
    } else if (action !== 'locate' && (!this.session || this.session.role !== role)) {
      return { status: 'idle' };
    }
    const running = this.session;
    const advances = !['locate', 'cancel'].includes(action);
    const expression = '(' + movieCall.toString() + ')(' + [action, value || '', running?.token || ''].map(JSON.stringify).join(',') + ')';
    let result;
    try {
      for (const contextId of controller.readyContexts) {
        if (advances && running.stopping) return { status: 'idle' };
        if (action !== 'locate' && running.contextId !== undefined && running.contextId !== contextId) continue;
        const response = await controller.api.sendCommand('Runtime.evaluate', { contextId, returnByValue: true, expression });
        result = response.result?.value;
        if (!result || result.status === 'unsupported') continue;
        if (action === 'locate' && !result.open) continue;
        if (action !== 'locate') running.contextId = contextId;
        break;
      }
    } catch (_) { result = null; }
    if (action === 'locate') return result?.open ? result : { open: false };
    if (advances && running.stopping) return { status: 'idle' };
    if (!result || result.status === 'unsupported') result = { status: 'error', message: '游戏页面已变化，或杂货屋组件尚未加载' };
    if (this.session === running && !['running', 'password'].includes(result.status)) this.session = null;
    return result;
  }
}
module.exports = { ShopPlans, ShopPurchase };
