'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('node:assert/strict');
const test = require('node:test');

test('Wine tray has a symmetric 12px native clip without holes or transparent padding', () => {
  const source = fs.readFileSync(require.resolve('../app/src/main/tray-menu'), 'utf8');
  const region = vm.runInNewContext(source.slice(source.indexOf('function roundedRegion'), source.indexOf('module.exports')) + 'roundedRegion');
  const rows = region(210, 122, 12);
  for (const {x,y,width,height} of rows) {
    assert.ok([x,y,width,height].every(Number.isInteger));
    assert.ok(width > 0 && height > 0);
    assert.ok(x >= 0 && x + width <= 210);
    assert.ok(y >= 0 && y + height <= 122);
  }
  for (let y = 0; y < 122; y++) {
    const matches = rows.filter(row => row.y <= y && y < row.y + row.height);
    assert.equal(matches.length, 1);
    const row = matches[0];
    assert.equal(row.x * 2 + row.width, 210);
    assert.equal(row.x, rows.find(r => r.y <= 121-y && 121-y < r.y+r.height).x);
    if (!y) assert.ok(row.x > 0);
    if (y >= 12 && y < 110) assert.equal(row.width, 210);
  }
});

test('Wine uses a rounded outline when native clipping is absent or fails', () => {
  const { EventEmitter } = require('node:events');
  const source = fs.readFileSync(require.resolve('../app/src/main/tray-menu'), 'utf8');
  for (const [wine,shape,expected] of [
    [true,undefined,'outlined'], [true,()=>{throw Error('unsupported');},'outlined'],
    [true,()=>{},'clipped'], [false,undefined,'transparent']
  ]) {
    const tray = new EventEmitter(), ipcMain = new EventEmitter();
    let options, panel;
    class BrowserWindow extends EventEmitter {
      constructor(opts) {
        super();
        options = opts;
        this.setShape = shape;
        this.webContents = new EventEmitter();
      }
      setMenu() {}
      loadFile(file, opts) { panel = opts.query.panel; }
      isDestroyed() { return false; }
      destroy() { this.emit('closed'); }
    }
    const sandbox = {module:{}, __dirname, require:name=>name==='electron' ?
      {BrowserWindow,ipcMain} : name==='./wine-compat' ? {runningInWine:wine} : require(name)};
    vm.runInNewContext(source,sandbox);
    const menu = sandbox.module.exports({tray});
    tray.emit('right-click');
    assert.equal(panel, expected);
    assert.equal(options.transparent, !wine);
    assert.equal(options.width, wine ? 210 : 218);
    assert.equal(options.height, wine ? 122 : 140);
    menu.destroy();
  }
});
