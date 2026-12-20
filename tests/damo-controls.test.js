'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { tag } = require('../app/src/main/visibility-swf');
const { readActivityCode, attachDamoControls } = require('../app/src/main/activity-code-swf');
const adapter = require('../app/src/main/damo-adapter.json');

function sample(revision, omit = '') {
  const names = ['DaMoGame', 'MovePointUI', 'mc_progressBar', 'mc_perfect', 'mc_frist',
    'btn_start', 'container_cylinder', 'mc_mouse', 'topPoint', 'bottomPoint',
    'plugin.operatingActivity.daMoTiaoZhan', revision];
  const body = Buffer.concat([Buffer.alloc(5), tag(82, Buffer.from(names.filter(x => x !== omit).join('\0'))), Buffer.alloc(2)]);
  const header = Buffer.from('FWS\x0b\0\0\0\0', 'binary');
  header.writeUInt32LE(8 + body.length, 4);
  return Buffer.concat([header, body]);
}

test('Damo adapter follows compatible controls and preserves the original activity', () => {
  const source = fs.readFileSync(require.resolve('../scripts/activity/EasyDamo.hx'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(createHash('sha256').update(source).digest('hex'), adapter.source);
  for (const rev of ['a','b']) {
    const bytes = sample(rev);
    const output = attachDamoControls(bytes);
    const { code } = readActivityCode(output);
    assert.equal(code.length, 2);
    assert.ok(code[0].data.includes(Buffer.from(adapter.abc, 'base64')));
    assert.deepEqual(code[1].data, readActivityCode(bytes).code[0].data);
    assert.equal(attachDamoControls(output), null);
  }
  assert.equal(attachDamoControls(sample('a', 'mc_perfect')), null);
  assert.equal(attachDamoControls(Buffer.alloc(16)), null);
});

test('Damo keeps displaced cylinders in reach but ignores ejected ones', t => {
  const { spawnSync, execFileSync } = require('node:child_process');
  if (spawnSync('haxe', ['--version']).error?.code === 'ENOENT') return t.skip('requires Haxe');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'damo-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const source = fs.readFileSync(require.resolve('../scripts/activity/EasyDamo.hx'), 'utf8');
  const method = source.slice(source.indexOf(' static function inReach'), source.indexOf(' static function frame'));
  fs.writeFileSync(path.join(dir, 'Check.hx'), `class Check {
    ${method}
    static function main() {
      for (dx in [0,0,13,-24,36,49]) if (!inReach(dx,250+dx,230)) throw "lost cylinder";
      for (dx in [-400,400]) if (inReach(dx,250,230)) throw "ejected cylinder";
      if (inReach(0,119,230) || inReach(0,250,340)) throw "outside hammer area";
      // At six units per frame the last zone [95,101] cannot tolerate
      // reacting to one extra frame recorded on the preceding hit.
      var samples:Array<Float>=[];
      var lead:Float=2;
      for (delay in [2,2,3]) lead=estimateLead(samples,delay,lead);
      if (lead!=2 || !due(84,98,6,6,lead) || due(78,98,6,6,lead)) throw "isolated delay";
      if (!due(78,98,6,6,3) || Math.abs(78+6*2-98)<=3) throw "invalid control";
      if (estimateLead(samples,21,lead)!=lead || samples.length!=3) throw "bad contact";
      if (estimateLead(samples,3,lead)!=3 || samples.length!=3) throw "persistent delay";
      if (estimateLead([],4,2)!=4) throw "new game";
      for (frames in [0,2,4,6]) {
        var clicks=0;
        for (i in 0...40) {
          var x=i*6;
          if (due(x,100,8,6,frames)) {
            clicks++;
            if (Math.abs(x+frames*6-100)>4) throw "late contact";
          }
        }
        if (clicks!=1) throw "missed timing";
      }
    }
  }`);
  execFileSync('haxe', ['-main','Check','--interp'], {cwd:dir});
});

test('only enabled Damo uses the fallback, and other assists are reported separately', async t => {
  const { EventEmitter } = require('node:events');
  const { VisibilityResource } = require('../app/src/main/visibility-resource');
  const assets = require('../app/src/main/flash-assets');
  t.mock.method(assets, 'optional', () => null);
  const contents = new EventEmitter();
  contents.isDestroyed = () => false;
  contents.debugger = new EventEmitter();
  const logs = [], fulfilled = [];
  contents.debugger.sendCommand = async (command, args) => {
    if (command === 'Fetch.getResponseBody') return { body: sample('301').toString('base64'), base64Encoded: true };
    if (command === 'Fetch.fulfillRequest') fulfilled.push(args);
  };
  const enabled = new Set(['missionCardsAssist', 'weaponTrainingAssist']);
  const resource = new VisibilityResource(contents, msg => logs.push(msg), { enabled: key => enabled.has(key) });
  t.after(() => resource.stop());
  const request = { url: 'https://res.huoying.qq.com/NarutoBeta11.42Build301/flash/operatingActivity/OperatingActivityPlugin.swf' };
  await resource.respond({ request, requestId: 'off', responseStatusCode: 200 });
  assert.equal(fulfilled.length, 0);
  logs.length = 0;
  enabled.add('autoDamo');
  await resource.respond({ request, requestId: 'on', responseStatusCode: 200 });
  assert.equal(fulfilled.length, 1);
  assert.ok(logs.some(msg => msg.includes('任务总动员辅助、忍具特训辅助：游戏资源版本未适配')));
  assert.deepEqual(logs.filter(msg => msg.includes('已加载')), ['一键达摩（控件识别）：Flash 资源已加载']);
});
