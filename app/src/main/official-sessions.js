'use strict';
const crypto = require('crypto');
const { normalizeUin, isQQGameHall } = require('./credentials');
const { clearGameSessionStorage } = require('./game-partitions');

class OfficialSessions {
  constructor(accounts, fromPartition, changed, log, profile) {
    this.profile = profile;
    this.accounts = accounts;
    this.fromPartition = fromPartition;
    this.changed = changed;
    this.log = log;
    this.live = new Map();
    this.plans = new Map();
    this.choices = new Map();
    this.clearing = new Map();
    this.pendingTemporary = new Set();
    this.revocations = new Map();
    this.pendingUnlinks = new Set();
    this.serial = 0;
    this.retry = null;
  }

  wasRevoked(qq, zone, remembered, serial) {
    const cutoff = this.revocations.get(qq + '/' + zone);
    return (remembered ? cutoff?.forgotten : cutoff?.removed) > serial;
  }

  cardForWindow(card, guests) {
    const qq = normalizeUin(card.qq);
    const role = qq ? this.accounts.findZone(qq,card.zoneId) : this.accounts.find(card.id);
    const partition = role?.browserPartition;
    if (!partition || this.pendingUnlinks.has(partition)) return {...card,deviceRemembered:false};
    const ctx = this.live.get(partition);
    const pending = !!ctx?.unverified.size;
    const reusableGuests = !ctx || ctx.revoked || pending ? [] : [...(guests || [])]
      .filter(guest => !guest.isDestroyed() && guest.session === this.fromPartition(partition))
      .map(guest => guest.id);
    return {...card,deviceRemembered:true,reusableGuests,pending};
  }

  prepare(owner, tabId, card, destination, mode, entry, requestSerial = this.serial) {
    if (typeof tabId !== 'string' || !/^tab-\d+-\d+$/.test(tabId)) throw new Error('游戏标签无效');
    const choices = this.choices.get(owner);
    if (choices?.has(tabId)) {
      requestSerial = choices.get(tabId);
      choices.delete(tabId);
      if (!choices.size) this.choices.delete(owner);
    }
    const qq = normalizeUin(card?.qq);
    const zone = destination?.zoneId || '';
    if (this.wasRevoked(qq, zone, mode !== 'temporary', requestSerial)) throw new Error('账号卡或登录状态已变更，请重新打开');
    const role = qq ? this.accounts.findZone(qq, zone) : card;
    const plans = this.plans.get(owner) || new Map();
    if (plans.has(tabId)) throw new Error('游戏标签已准备');
    let partition = mode === 'temporary' ? undefined : role?.browserPartition;
    if (this.pendingUnlinks.has(partition)) partition = undefined;
    if (!partition && mode === undefined) {
      if (!this.choices.has(owner)) this.choices.set(owner, new Map());
      this.choices.get(owner).set(tabId, requestSerial);
      return { chooseLogin: true };
    }
    if (mode !== undefined && !['temporary', 'remember'].includes(mode)) throw new Error('登录方式无效');
    const remembered = !!partition || mode === 'remember';
    if (!partition) {
      const suffix = crypto.randomBytes(16).toString('hex');
      partition = (remembered ? 'persist:official-' : 'guest-') + suffix;
    }
    let ctx = this.live.get(partition);
    if (!ctx) {
      // Arm recovery before Chromium can change the profile. A clean last close disarms it.
      if (remembered) this.accounts.queuePartition(partition);
      ctx = { partition, remembered, fixedRole: !!card || remembered, qq, zone, serial: requestSerial,
        pendingCardId: card && !card.zoneId && partition !== role?.browserPartition ? card.id : null,
        uses: 0, revoked: false, resetTabs: new Set(), unverified: new Set() };
      this.live.set(partition, ctx);
    }
    if (ctx.revoked) throw new Error('该会话已清除，请重新打开账号卡');
    if (ctx.unverified.size) throw new Error('该角色正在重新登录，请确认角色后重试');
    let url = entry;
    // Native Chromium cookies accompany the official request for this role. Never put tokens in the URL.
    if (partition === role?.browserPartition && zone) {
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
      !p.started && !p.ctx.revoked && !p.ctx.unverified.size && p.ctx.partition === partition && p.url === url);
    if (!plan) return false;
    plan.started = true;
    return true;
  }

  attach(owner, ses, resetRole) {
    const plans = this.plans.get(owner);
    if (!plans) return null;
    for (const [tabId, plan] of plans) {
      if (plan.started && this.fromPartition(plan.ctx.partition) === ses) {
        plans.delete(tabId);
        if (!plans.size) this.plans.delete(owner);
        if (plan.ctx.revoked || plan.ctx.unverified.size) { this.release(plan.ctx); return null; }
        if (resetRole) plan.ctx.resetTabs.add(resetRole);
        return plan.ctx;
      }
    }
    return null;
  }

  cancel(owner, tabId) {
    const choices = this.choices.get(owner);
    if (choices) {
      choices.delete(tabId);
      if (tabId === undefined || !choices.size) this.choices.delete(owner);
    }
    const plans = this.plans.get(owner);
    if (!plans) return;
    for (const [key, plan] of plans) {
      if (tabId !== undefined && key !== tabId) continue;
      plans.delete(key);
      this.release(plan.ctx);
    }
    if (!plans.size) this.plans.delete(owner);
  }

  revoke(ctx) {
    if (ctx.revoked) return;
    ctx.revoked = true;
    for (const reset of ctx.resetTabs) {
      try { reset(); } catch (_) { this.log('通知标签重置角色状态失败'); }
    }
  }

  invalidate(ctx) {
    this.revoke(ctx);
    if (this.accounts.items.some(a => a.browserPartition === ctx.partition)) {
      this.pendingUnlinks.add(ctx.partition);
      this.retryUnlinks();
    }
  }

  confirm(ctx, qq, zone, name, onMatched, guest) {
    if (!ctx || ctx.revoked) return false;
    const owner = this.accounts.findZone(qq, zone);
    const mismatch = ctx.fixedRole && ((ctx.qq && ctx.qq !== qq) || (ctx.zone && ctx.zone !== zone));
    if (mismatch || this.wasRevoked(qq, zone, ctx.remembered, ctx.serial)) {
      // The provider may switch identities within a profile. Do not reopen that profile under the previous role.
      this.invalidate(ctx);
      return false;
    }
    ctx.unverified.delete(guest);
    ctx.qq = qq;
    ctx.zone = zone;
    // The provider has already confirmed this role. A failed disk write can be retried
    // without delaying its in-memory features or marking an uncommitted profile as remembered.
    if (onMatched) onMatched();
    const canLink = ctx.remembered && (!owner?.browserPartition || owner.browserPartition === ctx.partition ||
      this.pendingUnlinks.has(owner.browserPartition));
    const updated = this.accounts.recordRole(qq, zone, name, canLink ? ctx.partition : undefined);
    ctx.pendingCardId = null;
    if (updated) this.changed();
    return true;
  }

  forget(card, remove) {
    if (!card) return false;
    if (remove) this.accounts.remove(card.id);
    else this.accounts.clearLogin(card.id, card.zoneId);
    const qq = normalizeUin(card.qq);
    const key = qq + '/' + card.zoneId;
    const version = ++this.serial;
    this.revocations.set(key, { forgotten: version, removed: remove ? version : this.revocations.get(key)?.removed });
    for (const ctx of this.live.values()) {
      const sameRole = ctx.qq === qq && ctx.zone === card.zoneId;
      if ((remove || ctx.remembered) && (sameRole || ctx.pendingCardId === card.id || ctx.partition === card.browserPartition)) this.revoke(ctx);
    }
    try { this.changed(); }
    finally { this.drain(); }
    return true;
  }

  release(ctx, resetRole, guest) {
    if (!ctx) return;
    if (resetRole) ctx.resetTabs.delete(resetRole);
    if (ctx.unverified.delete(guest) && !ctx.revoked) this.invalidate(ctx);
    if (--ctx.uses > 0) return;
    this.live.delete(ctx.partition);
    if (!ctx.remembered) this.pendingTemporary.add(ctx.partition);
    return this.drain();
  }

  scheduleRetry() {
    if (this.retry) return;
    this.retry = setTimeout(() => { this.retry = null; this.drain(); }, 60000);
    this.retry.unref();
  }

  retryUnlinks() {
    for (const partition of this.pendingUnlinks) {
      const card = this.accounts.items.find(item => item.browserPartition === partition);
      try {
        if (card) this.accounts.clearLogin(card.id, card.zoneId);
        this.pendingUnlinks.delete(partition);
        if (card) this.changed();
      } catch (_) {
        this.log('撤销的登录会话无法保存，稍后重试');
        this.scheduleRetry();
      }
    }
  }

  async drain() {
    this.retryUnlinks();
    const pending = new Set([...this.accounts.pendingPartitions, ...this.pendingTemporary, ...this.pendingUnlinks]);
    await Promise.all([...pending].map(partition => {
      if (this.live.has(partition)) return;
      // The final tab closed normally with its role still linked. On restart Accounts
      // already detached any profile whose guard was left on disk.
      if (!this.pendingUnlinks.has(partition) && this.accounts.items.some(card => card.browserPartition === partition)) {
        try { this.accounts.acknowledgeClear(partition); }
        catch (_) { this.log('无法保存浏览器会话的关闭状态，稍后重试'); this.scheduleRetry(); }
        return;
      }
      if (!this.clearing.has(partition)) {
        const clear = Promise.resolve().then(async () => {
          const ses = this.fromPartition(partition);
          await clearGameSessionStorage(ses, this.profile, partition);
          await ses.clearCache();
          if (this.pendingTemporary.has(partition)) {
            this.pendingTemporary.delete(partition);
          } else {
            this.accounts.acknowledgeClear(partition);
          }
        }).catch(() => {
          this.log('清理已放弃的浏览器会话失败，稍后重试');
          this.scheduleRetry();
        }).finally(() => this.clearing.delete(partition));
        this.clearing.set(partition, clear);
      }
      return this.clearing.get(partition);
    }));
  }
}
module.exports = { OfficialSessions };
