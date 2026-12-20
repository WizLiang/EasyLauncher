'use strict';
const { OFFICIAL, QQGAME } = require('./game-runtime');
const crypto = require('crypto');
const { normalizeUin, isQQGameHall, captureSessionTicket, applySessionTicket } = require('./credentials');
const { clearGameSessionStorage, isLegacyAccountPartition } = require('./game-partitions');
const { linkedLegacyProfile } = require('./legacy-profile');

// Surviving account hints can rule out a profile, but they cannot prove
// that Chromium retained the full login across a process restart.
async function originalBrowserConflict(ses, qq) {
  if (!ses?.cookies?.get) throw Error('无法核对原浏览器');
  for (const name of ['uin','p_uin']) {
    const owners = await ses.cookies.get({url:'https://game.huoying.qq.com/main.html',name});
    if (owners.some(c => c.name === name && normalizeUin(c.value) !== qq)) return true;
  }
  return false;
}

class OfficialSessions {
  constructor(accounts, fromPartition, changed, log, profile, onLoginIssue, loginStep = () => {}) {
    this.loginStep = loginStep;
    this.onLoginIssue = onLoginIssue;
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
    // A failed login still owns this profile. Only its original guest may retry.
    if (role?.heldPartition && !role.browserPartition) {
      const held = this.live.get(role.heldPartition);
      if (held && !held.revoked && !this.pendingUnlinks.has(role.heldPartition)) {
        const loginGuests = [...(guests || [])]
          .filter(guest => !guest.isDestroyed() && held.unverified.has(guest))
          .map(guest => guest.id);
        return {...card,deviceRemembered:false,loginNeedsReview:true,loginGuests};
      }
    }
    const partition = role?.browserPartition;
    if (!partition || this.pendingUnlinks.has(partition)) return {...card,deviceRemembered:false};
    const ctx = this.live.get(partition);
    const pending = !!ctx?.unverified.size || !!ctx?.switchingZone;
    const reusableGuests = !ctx || ctx.revoked || pending ? [] : [...(guests || [])]
      .filter(guest => !guest.isDestroyed() && guest.session === this.fromPartition(partition))
      .map(guest => guest.id);
    return {...card,deviceRemembered:true,reusableGuests,pending};
  }

  // Offers carry only labels to the UI. The choice of browser stays here and
  // is checked again on click, so a stale dialog cannot switch accounts.
  loginAlternatives(card) {
    const qq = normalizeUin(card?.qq);
    if (!qq || !/^[1-9]\d{0,7}$/.test(card.zoneId) || card.browserPartition ||
        this.accounts.findZone(qq,card.zoneId)?.id !== card.id ||
        this.revocations.has(qq + '/' + card.zoneId)) return {};
    const idle = partition => !this.live.has(partition) && !this.pendingUnlinks.has(partition) &&
      !this.clearing.has(partition) && !this.accounts.pendingPartitions.includes(partition);
    const legacy = card.legacyLogin === 'candidate' && linkedLegacyProfile(card,card.heldPartition) &&
      idle(card.heldPartition);
    if ((card.heldPartition && !legacy) || card.sessionTicket ||
        [...this.live.values()].some(ctx => ctx.qq === qq && ctx.zone === card.zoneId)) return {};
    const others = this.accounts.items.filter(item => item.browserPartition && !item.heldPartition &&
      item.zoneId !== card.zoneId && /^[1-9]\d{0,7}$/.test(item.zoneId) && normalizeUin(item.qq) === qq);
    const source = others.filter(item=>idle(item.browserPartition))
      .sort((a,b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0))[0];
    return {legacy, source, busy:!source && others.length > 0};
  }

  prepareReentry(owner, tabId, card, source, guest) {
    if (!card || !source || !source.remembered || !source.fixedRole || source.revoked || source.switchingZone ||
        this.live.get(source.partition) !== source || this.pendingUnlinks.has(source.partition) ||
        source.uses !== 1 || source.unverified.size !== 1 || !source.unverified.has(guest) ||
        !card.heldPartition || card.heldPartition !== source.partition || card.browserPartition ||
        source.qq !== normalizeUin(card.qq) || source.zone !== card.zoneId ||
        this.accounts.findZone(source.qq, source.zone)?.id !== card.id)
      throw Error('原标签或角色状态已变化，请检查登录状态');
    if ([...this.live.values()].some(ctx => ctx.returnFrom === source && !ctx.revoked))
      throw Error('该角色已在新标签重进，请先检查新标签');
    const entry = card.loginRoute?.source === 'qqgame' ? QQGAME : OFFICIAL;
    return this.prepare(owner, tabId, card, card, 'remember', entry, this.serial, source);
  }

  prepare(owner, tabId, card, destination, mode, entry, requestSerial = this.serial, returnFrom = null) {
    if (typeof tabId !== 'string' || !/^tab-\d+-\d+$/.test(tabId)) throw new Error('游戏标签无效');
    const choices = this.choices.get(owner);
    const choice = choices?.get(tabId);
    if (choice) {
      requestSerial = choice.serial;
      choices.delete(tabId);
      if (!choices.size) this.choices.delete(owner);
    }
    const qq = normalizeUin(card?.qq);
    const zone = destination?.zoneId || '';
    if (this.wasRevoked(qq, zone, mode !== 'temporary', requestSerial)) throw new Error('账号卡或登录状态已变更，请重新打开');
    const role = qq ? this.accounts.findZone(qq, zone) : card;
    const plans = this.plans.get(owner) || new Map();
    if (plans.has(tabId)) throw new Error('游戏标签已准备');
    if (!returnFrom && role?.heldPartition && this.live.has(role.heldPartition) && mode !== 'temporary') {
      throw Error('该角色正在重新登录，请确认角色后重试');
    }
    const verify = mode === 'verify-legacy', sameAccount = mode === 'same-account';
    const directCard = role && role.id === card?.id && card.zoneId === zone && !returnFrom;
    let selected;
    if (verify || sameAccount) {
      if (!directCard || !choice || choice.id !== role.id || choice.zone !== zone || choice.qq !== qq)
        throw Error('请从原角色卡重新选择登录方式');
      const offered = this.loginAlternatives(role);
      if (verify && (!choice.legacy || !offered.legacy)) throw Error('旧版登录已变化，请重新打开账号卡');
      if (sameAccount) {
        selected = offered.source;
        if (!selected || selected.browserPartition !== choice.source || selected.id !== choice.sourceId ||
            this.wasRevoked(qq,selected.zoneId,true,requestSerial)) {
          this.loginStep(offered.busy ? 'sourceBusy' : 'stale');
          throw Error('同一 QQ 的登录状态已变化，请关闭其他标签后重试');
        }
      }
    }
    let partition = verify ? role.heldPartition : mode === 'temporary' ? undefined : role?.browserPartition;
    if (this.pendingUnlinks.has(partition)) partition = undefined;
    // Explicit zone switch only. Never assign the source profile to the new card,
    // copy cookies or use a profile that already has tabs or pending opens.
    const origin = selected || (qq && card.zoneId && card.zoneId !== zone && this.accounts.findZone(qq, card.zoneId));
    const switchingZone = !!selected || !!(!role && mode !== 'temporary' && origin?.browserPartition &&
      origin.id === card.id && !this.wasRevoked(qq, card.zoneId, true, requestSerial) &&
      !this.pendingUnlinks.has(origin.browserPartition) && !this.live.has(origin.browserPartition));
    if (switchingZone) {
      partition = origin.browserPartition;
      // 1.4.1 keeps a zone switch on the verified account's original entry.
      if (origin.loginRoute) entry = origin.loginRoute.source === 'qqgame' ? QQGAME : OFFICIAL;
    }
    if ((verify || (directCard && !switchingZone && partition && role.originalRevision)) && role.loginRoute)
      entry = role.loginRoute.source === 'qqgame' ? QQGAME : OFFICIAL;
    const source = isQQGameHall(entry) ? 'qqgame' : 'website';
    if (!partition && mode === undefined) {
      if (!this.choices.has(owner)) this.choices.set(owner, new Map());
      const {legacy,source,busy} = directCard ? this.loginAlternatives(role) : {};
      if (legacy) this.loginStep('offered');
      if (busy) this.loginStep('sourceBusy');
      this.choices.get(owner).set(tabId, {serial:requestSerial, id:role?.id, qq, zone, legacy,
        source:source?.browserPartition, sourceId:source?.id});
      return { chooseLogin: true, ...(legacy ? {verifyLegacy:true} : {}),
        ...(source ? {sameAccountZone:source.zoneId} : {}) };
    }
    if (mode !== undefined && !verify && !sameAccount && !['temporary', 'remember'].includes(mode)) throw new Error('登录方式无效');
    const remembered = !!partition || mode === 'remember';
    if (!partition) {
      const suffix = crypto.randomBytes(16).toString('hex');
      partition = (remembered ? 'persist:official-' : 'guest-') + suffix;
    }
    let ctx = this.live.get(partition);
    const isFirstTab = !ctx;
    if (!ctx) {
      // Guard a new or reopened profile until the official role is confirmed.
      // A legacy candidate is already quarantined. Closing before official
      // confirmation leaves it available for another explicit attempt.
      // No account-wide fallback: only the browser named by this card on
      // the original installation, after explicit choice or prior confirmation.
      const resume = directCard && remembered && !switchingZone && role.originalRevision &&
        linkedLegacyProfile(role,partition) && (verify || role.browserPartition === partition);
      const local = resume ? this.accounts.originalSession(role,partition) : undefined;
      if (remembered && !verify) this.accounts.queuePartition(partition);
      ctx = { partition, remembered, switchingZone, sameAccount, verifyingLegacy:verify, legacyBrowser:isLegacyAccountPartition(partition),
        fixedRole: !!card || remembered, qq, zone, serial: requestSerial,
        pendingCardId: card && !card.zoneId && partition !== role?.browserPartition ? card.id : null,
        uses: 0, revoked: false, resetTabs: new Set(), unverified: new Set() };
      if (local) {
        ctx.pendingTicket = local;
        ctx.continuingLocal = true;
      }
      if (returnFrom) ctx.returnFrom = returnFrom;
      this.live.set(partition, ctx);
    }
    if (ctx.revoked) throw new Error('该会话已清除，请重新打开账号卡');
    if (ctx.switchingZone && !switchingZone) throw new Error('该账号正在换区，请先关闭换区标签');
    if (ctx.unverified.size) throw new Error('该角色正在重新登录，请确认角色后重试');
    let url = entry;
    // Native Chromium cookies accompany the official request for this role. Never put tokens in the URL.
    const route = (switchingZone ? origin : role)?.loginRoute;
    const direct = returnFrom || switchingZone || partition === role?.browserPartition || (verify && route);
    if (direct && /^\d{1,8}$/.test(zone) &&
        (!route || route.source === source)) {
      const game = new URL('https://game.huoying.qq.com/main.html');
      game.searchParams.set('sFrom', source);
      game.searchParams.set('sServerID', zone);
      game.searchParams.set('zone_id', zone);
      if (destination.zoneName) game.searchParams.set('sServerName', destination.zoneName);
      if (route?.connect !== undefined) game.searchParams.set('iUseQQConnect', route.connect);
      url = game.href;
    }
    if (isFirstTab && remembered && !ctx.legacyBrowser) {
      const sourceRole = switchingZone ? origin : role;
      if (returnFrom || sourceRole?.browserPartition === partition) ctx.pendingTicket = sourceRole.sessionTicket;
    }
    this.loginStep(verify ? 'legacy' : switchingZone ? 'shared' : !remembered ? 'temporary' :
      role?.browserPartition ? 'saved' : 'fresh');
    plans.set(tabId, { ctx, url, fallback: url !== entry ? entry : null, started: false });
    this.plans.set(owner, plans);
    ctx.uses++;
    return { partition, url, entry, ...(ctx.legacyBrowser || sameAccount ? {officialOnly:true} : {}),
      ...(ctx.legacyBrowser && directCard && !switchingZone && !ctx.switchingZone && ctx.qq === qq && ctx.zone === zone
        ? {legacyPasswordFill:true} : {}) };
  }

  async restoreReentry(owner, tabId, timeout = 15000) {
    const plan = this.plans.get(owner)?.get(tabId);
    if (!plan?.ctx.returnFrom) throw Error('重进请求已失效');
    let timer;
    try {
      return await Promise.race([this.restoreTicket(owner, tabId), new Promise((_, reject) => {
        timer = setTimeout(() => {
          // A pending write must never follow the player into a new tab.
          if (this.plans.get(owner)?.get(tabId) === plan) {
            this.revoke(plan.ctx);
            this.cancel(owner, tabId);
          }
          reject(Error('恢复会话超时，请从原角色卡重试'));
        }, timeout);
      })]);
    } finally { clearTimeout(timer); }
  }

  async restoreTicket(owner, tabId) {
    const plan = this.plans.get(owner)?.get(tabId);
    if (!plan || plan.ctx.revoked || this.pendingUnlinks.has(plan.ctx.partition)) return false;
    const { ctx } = plan;
    const checkBrowser = ctx.legacyBrowser && (ctx.verifyingLegacy || ctx.continuingLocal) && !ctx.browserChecked;
    if ((ctx.pendingTicket || checkBrowser) && !ctx.restoring) {
      const ticket = ctx.pendingTicket;
      ctx.pendingTicket = null;
      // Hold the partition until all writes settle. Closing one of several
      // waiting tabs must neither cancel the others nor let them enter early.
      ctx.uses++;
      ctx.restoring = Promise.resolve().then(async () => {
        const alive = () => ctx.uses > 1 && !ctx.revoked && !ctx.unverified.size &&
          this.live.get(ctx.partition) === ctx && !this.pendingUnlinks.has(ctx.partition);
        if (!alive()) return false;
        if (checkBrowser) ctx.browserConflict = true;
        const ses = this.fromPartition(ctx.partition);
        if (checkBrowser) {
          const conflict = await originalBrowserConflict(ses,ctx.qq);
          if (!alive()) return false;
          ctx.browserChecked = true;
          ctx.browserConflict = conflict;
          if (conflict) {
            this.loginStep('ambiguous');
            return false;
          }
        }
        if (!ticket) return false;
        return applySessionTicket(ses, ticket, ctx.qq, Date.now() / 1000, alive);
      }).catch(() => {
        this.log('恢复已保存的会话票据失败');
        return false;
      }).finally(() => {
        ctx.restoring = null;
        return this.release(ctx);
      });
    }
    if (!ctx.restoring) return false;
    const restored = await ctx.restoring;
    if (ctx.revoked || this.plans.get(owner)?.get(tabId) !== plan) return false;
    if (ctx.browserConflict) {
      this.cancel(owner,tabId);
      if (!ctx.browserChecked) throw Error('无法核对原区服浏览器中的账号，请稍后重试，原登录未修改');
      throw Error('原区服浏览器中的账号与角色卡不符，已停止打开，原登录未修改');
    }
    if (ctx.continuingLocal) {
      this.loginStep(restored ? 'localReady' : 'localFailed');
      this.log(restored ? '原版登录：已准备本机登录，等待官方验证' : '原版登录：未能恢复本机登录');
    }
    return restored;
  }

  async captureTicket(ctx, ses, qq) {
    qq = normalizeUin(qq);
    if (!qq || !ctx || !ctx.remembered || ctx.legacyBrowser || ctx.switchingZone || ctx.revoked || ctx.unverified.size || !ses?.cookies?.get) return false;
    if (this.live.get(ctx.partition) !== ctx || this.pendingUnlinks.has(ctx.partition)) return false;
    try {
      const cookies = await ses.cookies.get({});
      if (ctx.revoked || ctx.unverified.size || ctx.qq !== qq || this.live.get(ctx.partition) !== ctx ||
          this.pendingUnlinks.has(ctx.partition)) return false;
      const ticket = captureSessionTicket(qq, cookies);
      if (!ticket) return false;
      return this.accounts.saveSessionTicket(qq, ctx.zone, ctx.partition, ticket);
    } catch (_) {
      this.log('保存会话登录票据失败');
      return false;
    }
  }

  async clearStaleTicket(ctx, ses) {
    // A redirect in a different zone cannot prove the original login expired.
    if (ctx?.legacyBrowser || ctx?.sameAccount) {
      if (ctx.continuingLocal && !ctx.revoked && !ctx.switchingZone) {
        this.loginStep('localReturned');
        this.log('原版登录：官方页面要求重新登录');
        try {
          if (this.accounts.retireOriginalSession(ctx.qq, ctx.zone, ctx.partition)) this.changed();
        } catch (_) { this.log('原版登录：无法更新本机验证状态'); }
      }
      return;
    }
    if (ctx?.remembered && !ctx.switchingZone && ctx.qq && ctx.zone) {
      try { this.accounts.saveSessionTicket(ctx.qq, ctx.zone, ctx.partition, null); }
      catch (_) { this.log('清理失效会话票据失败'); }
    }
    if (!ses?.cookies?.get || !ses?.cookies?.remove) return;
    try {
      for (const cookie of await ses.cookies.get({})) {
        const host = String(cookie.domain || '').replace(/^\./, '');
        if (!/^(?:game\.)?huoying\.qq\.com$/i.test(host)) continue;
        if (!['skey', 'p_skey', 'access_token', 'openid', 'openkey', 'pfkey'].includes(cookie.name)) continue;
        const cookiePath = typeof cookie.path === 'string' && cookie.path.startsWith('/') ? cookie.path : '/';
        await ses.cookies.remove((cookie.secure ? 'https://' : 'http://') + host + cookiePath, cookie.name);
      }
    } catch (_) { /* Fallback navigation proceeds even if stale cookie removal fails. */ }
  }

  disarmForQuit() {
    const clean = [];
    for (const ctx of this.live.values()) {
      if (ctx.remembered && !ctx.revoked && !ctx.unverified.size && !this.pendingUnlinks.has(ctx.partition) &&
          this.accounts.items.some(card => card.browserPartition === ctx.partition)) {
        clean.push(ctx.partition);
      }
    }
    if (!clean.length) return;
    try {
      this.accounts.acknowledgeClears(clean);
    } catch (_) {
      this.log('退出前保存浏览器会话状态失败');
    }
  }

  canFinishReentry(ctx) {
    if (!ctx.returnFrom) return true;
    const card = this.accounts.findZone(ctx.qq, ctx.zone);
    return card?.heldPartition === ctx.returnFrom.partition && !card.browserPartition;
  }

  authorize(owner, partition, url) {
    const plan = [...(this.plans.get(owner)?.values() || [])].find(p =>
      !p.started && !p.ctx.pendingTicket && !p.ctx.restoring && !p.ctx.browserConflict &&
      !p.ctx.revoked && !p.ctx.unverified.size && this.canFinishReentry(p.ctx) && p.ctx.partition === partition && p.url === url);
    if (!plan) return false;
    plan.started = true;
    return true;
  }

  attach(owner, ses, resetRole, onDirect) {
    const plans = this.plans.get(owner);
    if (!plans) return null;
    for (const [tabId, plan] of plans) {
      if (plan.started && this.fromPartition(plan.ctx.partition) === ses) {
        plans.delete(tabId);
        if (!plans.size) this.plans.delete(owner);
        if (plan.ctx.revoked || plan.ctx.unverified.size || !this.canFinishReentry(plan.ctx)) { this.release(plan.ctx); return null; }
        if (resetRole) plan.ctx.resetTabs.add(resetRole);
        if (plan.fallback && onDirect) onDirect(plan.fallback);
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

  markUnverified(ctx, guest) {
    if (ctx.revoked) return false;
    if (!ctx.remembered || ctx.unverified.has(guest)) return true;
    ctx.unverified.add(guest);
    this.loginStep('waiting');
    try {
      // The old browser is already held, so the first navigation changes
      // only the retry target in this window, not the encrypted card.
      if (!ctx.switchingZone && (ctx.verifyingLegacy || this.accounts.holdLogin(ctx.partition, ctx.qq, ctx.zone))) this.changed();
      return true;
    } catch (_) {
      this.log('无法保存待确认的登录状态，已停止登录');
      this.invalidate(ctx);
      return false;
    }
  }

  invalidate(ctx) {
    this.revoke(ctx);
    if (this.accounts.items.some(a => a.browserPartition === ctx.partition || a.heldPartition === ctx.partition)) {
      this.pendingUnlinks.add(ctx.partition);
      this.retryUnlinks();
    }
  }

  confirm(ctx, qq, zone, name, onMatched, guest, route) {
    if (!ctx || ctx.revoked) return false;
    const owner = this.accounts.findZone(qq, zone);
    const mismatch = ctx.fixedRole && ((ctx.qq && ctx.qq !== qq) || (ctx.zone && ctx.zone !== zone));
    if (mismatch) this.loginStep(ctx.qq && ctx.qq !== qq ? 'qqMismatch' : 'zoneMismatch');
    if (mismatch && ctx.qq === qq && (ctx.legacyBrowser || ctx.sameAccount)) {
      // Selecting a different server under the same identity does not sign
      // out the original role or authorize this tab for its automation.
      this.revoke(ctx);
      return false;
    }
    if (mismatch || this.wasRevoked(qq, zone, ctx.remembered, ctx.serial)) {
      // The provider may switch identities within a profile. Do not reopen that profile under the previous role.
      this.invalidate(ctx);
      return false;
    }
    if (ctx.legacyBrowser && !ctx.switchingZone && !linkedLegacyProfile(owner,ctx.partition)) {
      this.invalidate(ctx);
      return false;
    }
    if (!this.canFinishReentry(ctx)) {
      this.revoke(ctx);
      return false;
    }
    ctx.unverified.delete(guest);
    ctx.qq = qq;
    ctx.zone = zone;
    // The provider has already confirmed this role. A failed disk write can be retried
    // without delaying its in-memory features or marking an uncommitted profile as remembered.
    if (onMatched) onMatched();
    const canLink = ctx.remembered && !ctx.switchingZone && !ctx.unverified.size && (!owner?.browserPartition || owner.browserPartition === ctx.partition ||
      this.pendingUnlinks.has(owner.browserPartition));
    const updated = this.accounts.recordRole(qq, zone, name, canLink ? ctx.partition : undefined, route);
    if (ctx.returnFrom && canLink && this.accounts.findZone(qq, zone)?.browserPartition === ctx.partition) {
      this.revoke(ctx.returnFrom);
      delete ctx.returnFrom;
    }
    ctx.verifyingLegacy = false;
    ctx.confirmed = true;
    this.loginStep('confirmed');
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
      if ((remove || ctx.remembered) && (sameRole || ctx.pendingCardId === card.id || ctx.partition === card.browserPartition || ctx.partition === card.heldPartition)) this.revoke(ctx);
    }
    try { this.changed(); }
    finally { this.drain(); }
    return true;
  }

  release(ctx, resetRole, guest) {
    if (!ctx) return;
    if (resetRole) ctx.resetTabs.delete(resetRole);
    if (ctx.unverified.delete(guest) && !ctx.revoked) {
      // A cancelled switch must not erase the source role. Isolate it if
      // the provider took us back to a login page without confirming who.
      if (ctx.sameAccount) {
        try { if (this.accounts.holdLogin(ctx.partition)) this.changed(); }
        catch (_) { this.log('换区后无法保存待确认状态'); this.invalidate(ctx); }
      }
      if (this.accounts.items.some(card => card.heldPartition === ctx.partition)) {
        this.loginStep('retry');
        this.revoke(ctx);
      } else this.invalidate(ctx);
    }
    if (--ctx.uses > 0) return;
    this.live.delete(ctx.partition);
    if (ctx.verifyingLegacy && guest) this.changed();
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
      const card = this.accounts.items.find(item => item.browserPartition === partition || item.heldPartition === partition);
      try {
        // A rejected browser is not a user request to forget the entire QQ.
        if (card) this.accounts.clearLogin(card.id, card.zoneId, false);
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
          this.onLoginIssue?.('loginCleanup');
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
