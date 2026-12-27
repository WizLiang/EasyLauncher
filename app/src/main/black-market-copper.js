'use strict';

const { createHash, randomBytes } = require('crypto');
const { gameLocation, normalizeUin } = require('./credentials');

const marker = 'EASY_COPPER_00000000000000000000';
const bridges = new WeakMap();
const waitForLogin = 8000, afterRefresh = 10000;
const progress = new Set(['loading', 'loaded', 'reading', 'ready', 'ordering', 'verify']);
const messages = {
  locked: '黑市尚未开放或角色状态不完整',
  busy: '正在切换场景、参加活动或浏览商店，稍后再检查',
  failed: '黑市请求失败，本期已停止',
  changed: '角色或货架已变化，本期已停止',
  unconfirmed: '未确认商品售罄，本期已停止',
  stale: '商品信息已过期，本期已停止',
  boundary: '临近换货，等待自然刷新',
  done: '本期已检查'
};

// A new movie gets its own marker. A command for a replaced movie or a
// different tab must never advance a purchase, even with the same account.
function copperBridge(contents) {
  const gate = randomBytes(16).toString('hex');
  const bytes = Buffer.from(require('./coppermarket-adapter.json').abc, 'base64');
  const at = bytes.indexOf(marker);
  if (at < 0 || bytes.lastIndexOf(marker) !== at || gate.length !== marker.length)
    throw Error('黑市组件格式不匹配');
  bytes.write(gate, at, marker.length, 'ascii');
  if (contents) bridges.set(contents, gate);
  return bytes;
}

function readState(raw, now) {
  if (typeof raw !== 'string' || raw.length > 256) return null;
  let v;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!v || typeof v.state !== 'string' ||
      (!progress.has(v.state) && !Object.prototype.hasOwnProperty.call(messages, v.state)) ||
      !Number.isInteger(v.bought) || v.bought < 0 || v.bought > 64 ||
      !Number.isInteger(v.shortfall) || v.shortfall < 0 || v.shortfall > 64 ||
      !Number.isInteger(v.spent) || v.spent < 0 || v.spent > 2147483647 ||
      !Number.isSafeInteger(v.refreshAt) || (v.refreshAt !== 0 &&
        (v.refreshAt < now - 10000 || v.refreshAt > now + 86405000))) return null;
  return v;
}

async function invoke(controller, pass, role, action, deadline) {
  const contextId = pass.context;
  const args = [pass.gate, pass.token, action, role.qq, deadline].map(value => JSON.stringify(value)).join(',');
  const expression = `(() => {
    if ((${gameLocation.toString()})(location.href)?.zone !== ${JSON.stringify(role.zone)}) return null;
    const movies = [...document.querySelectorAll('embed,object')].filter(m => typeof m.easyCopperMarket === 'function');
    if (movies.length !== 1) return null;
    return movies[0].easyCopperMarket(${args});
  })()`;
  const r = await controller.api.sendCommand('Runtime.evaluate', {contextId, expression, returnByValue: true});
  return r?.exceptionDetails ? null : r?.result?.value;
}

class CopperMarket {
  constructor(preferences, log, clock = { now: Date.now, setTimeout, clearTimeout }) {
    this.preferences = preferences;
    this.log = log;
    this.clock = clock;
    this.roles = new Map();
    this.owners = new Map();
  }

  bind(controller, qq, zone, live, alias) {
    this.release(controller);
    if (!normalizeUin(qq) || !/^\d{1,8}$/.test(String(zone))) return;
    // Never put raw role numbers or display names in the preference file.
    const key = createHash('sha256').update('copper:' + normalizeUin(qq) + ':' + zone).digest('hex');
    const previous = this.owners.get(key);
    if (previous) this.cancel(previous);
    const role = { controller, key, qq: normalizeUin(qq), zone: String(zone), live,
      alias: typeof alias === 'string' ? alias.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40) : '',
      enabled: false, note: '', revision: 0 };
    this.roles.set(controller, role);
    this.owners.set(key, role);
    try {
      role.enabled = this.preferences.get(key) === true;
      if (role.enabled) this.schedule(role, waitForLogin);
    } catch {
      role.unreadable = true;
      this.report(role, '无法读取开关，已暂停');
    }
  }

  release(controller) {
    const role = this.roles.get(controller);
    if (!role) return;
    this.cancel(role);
    this.roles.delete(controller);
    if (this.owners.get(role.key) !== role) return;
    this.owners.delete(role.key);
    // Duplicate tabs can still display and change the setting. Only one
    // schedules checks, and a surviving tab always starts from a fresh read.
    for (const other of this.roles.values()) {
      if (other.key !== role.key || !this.current(other)) continue;
      this.owners.set(role.key, other);
      if (other.enabled) this.schedule(other, waitForLogin);
      break;
    }
  }

  cancel(role) {
    role.revision++;
    this.clock.clearTimeout(role.timer);
    this.clock.clearTimeout(role.timeout);
    role.pass = null;
  }

  current(role) {
    return !!role && this.roles.get(role.controller) === role && role.live();
  }

  // The game can request a repaint or open the trusted confirmation dialog.
  // It cannot supply an enabled value or select an account to charge.
  async syncChoice(controller, contextId) {
    const role = this.roles.get(controller);
    if (!this.current(role) || controller.readyContexts.size !== 1 ||
        !controller.readyContexts.has(contextId) || !controller.officialGameContexts.has(contextId)) return;
    if (role.lastSync && this.clock.now() - role.lastSync < 500) return;
    role.lastSync = this.clock.now();
    const choice = role.unreadable ? null : role.enabled === true;
    const expression = `(() => {
      if ((${gameLocation.toString()})(location.href)?.zone !== ${JSON.stringify(role.zone)}) return;
      const movies = [...document.querySelectorAll('embed,object')].filter(m => typeof m.easyCopperChoice === 'function');
      if (movies.length === 1) movies[0].easyCopperChoice(${JSON.stringify(choice)});
    })()`;
    try { await controller.api.sendCommand('Runtime.evaluate', {contextId, expression, returnByValue:true}); }
    catch { /* The game may have closed its panel or changed pages. */ }
  }

  async configure(controller, selected, confirm, contextId) {
    const role = this.roles.get(controller);
    if (!this.current(role) || !selected()) throw Error('请先进入游戏角色');
    if (role.prompting) throw Error('当前角色的设置窗口已打开');
    const inStore = contextId !== undefined;
    if (inStore && role.lastPrompt && this.clock.now() - role.lastPrompt < 2000) return;
    if (inStore) role.lastPrompt = this.clock.now();
    role.prompting = true;
    try {
      await this.prompt(role, selected, confirm, inStore);
    } finally {
      role.prompting = false;
      if (this.current(role)) {
        role.lastSync = 0;
        await this.syncChoice(controller, controller.readyContexts.values().next().value);
      }
    }
  }

  async prompt(role, selected, confirm, inStore) {
    if (role.unreadable) {
      await confirm({
        title: '黑市铜币自动购买',
        message: role.zone + '区 · 黑市铜币自动购买已暂停',
        detail: '无法读取这个角色的购买设置，原设置已保留。请重新进入角色后再试。',
        buttons: ['知道了'], defaultId: 0, cancelId: 0, noLink: true, type: 'warning'
      });
      return;
    }
    const revision = role.revision;
    const answer = await confirm({
      title: '黑市铜币自动购买',
      message: [role.zone + '区', role.alias, '黑市铜币自动购买' + (role.enabled ? '已开启' : '未开启')].filter(Boolean).join(' · '),
      detail: [role.note, '仅本角色生效。开启后检查本期，以后每次进入角色和黑市自然刷新后，逐件购买买得起的纯铜币商品，可能用完铜币。',
        inStore && !role.enabled ? '请关闭黑市面板，关闭后会自动检查。' : '',
        '不花点券、元宝或道具，不主动刷新，不购买行脚商人的商品。关闭后不再下新单，已发出的订单无法撤销。'].filter(Boolean).join('\n\n'),
      buttons: [role.enabled ? '关闭自动购买' : '开启并检查本期', '取消'],
      defaultId: 1, cancelId: 1, noLink: true, type: 'question'
    });
    if (answer.response !== 0) return;
    if (!this.current(role) || !selected() || revision !== role.revision) throw Error('角色或设置已变化，请重新打开');
    const enabled = !role.enabled;
    this.preferences.set(role.key, enabled);
    for (const tab of this.roles.values()) {
      if (tab.key !== role.key) continue;
      this.cancel(tab);
      tab.enabled = enabled;
      tab.unreadable = false;
      tab.note = '';
      tab.waitingForClose = false;
      if (tab !== role && this.current(tab)) {
        tab.lastSync = 0;
        this.syncChoice(tab.controller, tab.controller.readyContexts.values().next().value);
      }
    }
    this.owners.set(role.key, role);
    role.waitingForClose = inStore && enabled;
    if (enabled) this.schedule(role, 0);
  }

  schedule(role, delay, retries = 0) {
    const revision = role.revision;
    this.clock.clearTimeout(role.timer);
    role.timer = this.clock.setTimeout(() => {
      if (!this.current(role) || !role.enabled || role.revision !== revision || this.owners.get(role.key) !== role) return;
      let hold;
      try { hold = this.preferences.until(role.key); }
      catch { return this.report(role, '无法核对上次订单，已暂停'); }
      if (hold > this.clock.now()) {
        this.report(role, '上次下单尚未确认，等待自然刷新');
        return this.schedule(role, Math.min(86400000, hold - this.clock.now()));
      }
      const pass = role.pass = { token: randomBytes(16).toString('hex'), start: this.clock.now(),
        gate: bridges.get(role.controller.contents),
        bought: 0, spent: 0, next: 0, ordering: false, retries };
      role.note = '正在检查本期货架';
      this.step(role, pass, 'start');
    }, delay);
  }

  report(role, message) {
    role.note = message;
    this.log('黑市铜币购买：' + message);
  }

  finish(role, pass, message, retryInitial = false) {
    if (role.pass !== pass) return;
    role.pass = null;
    this.clock.clearTimeout(role.timeout);
    // A missing bridge and a timed-out first read are both safe to retry.
    // Once we know this stock period or attempted a purchase, never replay it.
    if (retryInitial && !pass.next && !pass.ordering && !pass.bought && pass.retries < 2 &&
        role.enabled && this.current(role)) {
      this.report(role, message + '，稍后重新读取');
      return this.schedule(role, pass.retries ? 60000 : 15000, pass.retries + 1);
    }
    const result = '已确认 ' + pass.bought + ' 件，花费 ' + pass.spent + ' 铜币';
    this.report(role, message + '。' + result + (pass.ordering ? '，另有一笔待核对' : ''));
    if (pass.next && role.enabled && this.current(role))
      this.schedule(role, Math.max(10000, pass.next + afterRefresh - this.clock.now()));
  }

  async step(role, pass, action) {
    if (role.pass !== pass || !role.enabled) return;
    const c = role.controller;
    const valid = () => this.current(role) && pass.gate === bridges.get(c.contents) && c.readyContexts.size === 1 &&
      c.readyContexts.has(pass.context) && c.officialGameContexts.has(pass.context);
    const end = (message, retryInitial) => this.finish(role, pass, message, retryInitial);
    const now = this.clock.now();
    if (action === 'start') [pass.context] = c.readyContexts;
    if (!pass.gate) return end('未加载黑市组件', true);
    if (!valid()) return end('游戏页面已变化', action === 'start');
    if (now < pass.start || now - pass.start >= 120000) return end('本期检查超时', true);
    if (action === 'buy') {
      if (pass.ordering || !pass.next || pass.next - now <= 15000 || pass.bought >= 64)
        return end('无法安全下单，等待自然刷新');
      // Persist before dispatch. If the process exits, wait for a new
      // stock period even when the previous order has no local receipt.
      try { this.preferences.hold(role.key, pass.next + afterRefresh); }
      catch { return end('无法记录待确认订单，本期已停止'); }
      pass.ordering = true;
    }
    role.timeout = this.clock.setTimeout(() => end('黑市响应超时', true), 6000);
    let response;
    try {
      response = await invoke(c, pass, role, action, now + 2000);
    } catch { /* A closed or replaced game frame cannot acknowledge an order. */ }
    if (role.pass !== pass) return;
    this.clock.clearTimeout(role.timeout);
    if (!valid()) return end('角色或游戏页面已变化');
    const v = readState(response, this.clock.now());
    if (!v) return end('未识别黑市回执', true);
    if (!pass.next && !v.refreshAt && (v.state === 'failed' || v.state === 'stale'))
      return end('黑市首次读取未成功', true);
    if (pass.next && pass.next !== v.refreshAt) return end('换货时间已变化，已停止');
    pass.next = v.refreshAt;
    const awaitingReceipt = pass.ordering;
    if (v.bought !== pass.bought || v.spent !== pass.spent) {
      if (!pass.ordering || v.bought !== pass.bought + 1 || v.spent <= pass.spent)
        return end('购买记录不一致，已停止');
      pass.bought = v.bought;
      pass.spent = v.spent;
      pass.ordering = false;
    } else if (action === 'buy' && ['stale','changed','busy'].includes(v.state)) {
      // Pre-dispatch guard. No order has been sent for this quote.
      pass.ordering = false;
    }
    if (awaitingReceipt && !pass.ordering) {
      try { this.preferences.hold(role.key, 0); }
      catch { return end('无法更新订单状态，本期已停止'); }
    }
    if (v.state === 'busy' && !pass.ordering) {
      // The Flash guard ran before dispatch. Retry only after a fresh read.
      role.pass = null;
      role.note = messages.busy;
      this.schedule(role, role.waitingForClose ? 2000 : 30000);
      return;
    }
    role.waitingForClose = false;
    if (!progress.has(v.state)) {
      const skipped = v.state === 'done' && v.shortfall ? '，余额不足跳过 ' + v.shortfall + ' 件' : '';
      return end(messages[v.state] + skipped);
    }
    if ((v.state === 'ordering' || v.state === 'verify') && !pass.ordering)
      return end('未能核实订单，已停止');
    const next = v.state === 'ready' ? 'buy' : 'poll';
    role.timer = this.clock.setTimeout(() => this.step(role, pass, next), next === 'buy' ? 100 : 300);
  }
}

module.exports = { CopperMarket, copperBridge };
