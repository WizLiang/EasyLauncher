'use strict';
function secureHallFrame(value) {
  try {
    const url=new URL(value);
    if(url.protocol!=='http:' || url.hostname!=='huoying.qq.com' || url.port || url.username || url.password || !/^\/webgame_login\/qqgame\/(?:index\.s?html?)?$/.test(url.pathname))return null;
    url.protocol='https:';return url.href;
  }catch(_){return null;}
}
// Single owner of onBeforeRequest: future resource features must join this router.
class RequestRouter {
  constructor(videoCache) { this.videoCache = videoCache; this.sessions = new WeakSet(); this.policy = null; }
  attach(session) {
    if (this.sessions.has(session)) return;
    const urls = this.policy ? ['http://*/*', 'https://*/*'] : [
      'https://res.huoying.qq.com/NarutoBeta*/assets/battle/video/*.flv*',
      'http://huoying.qq.com/webgame_login/qqgame/*',
    ];
    session.webRequest.onBeforeRequest({ urls }, (details, callback) => {
      // Internal policy hook lets isolated QA replace network access through the same single listener.
      if (this.policy) { callback(this.policy(details)); return; }
      let redirectURL=secureHallFrame(details.url);
      try { if(!redirectURL)redirectURL = this.videoCache && this.videoCache.match(details.url); } catch (_) {}
      callback(redirectURL ? { redirectURL } : {});
    });
    this.sessions.add(session);
  }
}
module.exports = { RequestRouter, secureHallFrame };
