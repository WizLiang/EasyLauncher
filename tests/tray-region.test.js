'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('node:assert/strict');
const test = require('node:test');

test('Wine tray has a symmetric 12px native clip without holes or transparent padding', () => {
  const source = fs.readFileSync(require.resolve('../app/src/main/tray-menu'), 'utf8');
  const region = vm.runInNewContext(source.slice(source.indexOf('function roundedRegion'), source.indexOf('module.exports')) + 'roundedRegion');
  const rows = region(210, 122, 12);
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
