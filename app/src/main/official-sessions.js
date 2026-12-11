'use strict';
const crypto = require('crypto');
const { normalizeUin, isQQGameHall } = require('./credentials');
const { clearGameSessionStorage } = require('./game-partitions');

class OfficialSessions {
  constructor(accounts, fromPartition, changed, log) {
    this.accounts = accounts;
    this.fromPartition = fromPartition;
    this.changed = changed;
    this.log = log;
    this.live = new Map();
    this.plans = new Map();
    this.clearing = new Map();
    this.revocations = new Map();
    this.serial = 0;
    this.retry = null;
  }

  prepare(owner, tabId, card, destination, mode, entry) {
    if (typeof tabId !== 'string' || !/^tab-\d+-\d+$/.test(tabId)) throw new Error('游戏标签无效');
    const qq = normalizeUin(card?.qq);
    const zone = destination?.zoneId || '';
    const role = qq ? this.accounts.findZone(qq, zone) : card;
    const plans = this.plans.get(owner) || new Map();
    if (plans.has(tabId)) throw new Error('游戏标签已准备');
    let partition = role?.browserPartition;
    if (!partition && mode === undefined) return { chooseLogin: true };
    if (mode !== undefined && !['temporary', 'remember'].includes(mode)) throw new Error('登录方式无效');
    const remembered = !!partition || mode === 'remember';
    if (!partition) {
      const suffix = crypto.randomBytes(16).toString('hex');
      partition = (remembered ? 'persist:official-' : 'guest-') + suffix;
      // Record an unfinished opt-in before Chromium can write anything. A crash or cancelled scan is cleaned up.
      if (remembered) this.accounts.queuePartition(partition);
    }
    let ctx = this.live.get(partition);
    if (!ctx) {
      ctx = { partition, remembered, qq, zone, serial: this.serial, uses: 0, revoked: false };
      this.live.set(partition, ctx);
    }
    if (ctx.revoked) throw new Error('该会话已清除，请重新打开账号卡');
    let url = entry;
    // Native Chromium cookies accompany the official request for this role. Never put tokens in the URL.
    if (role?.browserPartition && zone) {
      const game = new URL('https://game.huoying.qq.com/main.html');
      game.searchParams.set('sFrom', isQQGameHall(entry) ? 'qqgame' : 'website');
      game.searchParams.set('sServerID', zone);
      game.searchParams.set('zone_id', zone);
      if (destination.zoneName) game.searchParams.set('sServerName', destination.zoneName);
      url = game.href;
    }
    plans.set(tabId, { ctx, url, started: false });
    this.plans.set(owner, plans);
    ctx.uses++;
    return { partition, url, entry };
  }

  authorize(owner, partition, url) {
    const plan = [...(this.plans.get(owner)?.values() || [])].find(p =>
      !p.started && !p.ctx.revoked && p.ctx.partition === partition && p.url === url);
    if (!plan) return false;
    plan.started = true;
    return true;
  }

  attach(owner, ses) {
    const plans = this.plans.get(owner);
    if (!plans) return null;
    for (const [tabId, plan] of plans) {
      if (plan.started && this.fromPartition(plan.ctx.partition) === ses) {
        plans.delete(tabId);
        if (!plans.size) this.plans.delete(owner);
        return plan.ctx;
      }
    }
    return null;
  }

  cancel(owner, tabId) {
    const plans = this.plans.get(owner);
    if (!plans) return;
    for (const [key, plan] of plans) {
      if (tabId !== undefined && key !== tabId) continue;
      plans.delete(key);
      this.release(plan.ctx);
    }
    if (!plans.size) this.plans.delete(owner);
  }

  confirm(ctx, qq, zone, name) {
    if (!ctx || ctx.revoked) return false;
    const owner = this.accounts.findZone(qq, zone);
    if ((ctx.qq && ctx.qq !== qq) || (ctx.zone && ctx.zone !== zone) ||
        (this.revocations.get(qq + '/' + zone) || 0) > ctx.serial) {
      // The provider may switch identities within a profile. Do not reopen that profile under the previous role.
      const linked = this.accounts.items.find(a => a.browserPartition === ctx.partition);
      if (linked) this.accounts.clearLogin(linked.id, linked.zoneId);
      ctx.revoked = true;
      if (linked) this.changed();
      return false;
    }
    const canLink = ctx.remembered && (!owner?.browserPartition || owner.browserPartition === ctx.partition);
    if (this.accounts.recordRole(qq, zone, name, canLink ? ctx.partition : undefined)) this.changed();
    ctx.qq = qq;
    ctx.zone = zone;
    return true;
  }

  forget(card, remove) {
    if (!card) return false;
    if (remove) this.accounts.remove(card.id);
    else this.accounts.clearLogin(card.id, card.zoneId);
    const qq = normalizeUin(card.qq);
    this.revocations.set(qq + '/' + card.zoneId, ++this.serial);
    for (const ctx of this.live.values()) {
      if ((ctx.qq === qq && ctx.zone === card.zoneId) || ctx.partition === card.browserPartition) ctx.revoked = true;
    }
    this.changed();
    return true;
  }

  release(ctx) {
    if (!ctx || --ctx.uses > 0) return;
    this.live.delete(ctx.partition);
    if (!ctx.remembered) {
      const ses = this.fromPartition(ctx.partition);
      Promise.all([ses.clearStorageData(), ses.clearCache()]).catch(() => this.log('清理临时游戏会话失败'));
    } else {
      this.drain();
    }
  }

  async drain() {
    await Promise.all(this.accounts.pendingPartitions.map(partition => {
      if (this.live.has(partition)) return;
      if (!this.clearing.has(partition)) {
        const clear = Promise.resolve().then(async () => {
          await clearGameSessionStorage(this.fromPartition(partition));
          this.accounts.acknowledgeClear(partition);
        }).catch(() => {
          this.log('清理已放弃的浏览器会话失败，稍后重试');
          if (!this.retry) {
            this.retry = setTimeout(() => { this.retry = null; this.drain(); }, 60000);
            this.retry.unref();
          }
        }).finally(() => this.clearing.delete(partition));
        this.clearing.set(partition, clear);
      }
      return this.clearing.get(partition);
    }));
  }
}
module.exports = { OfficialSessions };
