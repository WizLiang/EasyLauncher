'use strict';
const assets = require('./flash-assets');
const http=require('http'),https=require('https'),zlib=require('zlib'),crypto=require('crypto');
const {VisibilityResource}=require('./visibility-resource'),{patchEntry}=require('./visibility-swf');
const {decodeMovie}=require('./assist-levels-swf'),{inspectRecord}=require('./battle-replays');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function patchPlayerResource(bytes,url){
 const pathname=new URL(url).pathname;
 if(pathname.endsWith('/entry.swf'))return patchEntry(bytes);
 if(pathname.endsWith('/BattlePlugin.swf')){
  const meta=assets.read('battle-player.json');if(hash(bytes)!==meta.original && hash(decodeMovie(bytes))!==meta.decoded)throw Error('当前战斗模块已更新，回放适配需要更新');
  const patched=assets.read('battle-player.swf');if(hash(patched)!==meta.patched)throw Error('回放组件校验失败');return patched;
 }
 let compressed=true,text;try{text=zlib.inflateSync(bytes).toString('utf8');}catch(_){compressed=false;text=bytes.toString('utf8');}
 if(pathname.endsWith('/PluginConfig.xml'))text=text.replace(/<autorun\b[^>]*>[\s\S]*?<\/autorun>/,'<autorun><plugin interface="sound.INarutoSound"/></autorun>').replace(/<startup\b[^>]*>[\s\S]*?<\/startup>/,'<startup/>');
 else if(pathname.endsWith('/BattleConfig.xml'))text=text.replace('</resource>','<link name="easy.largeMme" missionType="5" url="config/user/NinjaLargeMmeCFG.cfg"/></resource>');
 else throw Error('不支持的回放资源');
 return compressed?zlib.deflateSync(Buffer.from(text)):Buffer.from(text);
}
async function openReplay({BrowserWindow,bytes,icon,parent,visible=true,log=()=>{}}){
 // Stop before allocating a server or a window when the player is unavailable.
 assets.read('battle-player.json');
 assets.read('battle-player.swf');
 assets.read('battle-replay.abc');
 const {version}=await inspectRecord(bytes),requests=new Set(),sockets=new Set(),token=crypto.randomBytes(16).toString('hex');let closed=false,adapterError='';
 const server=http.createServer((req,res)=>{
  if(req.method!=='GET'){res.writeHead(405);res.end();return;}
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(pathname==='/crossdomain.xml'){res.setHeader('Content-Type','text/xml');res.end('<cross-domain-policy><allow-access-from domain="*"/><allow-http-request-headers-from domain="*" headers="*"/></cross-domain-policy>');return;}
  if(pathname==='/'+token){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#111;color:white}embed{width:100%;height:100%}#status{position:fixed;top:12px;left:12px;padding:10px 16px;background:#18212ddd;border-radius:8px;font:14px sans-serif;z-index:2}</style><div id="status">正在加载战斗录像…</div><script>function getUin(){return '0'}function debugInstall(){}function checkFlash(){}function onGameReady(){}</script><embed id="movie" type="application/x-shockwave-flash" allowscriptaccess="always" src="https://res.huoying.qq.com/${version}/entry.swf?host=https%3A%2F%2Fres.huoying.qq.com&baseURL=https%3A%2F%2Fgame.huoying.qq.com&zone_id=0&ip=127.0.0.1&port=1&source=replay"></html>`);return;}
  if(!/^\/NarutoBeta[\w.]+\/(assets|config|flash)\/[\w/.[\]%-]+$/.test(pathname)){res.writeHead(404);res.end();return;}
  const remote=https.get('https://res.huoying.qq.com'+pathname,r=>{res.writeHead(r.statusCode,{'Content-Type':r.headers['content-type'] || 'application/octet-stream'});r.pipe(res);});requests.add(remote);remote.setTimeout(30000,()=>remote.destroy());remote.on('close',()=>requests.delete(remote));remote.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.on('aborted',()=>remote.destroy());
 });
 server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const win=new BrowserWindow({width:1300,height:850,title:'战斗回放 · EasyLauncher',icon,parent,show:false,autoHideMenuBar:true,webPreferences:{plugins:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,partition:'replay-'+token}});
 const wc=win.webContents,origin='http://127.0.0.1:'+server.address().port;
 wc.on('new-window',e=>e.preventDefault());wc.on('will-navigate',(e,url)=>{if(url!==origin+'/'+token)e.preventDefault();});
 wc.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{const u=new URL(d.url);cb({cancel:!((u.origin===origin) || (u.hostname==='res.huoying.qq.com' && !u.username && !u.password && !u.port) || (u.hostname==='game.huoying.qq.com' && /\.(png|jpg|gif|swf)$/i.test(u.pathname)))});});
 wc.debugger.attach('1.3');
 const adapter=new VisibilityResource(wc,message=>{log(message);if(/失败/.test(message))adapterError='回放资源适配失败，可能需要更新客户端';},{patterns:['*://res.huoying.qq.com/*/entry.swf*','*://*/flash/core/PluginConfig.xml*','*://*/flash/battle/BattleConfig.xml*','*://*/flash/battle/BattlePlugin.swf*'],target:()=>true,patch:patchPlayerResource});
 const close=()=>{closed=true;adapter.stop();for(const r of requests)r.destroy();for(const socket of sockets)socket.destroy();server.close();};win.once('closed',close);
 const status=text=>!closed && wc.executeJavaScript('document.getElementById("status").textContent='+JSON.stringify(text)).catch(()=>{});
 const call=async(action,value='')=>{if(closed)throw Error('回放窗口已关闭');const result=await wc.executeJavaScript(`(()=>{const m=document.getElementById('movie');return typeof m.easyBattleReplay==='function'?m.easyBattleReplay(${JSON.stringify(action)},${JSON.stringify(value)}):null})()`);return result?JSON.parse(result):null;};
 const pause=()=>new Promise(resolve=>setTimeout(resolve,300));
 try{
  await adapter.ready;await win.loadURL(origin+'/'+token);if(visible)win.show();
  (async()=>{
   try{
    const deadline=Date.now()+120000;let ready;
    while(!closed && Date.now()<deadline){ready=await call('playerReady');if(ready && ready.status==='ok')break;await pause();}
    if(closed)return;if(!ready || ready.status!=='ok')throw Error('回放启动超时，请检查资源连接');
    await call('loadBegin');for(let i=0;i<bytes.length;i+=32768){const r=await call('loadChunk',bytes.subarray(i,i+32768).toString('hex'));if(!r || r.status!=='ok')throw Error('录像读取失败');}
    const played=await call('play');if(!played || played.status!=='ok')throw Error(played && played.message || '无法播放录像');
    let s;while(!closed && Date.now()<deadline){if(adapterError)throw Error(adapterError);s=await call('inspect');if(s && s.replay && s.frame>10)break;await pause();}
    if(closed)return;if(!s || !s.replay || s.frame<=10)throw Error('战斗录像没有正常启动');
    await wc.executeJavaScript('document.getElementById("status").remove()');
   }catch(e){if(!closed){status('无法播放：'+e.message);log('战斗回放：'+e.message);}}
  })();
  return win;
 }catch(e){win.destroy();throw e;}
}
module.exports={openReplay,patchPlayerResource};
