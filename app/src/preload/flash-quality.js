'use strict';

// Runs in the page's main world, including game iframes. No Node APIs are exposed to page scripts.
function installCrewRefresh(page) {
  if ('elCrewAgain' in page) return;
  const original=page.location.href;
  let scheduled=false,disposed=false;
  page.addEventListener('pagehide',()=>{disposed=true;},{once:true});
  page.elCrewAgain=()=>{
    if(scheduled||disposed||page.location.href!==original)return;
    const url=new URL(original);
    const servers=url.searchParams.getAll('sServerID'), zones=url.searchParams.getAll('zone_id');
    const zone=servers[0]??zones[0];
    if(url.origin!=='https://game.huoying.qq.com'||url.username||url.password||url.pathname!=='/main.html'||
       servers.length>1||zones.length>1||zones.some(value=>value!==zone)||!/^[1-9]\d{0,7}$/.test(zone)){
      if(typeof page.reLoginGame==='function')return page.reLoginGame();
      return;
    }
    scheduled=true;
    page.setTimeout(()=>{
      if(disposed||page.location.href!==original)return;
      try { page.console?.info('EasyLauncher:crew-refresh'); } catch (_) { /* optional signal */ }
      page.location.reload();
    },150);
  };
}
function installFlashQuality(initialQuality, requestedMode) {
  if (window.__easyLauncherFlashQuality) { window.__easyLauncherFlashQuality.set(initialQuality); return; }
  let quality = normalize(initialQuality);
  const renderMode = ['direct', 'gpu'].includes(requestedMode) ? requestedMode : null;
  const nativeSet = Element.prototype.setAttribute;
  const timers = new Map();
  const renderModePrepared = new WeakSet();
  let prepared = new WeakSet(), finished = new WeakSet(), found = false;
  const restoreHooks = [];
  function complete() {
    if (!found || document.readyState === 'loading' || timers.size) return;
    observer.disconnect();
    for (const restore of restoreHooks.splice(0)) restore();
  }
  function parameters(element) {
    if (prepared.has(element)) return;
    prepared.add(element);
    nativeSet.call(element,'quality',quality);
    if (!renderMode || renderModePrepared.has(element)) return;
    renderModePrepared.add(element);
    nativeSet.call(element, 'wmode', renderMode);
    if(element.tagName==='OBJECT'){
      let param=Array.from(element.children).find(child=>child.tagName==='PARAM' && /^wmode$/i.test(child.getAttribute('name')||''));
      if(!param){param=document.createElement('param');nativeSet.call(param,'name','wmode');element.appendChild(param);}
      nativeSet.call(param, 'value', renderMode);
    }
  }
  function normalize(value) { return ['low', 'medium', 'high'].includes(value) ? value : 'high'; }
  function prepare(element) {
    if (!element || element.nodeType !== 1) return;
    if (/^(EMBED|OBJECT)$/.test(element.tagName)) parameters(element);
    else if (element.tagName === 'PARAM') prepareParam(element);
    for (const child of element.querySelectorAll('embed,object,param')) {
      if (child.tagName === 'PARAM') prepareParam(child);
      else parameters(child);
    }
  }
  function prepareParam(param) {
    const name = (param.getAttribute('name') || '').toLowerCase();
    if (name === 'quality') nativeSet.call(param, 'value', quality);
    if (name === 'wmode' && renderMode && param.getAttribute('value') !== renderMode) {
      nativeSet.call(param, 'value', renderMode);
    }
  }
  function runtime(element) {
    // Flash's scripting API updates the running movie; changing DOM attributes alone does not.
    try {
      if (typeof element.SetVariable !== 'function') return false;
      if (typeof element.PercentLoaded === 'function' && element.PercentLoaded() < 100) return false;
      element.SetVariable('_quality', quality.toUpperCase());
      // PPAPI GetVariable does not expose this native property reliably; the integration SWF reads it itself.
      return true;
    } catch (_) { return false; }
  }
  function settle(element) {
    if (finished.has(element) || timers.has(element)) return;
    found = true;
    if (runtime(element)) { finished.add(element); return; }
    let attempts = 0;
    const timer = setInterval(() => {
      if (!element.isConnected || runtime(element) || ++attempts >= 120) {
        finished.add(element); clearInterval(timer); timers.delete(element); complete();
      }
    }, 500);
    timers.set(element, timer);
  }
  function refresh() {
    for (const element of document.querySelectorAll('embed,object')) { prepare(element); settle(element); }
    complete();
  }
  function rewrite(html) {
    if (typeof html !== 'string') return html;
    return html.replace(/<(embed|object)\b([^>]*)>/gi, (_all, tag, attrs) => {
      attrs = attrs.replace(/\s+quality\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/\s*\/$/, '');
      if (renderMode) attrs = attrs.replace(/\s+wmode\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '') + ' wmode="' + renderMode + '"';
      return '<' + tag + attrs + ' quality="' + quality + '">';
    }).replace(/<param\b([^>]*)>/gi, (all, attrs) => {
      const match = /\sname\s*=\s*(?:"(quality|wmode)"|'(quality|wmode)'|(quality|wmode)(?=\s|\/|$))/i.exec(attrs);
      if (!match) return all;
      const name = (match[1] || match[2] || match[3]).toLowerCase();
      const value = name === 'quality' ? quality : renderMode;
      if (!value) return all;
      return '<param' + attrs.replace(/\s+value\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/\s*\/$/, '') + ' value="' + value + '">';
    });
  }
  Element.prototype.setAttribute = function (name, value) {
    if (finished.has(this) || finished.has(this.parentElement)) return nativeSet.call(this, name, value);
    const key = String(name).toLowerCase();
    if (/^(EMBED|OBJECT)$/.test(this.tagName)) {
      if (key === 'quality') value = quality;
      else nativeSet.call(this, 'quality', quality);
      if (renderMode) {
        if (key === 'wmode') value = renderMode;
        else nativeSet.call(this, 'wmode', renderMode);
      }
    }
    if (this.tagName === 'PARAM' && key === 'value' && /^quality$/i.test(this.getAttribute('name') || '')) value = quality;
    if (renderMode && this.tagName === 'PARAM' && key === 'value' && /^wmode$/i.test(this.getAttribute('name') || '')) value = renderMode;
    return nativeSet.call(this, name, value);
  };
  const setAttributeHook = Element.prototype.setAttribute;
  restoreHooks.push(() => { if (Element.prototype.setAttribute === setAttributeHook) Element.prototype.setAttribute = nativeSet; });
  for (const name of ['appendChild', 'insertBefore', 'replaceChild']) {
    const original = Node.prototype[name];
    Node.prototype[name] = function (node, ...args) {
      if (node && node.nodeType === 11) for (const child of node.children) prepare(child);
      else prepare(node);
      return original.call(this, node, ...args);
    };
    const hook = Node.prototype[name];
    restoreHooks.push(() => { if (Node.prototype[name] === hook) Node.prototype[name] = original; });
  }
  for (const property of ['innerHTML', 'outerHTML']) {
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, property);
    if (descriptor && descriptor.set) {
      const setter = function (value) { descriptor.set.call(this, rewrite(value)); };
      Object.defineProperty(Element.prototype, property, { ...descriptor, set: setter });
      restoreHooks.push(() => {
        if (Object.getOwnPropertyDescriptor(Element.prototype, property).set === setter) Object.defineProperty(Element.prototype, property, descriptor);
      });
    }
  }
  const insert = Element.prototype.insertAdjacentHTML;
  Element.prototype.insertAdjacentHTML = function (position, html) { return insert.call(this, position, rewrite(html)); };
  const insertHook = Element.prototype.insertAdjacentHTML;
  restoreHooks.push(() => { if (Element.prototype.insertAdjacentHTML === insertHook) Element.prototype.insertAdjacentHTML = insert; });
  for (const name of ['write', 'writeln']) {
    const original = Document.prototype[name];
    Document.prototype[name] = function (...args) { return original.apply(this, args.map(value => rewrite(String(value)))); };
    const hook = Document.prototype[name];
    restoreHooks.push(() => { if (Document.prototype[name] === hook) Document.prototype[name] = original; });
  }
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      prepare(node);
      if (/^(EMBED|OBJECT)$/.test(node.tagName)) settle(node);
      for (const movie of node.querySelectorAll('embed,object')) settle(movie);
    }
    complete();
  });
  observer.observe(document, { childList: true, subtree: true });
  window.__easyLauncherFlashQuality = {
    set(value) {
      const next = normalize(value);
      if (next === quality) return;
      quality = next; prepared = new WeakSet(); finished = new WeakSet();
      observer.observe(document, { childList: true, subtree: true });
      refresh();
    },
    get() { return quality; }
  };
  document.addEventListener('DOMContentLoaded', refresh, { once: true });
  window.addEventListener('pagehide', () => {
    observer.disconnect();
    for (const timer of timers.values()) clearInterval(timer);
    timers.clear();
    for (const restore of restoreHooks.splice(0)) restore();
  }, { once: true });
  refresh();
}

if (typeof module !== 'undefined') module.exports = { installFlashQuality, installCrewRefresh };
if (typeof process !== 'undefined' && process.type === 'renderer') {
  const settings = require('electron').ipcRenderer.sendSync('get-flash-preload-settings');
  if (settings && location.hostname==='game.huoying.qq.com') installCrewRefresh(window);
  if (settings) installFlashQuality(settings.quality, settings.renderMode);
}
