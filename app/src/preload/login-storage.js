'use strict';
// Preload runs before the official page scripts. Keep IPC private to this scope.
// IndexedDB and existing localStorage remain owned by Chromium's native profile.
function restoreStorage(ipc, page) {
  if (page.top !== page || page.location.protocol !== 'https:' || !/(^|\.)qq\.com$/.test(page.location.hostname)) return;
  try {
    const saved = ipc.sendSync('restore-login-storage',page.location.origin);
    if (!saved) return;
    for (const [name,pairs] of [['localStorage',saved.local],['sessionStorage',saved.session]]) {
      for (const pair of pairs || []) if (Array.isArray(pair) && pair.length===2 && typeof pair[0]==='string' && typeof pair[1]==='string') {
        if (page[name].getItem(pair[0])===null) page[name].setItem(pair[0],pair[1]);
      }
    }
  } catch (_) { /* An unavailable storage area must not block the login page. */ }
}
function installStorageMemory(ipc,page) {
  if(page.top!==page||page.location.origin!=='https://huoying.qq.com')return;
  const collect=()=>{
    try{
      const read=store=>{const pairs=[];let size=0;for(let i=0;i<store.length&&pairs.length<512;i++){
        const key=store.key(i),value=store.getItem(key);size+=key.length+value.length;if(size>524288)break;pairs.push([key,value]);
      }return pairs;};
      const cookies=page.document.cookie.split(';').map(value=>{const at=value.indexOf('=');return {name:value.slice(0,at).trim(),value:value.slice(at+1)};})
        .filter(c=>['openid','access_token','uin','skey'].includes(c.name)).slice(0,8);
      ipc.sendSync('capture-login-storage',page.location.origin,{local:read(page.localStorage),session:read(page.sessionStorage)},cookies);
    }catch(_){ /* Never block normal official navigation on a storage failure. */ }
  };
  page.addEventListener('pagehide',collect);
  page.document.addEventListener('DOMContentLoaded',collect,{once:true});
}
module.exports={restoreStorage,installStorageMemory};
