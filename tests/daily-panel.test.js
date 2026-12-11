'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');

const browser = process.env.CHROME_BIN || [
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'
].find(file => fs.existsSync(file));

test('daily choices open, save typed values, cancel and lock in the renderer', {
  skip: !browser && 'Set CHROME_BIN to a Chromium-based browser to run the renderer test'
}, t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-daily-choices-'));
  t.after(() => fs.rmSync(profile, {recursive:true, force:true, maxRetries:3}));
  const page = pathToFileURL(path.join(__dirname, 'fixtures', 'daily-choices.html'));
  const run = spawnSync(browser, ['--headless', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--user-data-dir=' + profile, '--virtual-time-budget=3000', '--dump-dom', page.href],
  {encoding:'utf8', timeout:30000});
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.match(/<output id="result">([^<]+)<\/output>/)?.[1], 'passed');
});
