'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {windowIconPath} = require('../app/src/main/system-icons');

test('Windows uses the original backed taskbar icon in both themes and falls back when missing', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-icons-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const resource = (...parts) => path.join(dir, ...parts);
  fs.mkdirSync(resource('icons'));
  assert.equal(windowIconPath(resource, false, 'win32'), resource('icons', 'EasyLauncher.png'));
  assert.equal(windowIconPath(resource, true, 'win32'), resource('icons', 'EasyLauncher-dark.png'));
  const tile = resource('icons', 'EasyLauncher-app.ico');
  fs.writeFileSync(tile, '');
  for (const dark of [false, true]) assert.equal(windowIconPath(resource, dark, 'win32'), tile);
  assert.equal(windowIconPath(resource, true, 'linux'), resource('icons', 'EasyLauncher-dark.png'));
});

test('only Wine uses a backed tray icon, with the original PNG fallback',t=>{
  const {trayIconPath}=require('../app/src/main/system-icons');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tray-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const resource=(folder,file)=>path.join(dir,file);
  assert.equal(trayIconPath(resource,true,true),path.join(dir,'Tray-dark.png'));
  const tile=path.join(dir,'EasyLauncher-app.ico');
  fs.writeFileSync(tile,'');
  for(const dark of [true,false]){
    assert.equal(trayIconPath(resource,dark,true),tile);
    assert.equal(trayIconPath(resource,dark,false),path.join(dir,dark?'Tray-dark.png':'Tray.png'));
  }
});
