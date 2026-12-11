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

test('launcher shows platform-specific speed choices and reports a failed mode switch at the selector', {
  skip: !browser && 'Set CHROME_BIN to a Chromium-based browser to run the renderer test'
}, t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-launcher-speed-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const renderer = path.join(tmp, 'renderer');
  fs.cpSync(path.join(__dirname, '../app/src/renderer'), renderer, { recursive: true });
  const home = path.join(renderer, 'launcher.html');
  fs.writeFileSync(home, fs.readFileSync(home, 'utf8').replace('<body>', '<body><script src="fixture.js"></script>'));
  fs.writeFileSync(path.join(renderer, 'fixture.js'), `
    let rejectModeChange = true;
    window.easyIPC = {
      on() {}, async invoke(channel, key, value) {
        if (channel === 'launcher-state') return {
          version: 'test', runningInWine: location.hash === '#wine', themes: {}, appearance: {mode: 'light'},
          usageNotice: [], settings: {speedMode: 'global', speedToggleRate: 3.5, shortcuts: {}}
        };
        if (channel === 'set-setting' && key === 'speedMode') {
          if (rejectModeChange) {
            rejectModeChange = false;
            const prefix = location.hash === '#wine' ? 'Uncaught Error: ' : '';
            throw new Error(prefix + "Error invoking remote method 'set-setting': Error: Simulated mode switch failure");
          }
          return {speedMode: value, speedToggleRate: 3.5, shortcuts: {}};
        }
      }
    };
    addEventListener('load', async () => {
      document.getElementById('assistantPanel').open = true;
      const state = ['speedMode','speedToggleRate','flashChoice'].map(id => {
        const select = document.getElementById(id);
        const visible = Array.from(select.options).filter(option => option.getBoundingClientRect().height > 0);
        return [select.value, select.size, visible.length];
      });
      const mode = document.getElementById('speedMode');
      const feedback = document.getElementById(mode.getAttribute('aria-describedby'));
      async function changeMode() {
        mode.value = 'tab';
        mode.dispatchEvent(new Event('change'));
        await Promise.resolve();
        return [mode.value, feedback?.textContent];
      }
      const failure = await changeMode();
      const retry = await changeMode();
      const output = document.createElement('output');
      output.id = 'observed';
      output.textContent = JSON.stringify({state, failure, retry});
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
    const {state: [mode, rate, flash], failure, retry} = JSON.parse(match[1]);
    assert.deepEqual(mode, ['global', wine ? 2 : 0, wine ? 2 : 0]);
    assert.deepEqual(rate, ['3.5', wine ? 7 : 0, wine ? 7 : 0]);
    assert.equal(flash[1], 0);
    assert.deepEqual(failure, ['global', 'Simulated mode switch failure']);
    assert.deepEqual(retry, ['tab', '']);
  }
});
