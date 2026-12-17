'use strict';
const {execFile}=require('child_process');
const {existsSync}=require('fs');
// Windows allows the shell/taskbar and application colour modes to differ.
function readSystemDark(nativeTheme,platform=process.platform,run=execFile){
 if(platform!=='win32')return Promise.resolve(nativeTheme.shouldUseDarkColors);
 return new Promise(resolve=>run('reg.exe',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize','/v','SystemUsesLightTheme'],{windowsHide:true,timeout:2000},(error,stdout)=>{
  const match=!error && /SystemUsesLightTheme\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(stdout);
  resolve(match?parseInt(match[1],16)===0:nativeTheme.shouldUseDarkColors);
 }));
}
function windowIconPath(resource, dark, platform=process.platform) {
 if (platform === 'win32') {
  const star = resource('icons', 'CommunityStar.ico');
  if (existsSync(star)) return star;
  const tile = resource('icons', 'EasyLauncher-app.ico');
  if (existsSync(tile)) return tile;
 }
 return resource('icons', dark ? 'EasyLauncher-dark.png' : 'EasyLauncher.png');
}
function trayIconPath(resource, dark, wine = require('./wine-compat').runningInWine) {
 const star = resource('icons', wine ? 'CommunityStar.ico' : 'CommunityStar-Tray.png');
 if (existsSync(star)) return star;
 // Wine's Windows theme does not describe the host desktop panel.
 if (wine) {
  const tile = resource('icons', 'EasyLauncher-app.ico');
  if (existsSync(tile)) return tile;
 }
 return resource('icons', dark ? 'Tray-dark.png' : 'Tray.png');
}
class SystemIcons {
 constructor(nativeTheme,resource,read=()=>readSystemDark(nativeTheme)){
  Object.assign(this,{nativeTheme,resource,read});this.dark=nativeTheme.shouldUseDarkColors;this.windows=new Set();this.revision=0;
  this.updated=()=>{clearTimeout(this.timer);this.timer=setTimeout(()=>{this.refresh();},75);};nativeTheme.on('updated',this.updated);this.ready=this.refresh();
 }
 path(tray=false){
  return tray ? trayIconPath(this.resource, this.dark) : windowIconPath(this.resource, this.dark);
 }
 applyWindow(win){
  const icon = this.path();
  win.setIcon(icon);
  if (process.platform === 'win32' && typeof win.setAppDetails === 'function') {
   const appIconPath = icon.endsWith('.ico') ? icon : this.resource('icons', this.dark ? 'EasyLauncher-dark.ico' : 'EasyLauncher.ico');
   win.setAppDetails({appId:'com.easylauncher.desktop', appIconPath, appIconIndex:0});
  }
 }
 addWindow(win){this.windows.add(win);this.applyWindow(win);if(process.platform==='win32' && typeof win.hookWindowMessage==='function')win.hookWindowMessage(0x001a,this.updated);win.once('closed',()=>this.windows.delete(win));}
 setTray(tray){this.tray=tray;tray.setImage(this.path(true));}
 async refresh(){const revision=++this.revision;let dark;try{dark=await this.read();}catch(_){dark=this.nativeTheme.shouldUseDarkColors;}if(this.disposed || revision!==this.revision)return;this.dark=!!dark;
  for(const win of this.windows)if(!win.isDestroyed())this.applyWindow(win);
  if(this.tray && !this.tray.isDestroyed())this.tray.setImage(this.path(true));
 }
 dispose(){this.disposed=true;clearTimeout(this.timer);this.nativeTheme.removeListener('updated',this.updated);for(const win of this.windows)if(!win.isDestroyed() && typeof win.unhookWindowMessage==='function')win.unhookWindowMessage(0x001a);this.windows.clear();this.tray=null;}
}
module.exports={SystemIcons,readSystemDark,windowIconPath,trayIconPath};
