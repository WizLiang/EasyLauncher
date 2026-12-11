'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const browser = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge']
  .find(file => fs.existsSync(file));

test('launcher exposes every speed choice inline only on Wine, including a saved custom rate', {
  skip: !browser && 'Set CHROME_BIN to a Chromium-based browser to run the renderer test'
}, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-launcher-speed-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const renderer = path.join(tmp, 'renderer');
  fs.cpSync(path.join(__dirname, '../app/src/renderer'), renderer, { recursive: true });
  const home = path.join(renderer, 'launcher.html');
  fs.writeFileSync(home, fs.readFileSync(home, 'utf8').replace('<body>', '<body><script src="fixture.js"></script>'));
  fs.writeFileSync(path.join(renderer, 'fixture.js'), `
    window.easyIPC = {
      on() {}, async invoke(channel) {
        if (channel === 'launcher-state') return {
          version: 'test', runningInWine: location.hash === '#wine', themes: {}, appearance: {mode: 'light'},
          usageNotice: [], settings: {speedMode: 'global', speedToggleRate: 3.5, shortcuts: {}}
        };
      }
    };
    addEventListener('load', () => {
      document.getElementById('assistantPanel').open = true;
      const state = ['speedMode','speedToggleRate','flashChoice'].map(id => {
        const select = document.getElementById(id);
        const visible = Array.from(select.options).filter(option => option.getBoundingClientRect().height > 0);
        return [select.value, select.size, visible.length];
      });
      const output = document.createElement('output');
      output.id = 'observed';
      output.textContent = JSON.stringify(state);
      document.body.append(output);
    });
  `);
  for (const wine of [false, true]) {
    const url = pathToFileURL(home);
    url.hash = wine ? 'wine' : 'windows';
    const run = spawnSync(browser, ['--headless', '--disable-gpu', '--disable-background-networking',
      '--no-first-run', '--user-data-dir=' + path.join(tmp, 'profile'), '--dump-dom', url.href],
    { encoding: 'utf8', timeout: 30000 });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr);
    const match = run.stdout.match(/<output id="observed">([^<]+)<\/output>/);
    assert.ok(match, 'Launcher fixture did not finish');
    const [mode, rate, flash] = JSON.parse(match[1]);
    assert.deepEqual(mode, ['global', wine ? 2 : 0, wine ? 2 : 0]);
    assert.deepEqual(rate, ['3.5', wine ? 7 : 0, wine ? 7 : 0]);
    assert.equal(flash[1], 0);
  }
});
