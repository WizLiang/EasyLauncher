'use strict';
const { normalizeUin, SELECT } = require('./credentials');

function qqDomain(domain) { return /(^|\.)qq\.com$/.test(String(domain || '').replace(/^\./, '').toLowerCase()); }
function cookieDetails(cookie, now = Date.now() / 1000) {
  if (!cookie || !qqDomain(cookie.domain) || typeof cookie.name !== 'string' || !cookie.name || typeof cookie.value !== 'string') return null;
  if (cookie.value.length > 65536 || /[\r\n]/.test(cookie.domain) || (Number.isFinite(cookie.expirationDate) && cookie.expirationDate <= now)) return null;
  const host = cookie.domain.replace(/^\./, '');
  const item = {url:(cookie.secure ? 'https://' : 'http://') + host + (cookie.path || '/'), name:cookie.name, value:cookie.value,
    path:cookie.path || '/', secure:!!cookie.secure, httpOnly:!!cookie.httpOnly};
  if (!cookie.hostOnly) item.domain = cookie.domain;
  if (Number.isFinite(cookie.expirationDate)) item.expirationDate = cookie.expirationDate;
  if (['unspecified','no_restriction','lax','strict'].includes(cookie.sameSite)) item.sameSite = cookie.sameSite;
  return item;
}
function authPair(cookies) {
  const scoped = cookies.filter(c => {
    const host=c.domain.replace(/^\./,''); return host==='huoying.qq.com' || 'huoying.qq.com'.endsWith('.'+host);
  }).sort((a,b)=>b.domain.length-a.domain.length);
  const find = name => { const c = scoped.find(c => c.name === name && c.value); return c && c.value; };
  const openid = find('openid'), token = find('access_token');
  if (openid && token) return JSON.stringify(['qc',openid,token]);
  const uin = normalizeUin(find('uin')), skey = find('skey');
  return uin && skey ? JSON.stringify(['qq',uin,skey]) : '';
}
// The game's official ClearInvaildCookie() removes .qq.com/uin when QC starts.
// The hall still requires an identifier alongside its existing signed tickets.
// Reuse the verified hall p_uin only within its original domain; never widen a
// ticket's scope, fabricate a ticket, extend its lifetime, or change another QQ.
function hallIdentityCookie(cookies, qq) {
  qq=normalizeUin(qq);if(!qq)return null;
  const usable=cookies.filter(c=>cookieDetails(c));
  const hall=usable.filter(c=>c.domain.replace(/^\./,'')==='minigame.qq.com' && !c.hostOnly && (c.path||'/')==='/');
  const identity=hall.find(c=>c.name==='p_uin' && normalizeUin(c.value)===qq);
  if(!identity || !hall.some(c=>c.name==='p_skey' && c.value))return null;
  const uins=usable.filter(c=>c.name==='uin' && ['qq.com','minigame.qq.com'].includes(c.domain.replace(/^\./,'')) && (c.path||'/')==='/');
  if(uins.length)return null; // Keep existing identities, including mismatches, unchanged.
  return cookieDetails({...identity,name:'uin'});
}
function storageOrigin(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && qqDomain(u.hostname) ? u.origin : ''; } catch (_) { return ''; }
}
function readStorage() {
  const read = store => { const pairs = []; let size = 0;
    for (let i=0;i<store.length && pairs.length<512;i++) { const key=store.key(i), value=store.getItem(key); size+=key.length+value.length; if(size>524288)break; pairs.push([key,value]); }
    return pairs;
  };
  return {local:read(localStorage),session:read(sessionStorage)};
}
// This snapshot supplements Chromium's persistent profile. In particular, Chromium
// normally discards session cookies when its process exits. Never invent deadlines.
class LoginEnvironments {
  constructor(vault, log = () => {}) {
    this.vault = vault; this.log = log;
    const stored = vault.read();
    if (!Array.isArray(stored) && (!stored || stored.format !== 1 || !stored.logins)) throw new Error('QQ 登录环境数据格式无效，原文件未覆盖');
    this.logins = Array.isArray(stored) ? {} : stored.logins;
    this.originalProfiles=new WeakSet();this.partitionNames=new WeakMap();this.monitors = new Map(); this.restored = new WeakMap(); this.restores = new WeakMap(); this.epochs = new Map(); this.clearedPairs = new Map();
  }
  write() { this.vault.write({format:1,logins:this.logins}); }
  has(qq) { return !!this.logins[normalizeUin(qq)]; }
  registerSession(ses,partition){if(this.validPartition(partition))this.partitionNames.set(ses,partition);}
  validPartition(p){return typeof p==='string' && /^persist:(?:game-\d+-\d+(?:-[\w-]+)?|qq-\d{5,12}-zone-(?:\d+|default))$/.test(p);}
  profileFor(qq,zone){const saved=this.logins[normalizeUin(qq)],p=saved&&saved.profiles&&saved.profiles[String(zone)];return this.validPartition(p)?p:null;}
  bindProfile(guest,qq,zone){
    qq=normalizeUin(qq);zone=String(zone);const partition=this.partitionNames.get(guest.session),saved=this.logins[qq];
    if(!saved||!this.validPartition(partition)||!/^\d{1,8}$/.test(zone))return false;
    const next={...this.logins};
    // One partition has one confirmed owner and one game target. Do not turn
    // sibling zones into shared Flash processes or carry a different QQ's state.
    for(const [owner,record]of Object.entries(next)){
      const profiles={...(record.profiles||{})};
      for(const [server,p]of Object.entries(profiles))if(p===partition)delete profiles[server];
      next[owner]={...record,profiles};
    }
    next[qq].profiles[zone]=partition;
    if(JSON.stringify(next)===JSON.stringify(this.logins))return false;
    this.vault.write({format:1,logins:next});this.logins=next;return true;
  }
  matches(qq, cookies) { const saved=this.logins[normalizeUin(qq)];return !!saved && !!saved.pair && saved.pair===authPair(cookies); }
  track(guest) {
    let monitor = this.monitors.get(guest.session);
    if (!monitor) {
      const ses = guest.session;
      monitor = {session:ses,qq:'',pair:'',timer:null,pending:Promise.resolve(),guests:new Set(),staged:new Map()};
      monitor.listener = () => {
        clearTimeout(monitor.timer);
        monitor.timer = setTimeout(() => this.capture(monitor), 350);
      };
      ses.cookies.on('changed', monitor.listener);
      this.monitors.set(ses, monitor);
    }
    if (!monitor.guests.has(guest)) {
      monitor.guests.add(guest);
      if (typeof guest.once==='function') guest.once('destroyed',()=>monitor.guests.delete(guest));
    }
    return monitor;
  }
  async stageStorage(guest, origin, value, pageCookies) {
    if(origin!=='https://huoying.qq.com'||!value||!Array.isArray(pageCookies)||pageCookies.length>8||guest.isDestroyed())return false;
    const storage={};let size=0;
    for(const name of ['local','session']){
      if(!Array.isArray(value[name])||value[name].length>512)return false;
      storage[name]=[];
      for(const pair of value[name]){
        if(!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!=='string'))return false;
        size+=pair[0].length+pair[1].length;if(size>1048576)return false;
        storage[name].push(pair.slice());
      }
    }
    const claimed=authPair(pageCookies.filter(c=>c&&typeof c.name==='string'&&typeof c.value==='string').map(c=>({...c,domain:'.huoying.qq.com'})));
    if(!claimed)return false;
    const monitor=this.track(guest),actual=authPair(await guest.session.cookies.get({url:SELECT}));
    if(guest.isDestroyed()||claimed!==actual)return false;
    // Unidentified selection pages are kept in RAM only. A later authenticated
    // player must establish QQ ownership before this storage can reach the vault.
    monitor.staged.set(origin,{pair:actual,storage});
    if(monitor.qq&&monitor.pair===actual)await this.capture(monitor);
    return true;
  }
  // Only call after the selection controller or the authenticated Flash player
  // has established the QQ identity; a navigation URL alone is not authentication.
  async authorize(guest, qq) {
    qq = normalizeUin(qq);
    if (!qq || guest.isDestroyed()) return;
    const monitor=this.track(guest);
    const cookies = await monitor.session.cookies.get({url:SELECT});
    if (guest.isDestroyed()) return;
    const pair = authPair(cookies); if (!pair) return;
    if (this.clearedPairs.get(qq) === pair) return;
    const previous = this.logins[qq];
    // An older sibling tab must not roll a newly issued login back to its old token.
    if (monitor.qq === qq && monitor.pair === pair && previous && previous.pair !== pair) return;
    monitor.qq = qq; monitor.pair = pair; monitor.guests.add(guest);
    await this.capture(monitor);
    return this.matches(qq,cookies);
  }
  capture(monitor) {
    const qq = monitor.qq, pair = monitor.pair, epoch = this.epochs.get(qq) || 0;
    if (!qq || !pair) return monitor.pending;
    monitor.pending = monitor.pending.catch(() => {}).then(async () => {
      const cookies = await monitor.session.cookies.get({});
      if (authPair(cookies.filter(c => {
        const host = c.domain.replace(/^\./,''); return 'huoying.qq.com' === host || 'huoying.qq.com'.endsWith('.'+host);
      })) !== pair || monitor.qq !== qq || monitor.pair !== pair || (this.epochs.get(qq) || 0) !== epoch) return;
      const previous = this.logins[qq];
      if (previous && previous.pair !== pair && monitor.savedPair === pair) return;
      const saved = cookies.filter(c => cookieDetails(c)).slice(0,4096);
      const storage = {...(previous && previous.storage || {})};
      for(const [origin,staged] of monitor.staged)if(staged.pair===pair)storage[origin]=staged.storage;
      for (const guest of monitor.guests) {
        if (guest.isDestroyed()) { monitor.guests.delete(guest); continue; }
        const origin = storageOrigin(guest.getURL());
        // Game databases remain in the native profile. Only read small login-page
        // stores, never poll Flash or copy a live LevelDB/IndexedDB directory.
        if (origin !== 'https://huoying.qq.com') continue;
        try {
          const value = await guest.executeJavaScript('(' + readStorage.toString() + ')()');
          if (!guest.isDestroyed() && storageOrigin(guest.getURL())===origin) storage[origin]=value;
        } catch (_) {}
      }
      if (monitor.qq !== qq || monitor.pair !== pair || (this.epochs.get(qq) || 0)!==epoch) return;
      const signature = JSON.stringify({cookies:saved,storage});
      if (!previous || previous.signature !== signature) {
        this.logins[qq] = {cookies:saved,storage,profiles:this.logins[qq]&&this.logins[qq].profiles||{},pair,signature,savedAt:new Date().toISOString()};
        try { this.write(); } catch(error) { if(previous)this.logins[qq]=previous;else delete this.logins[qq];throw error; }
        if (!previous) this.log('QQ 完整网页登录环境已加密保存');
      }
      monitor.savedPair = pair;
      try { await monitor.session.cookies.flushStore(); monitor.session.flushStorageData(); } catch (_) {}
    }).catch(() => this.log('QQ 登录环境保存失败，未记录敏感信息'));
    return monitor.pending;
  }
  restore(ses, qq, options = {}) {
    const task=(this.restores.get(ses)||Promise.resolve()).catch(()=>{}).then(async()=>{
      const restored=await this.restoreIdle(ses,qq);
      if(restored && options.entry==='qqgame') {
        const monitor=this.monitors.get(ses);
        if(!monitor || ![...monitor.guests].some(guest=>!guest.isDestroyed())) {
          const identity=hallIdentityCookie(await ses.cookies.get({}),qq);
          if(identity)await ses.cookies.set(identity);
        }
      }
      return restored;
    });
    this.restores.set(ses,task);return task;
  }
  async restoreIdle(ses, qq) {
    qq = normalizeUin(qq); let saved = this.logins[qq];
    if (!saved) return false;
    const partition=this.partitionNames.get(ses);
    if(partition && Object.values(saved.profiles||{}).includes(partition)){
      // Continue the original browser profile. Keep persistent cookies and all
      // origins' databases; only recover missing session cookies after exit.
      const present=await ses.cookies.get({});
      for(const cookie of saved.cookies||[]){
        if(Number.isFinite(cookie.expirationDate))continue;
        if(present.some(c=>c.name===cookie.name&&c.domain===cookie.domain&&(c.path||'/')===(cookie.path||'/')))continue;
        const item=cookieDetails(cookie);if(item)await ses.cookies.set(item);
      }
      this.originalProfiles.add(ses);this.restored.set(ses,qq);return true;
    }
    // Do not replace a live session's state while a sibling tab is using it.
    const monitor=this.monitors.get(ses);
    const live=()=>monitor && [...monitor.guests].some(guest=>!guest.isDestroyed());
    if (live()) { this.restored.set(ses,qq); return true; }
    if (monitor) {
      // A monitor outlives its closed tabs. It is not evidence of a live game.
      monitor.qq='';monitor.pair='';monitor.savedPair='';clearTimeout(monitor.timer);
      await monitor.pending;
      if(live()){this.restored.set(ses,qq);return true;}
      saved=this.logins[qq];if(!saved)return false;
    }
    // A dormant zone can retain older domain/path variants that would shadow
    // the shared login. Replace QQ cookies only in this unused target partition.
    if (ses.cookies.get && ses.cookies.remove) {
      for (const cookie of await ses.cookies.get({})) if(qqDomain(cookie.domain)) {
        await ses.cookies.remove((cookie.secure?'https://':'http://')+cookie.domain.replace(/^\./,'')+(cookie.path||'/'),cookie.name);
      }
    }
    let failures = 0;
    for (const cookie of saved.cookies || []) {
      const item = cookieDetails(cookie); if (!item) continue;
      try { await ses.cookies.set(item); } catch (_) { failures++; }
    }
    this.restored.set(ses, qq);
    if (failures) this.log('部分 QQ 网页 Cookie 未能恢复，将由官方页面重新获取');
    return true;
  }
  storageFor(ses, url) {
    const qq=this.restored.get(ses), origin=storageOrigin(url), saved=qq && this.logins[qq];
    const value=origin && saved && saved.storage && saved.storage[origin] || null;
    return value && this.originalProfiles.has(ses)?{local:[],session:value.session}:value;
  }
  clear(qq) {
    qq = normalizeUin(qq); if (!qq) return;
    const previous=this.logins[qq];
    if (previous) {
      const next={...this.logins};delete next[qq];
      this.vault.write({format:1,logins:next});this.logins=next;
      this.clearedPairs.set(qq,previous.pair);
    }
    this.epochs.set(qq,(this.epochs.get(qq) || 0)+1);
    for (const monitor of this.monitors.values()) if (monitor.qq === qq) {
      monitor.qq = ''; monitor.pair = ''; clearTimeout(monitor.timer);
    }
  }
  async flush() { await Promise.all([...this.monitors.values()].map(m => this.capture(m))); }
  stop() {
    for (const monitor of this.monitors.values()) { clearTimeout(monitor.timer); monitor.session.cookies.removeListener('changed',monitor.listener); }
    this.monitors.clear();
  }
}
module.exports = {LoginEnvironments, cookieDetails, authPair, storageOrigin, hallIdentityCookie};
