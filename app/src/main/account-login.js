'use strict';
const { SELECT, isSelection, normalizeUin, gameLocation, isQQGameHall } = require('./credentials');
const { authPair } = require('./login-environment');
// Fixed official-page calls only; no generated game URL, DOM click, or token returned by page JS.
function readSelection(zone, enter, expectedQQ, mode = '') {
  if (location.protocol !== 'https:' || location.hostname !== 'huoying.qq.com' || location.port || !/^\/(?:server\/website|webgame_login\/qqgame)\/(?:index\.s?html?)?$/.test(location.pathname)) return null;
  // The portal SDK may require its short-lived UI cache and reject restored QC
  // cookies before calling the game's own login endpoint. Verify against that
  // official endpoint before restoring the selection display; never jump to a game.
  if (mode === 'qq-connect') {
    if (typeof window.selfSaveLoginServerId !== 'function' || !window.milo || !window.milo.cookie) return {status:'loading'};
    if (!window.milo.cookie.get('openid') || !window.milo.cookie.get('access_token')) return {status:'login-required',qq:''};
    if (!enter) return {status:'qq-connect-ready',qq:''};
    if (!/^\d{5,12}$/.test(expectedQQ) || !/^\d{1,8}$/.test(String(zone))) return {status:'identity-unconfirmed',qq:''};
    const server = (window.JSON_server || {})[zone] || (window.all_JSON_server || {})[zone];
    if (!server) return {status:'server-unavailable',qq:''};
    if (String(server.sServerStatus) === '0') return {status:'server-maintenance',qq:''};
    if (enter === 'enter') {
      if(typeof window.QcGameLogin!=='function')return {status:'loading',qq:''};
      const key='__easyLauncherAccountEntry3';
      if(window[key])return {status:window[key],qq:''};
      const original=window.selfSaveLoginServerId;
      let status='login-rejected',verified=false;
      const guarded=function(serverId){
        if(String(serverId)!==String(zone))return {status:-1};
        const result=original.apply(this,arguments);
        if(!result||Number(result.status)!==0)return result;
        const qq=String(result.uin||'').replace(/^o/i,'').replace(/^0+/,'');
        if(qq!==expectedQQ||result.openid!==window.milo.cookie.get('openid')||result.access_token!==window.milo.cookie.get('access_token')){
          status='identity-mismatch';return {status:-1};
        }
        verified=true;status='enter-requested';return result;
      };
      window[key]='enter-pending';window.selfSaveLoginServerId=guarded;
      try{window.QcGameLogin(Number(zone));}catch(_){status=verified?'enter-failed':'login-rejected';}
      finally{if(window.selfSaveLoginServerId===guarded)window.selfSaveLoginServerId=original;}
      window[key]=status;return {status,qq:''};
    }
    if (enter === 'verify' || enter === 'restore-selection') {
      const openid = window.milo.cookie.get('openid'), token = window.milo.cookie.get('access_token');
      const key = '__easyLauncherVerifiedSelection2';
      let verified = window[key];
      if (!verified || verified.openid !== openid || verified.token !== token || verified.qq !== expectedQQ) {
        const attemptKey = '__easyLauncherSelectionAttempt2', previous = window[attemptKey];
        if (previous && previous.openid===openid && previous.token===token && Date.now()-previous.at<15000) return {status:'auth-pending',qq:''};
        window[attemptKey] = {openid,token,at:Date.now()};
        const result = window.selfSaveLoginServerId(Number(zone));
        if (!result || Number(result.status) !== 0) return {status:'login-rejected',qq:''};
        const qq = String(result.uin || '').replace(/^o/i,'').replace(/^0+/,'');
        if (qq !== expectedQQ || result.openid !== openid || result.access_token !== token) return {status:'identity-mismatch',qq:''};
        verified = window[key] = {openid,token,qq};
      }
      if (enter === 'verify') return {status:'login-verified',qq:verified.qq};
      // This is presentation state after real game-server authentication, not an
      // extension of the OAuth token. The original token deadlines stay unchanged.
      let info = null;
      try { info = window.milo.unSerialize(window.milo.cookie.get('IED_LOG_INFO2_QC') || ''); } catch (_) {}
      const now = Math.floor(Date.now()/1000);
      if (info && info.openid === openid && Number.isFinite(Number(info.userLoginTime)) && now-Number(info.userLoginTime)<86400 && Number(info.userLoginTime)<=now+300) return {status:'selection-ready',qq:verified.qq};
      if (typeof window.milo.serialize !== 'function' || typeof window.milo.cookie.set !== 'function') return {status:'display-unavailable',qq:verified.qq};
      const display = {openid,userUin:'',uin:'',nickName:expectedQQ,nickname:expectedQQ,userLoginTime:now,loginType:'qc',logtype:'qc',expires:86400};
      window.milo.cookie.set('IED_LOG_INFO2_QC',window.milo.serialize(display),600,location.hostname,'/');
      return {status:'selection-ready',qq:verified.qq,reload:true};
    }
    return {status:'unsupported-action',qq:''};
  }
  const manager = window.LoginManager;
  if (!manager || typeof manager.checkLogin !== 'function') return { status:'loading' };
  const key = '__easyLauncherQQSelection2';
  const state = window[key] || (window[key] = { checked:false, checking:false, until:0 });
  if (state.checking && Date.now() > state.until) { state.checking = false; state.checked = false; }
  if (!state.checking && Date.now() > state.until) {
    state.checking = true; state.until = Date.now() + 5000;
    try { manager.checkLogin(() => { state.checked = true; state.checking = false; }, () => { state.checked = false; state.checking = false; }); }
    catch (_) { state.checking = false; state.checked = false; }
  }
  let qq = '';
  try { qq = String(manager.getUserUin()).replace(/^o/i,'').replace(/^0+/,''); } catch (_) {}
  if (!/^\d{5,12}$/.test(qq)) qq = '';
  if (!state.checked) return { status:'login-required', qq:'' };
  if (qq && expectedQQ && qq !== expectedQQ) return { status:'identity-mismatch', qq };
  if(enter==='enter'){
    if(!qq||qq!==expectedQQ)return {status:'identity-unconfirmed',qq:''};
    const server=(window.JSON_server||{})[zone]||(window.all_JSON_server||{})[zone];
    if(!/^\d{1,8}$/.test(String(zone))||!server)return {status:'server-unavailable',qq};
    if(String(server.sServerStatus)==='0')return {status:'server-maintenance',qq};
    if(typeof window.loginNew!=='function')return {status:'loading',qq};
    const key='__easyLauncherAccountEntry3';if(window[key])return {status:window[key],qq};
    window[key]='enter-pending';
    try{window.loginNew(Number(zone));window[key]='enter-requested';}catch(_){window[key]='enter-failed';}
    return {status:window[key],qq};
  }
  return { status:'authenticated', qq };
}
class AccountLogin {
  constructor(guest, bridge, environments, expected, changed, log) {
    this.guest=guest;this.bridge=bridge;this.environments=environments;this.expected=expected;
    this.changed=changed;this.log=log;this.stopped=false;this.busy=false;this.lastAuthPair='';this.lastStatus='';this.consumed=false;
    this.timer=setInterval(()=>this.check(),1000);
    guest.on('did-finish-load',()=>this.check());
    for(const event of ['did-navigate','did-frame-navigate'])guest.on(event,(_event,url)=>{if(gameLocation(url))this.consumed=true;});
    guest.once('destroyed',()=>this.stop());
  }
  selectionHost() { return isSelection(this.guest.getURL()) || isQQGameHall(this.guest.getURL()); }
  async check() {
    if(this.stopped||this.busy||this.guest.isDestroyed()||!this.selectionHost())return;
    this.busy=true;
    try {
      const expected=this.expected()||{},targetQQ=normalizeUin(expected.qq);
      let cookies=await this.guest.session.cookies.get({url:SELECT});
      const pair=authPair(cookies),mode=cookies.some(c=>c.name==='openid'&&c.value)?'qq-connect':'';
      // Idle old pages must not recreate cleared data or overwrite a newer login.
      if(this.lastAuthPair&&pair===this.lastAuthPair&&!this.environments.matches(targetQQ,cookies))return;
      for(const contextId of this.bridge.contexts){
        const alive=()=>!this.stopped&&!this.guest.isDestroyed()&&this.selectionHost()&&this.bridge.contexts.has(contextId);
        if(!alive())break;
        const evaluate=async action=>{
          const response=await this.guest.debugger.sendCommand('Runtime.evaluate',{contextId,returnByValue:true,expression:'('+readSelection.toString()+')('+JSON.stringify(expected.zone||'')+','+JSON.stringify(action)+','+JSON.stringify(targetQQ)+','+JSON.stringify(mode)+')'});
          return response.result&&response.result.value;
        };
        const state=await evaluate(false);
        if(!alive())break;
        if(!state||!['authenticated','qq-connect-ready'].includes(state.status)){if(state)this.report(state.status);continue;}
        let qq=normalizeUin(state.qq);
        if(!qq&&targetQQ){
          if(this.environments.matches(targetQQ,cookies))qq=targetQQ;
          else if(mode==='qq-connect'&&expected.zone){
            const verified=await evaluate('verify');
            if(verified&&verified.status==='login-verified')qq=normalizeUin(verified.qq);
            else{if(verified)this.report(verified.status);continue;}
          }
        }
        if(!qq||(targetQQ&&qq!==targetQQ)){this.report('identity-unconfirmed');continue;}
        let display=null;
        const autoEnter=expected.autoEnter===true && !!expected.zone && !this.consumed;
        if(!autoEnter && mode==='qq-connect'&&expected.zone){
          display=await evaluate('restore-selection');
          if(!display||display.status!=='selection-ready'){if(display)this.report(display.status);continue;}
        }
        if(!alive())break;
        const saved=await this.environments.authorize(this.guest,qq);
        if(!alive())break;
        cookies=await this.guest.session.cookies.get({url:SELECT});
        if(saved&&authPair(cookies)!==this.lastAuthPair){this.lastAuthPair=authPair(cookies);this.changed();}
        if(autoEnter){
          const entry=await evaluate('enter');
          if(entry){this.report(entry.status);if(['enter-requested','enter-failed','identity-mismatch','login-rejected'].includes(entry.status))this.consumed=true;}
          break;
        }
        if(display&&display.reload){await this.guest.debugger.sendCommand('Runtime.evaluate',{contextId,expression:'location.reload()'});break;}
      }
    }catch(_){ /* Navigation may destroy the official page's execution context. */ }
    finally{this.busy=false;}
  }
  report(status){
    if(status===this.lastStatus)return;this.lastStatus=status;
    const messages={'identity-mismatch':'官方返回的 QQ 与卡片不符，未自动进入区服','identity-unconfirmed':'选区登录身份尚未确认，等待正常登录','login-rejected':'官方未接受当前登录环境，请重新 QQ 登录','server-unavailable':'官方区服列表尚未就绪，请稍后或手动选择','server-maintenance':'目标区服正在维护，可在官方页面选择其他区服','enter-failed':'官方进服未完成，可在选区页面手动进入','enter-requested':'已通过官方选区流程进入卡片对应区服'};
    if(messages[status])this.log(messages[status]);
  }
  stop(){this.stopped=true;clearInterval(this.timer);}
}
module.exports={AccountLogin,readSelection};
