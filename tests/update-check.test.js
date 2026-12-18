'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  releaseApiUrl,
  parseVersion,
  extractRemoteVersion,
  newerVersion
} = require('../app/src/main/update-check');

test('releaseApiUrl points to WizLiang/EasyLauncher GitHub Releases API', () => {
  assert.equal(releaseApiUrl, 'https://api.github.com/repos/WizLiang/EasyLauncher/releases/latest');
});

test('parseVersion parses valid semantic versions with or without v prefix', () => {
  assert.deepEqual(parseVersion('1.4.1'), [1, 4, 1]);
  assert.deepEqual(parseVersion('v1.4.2'), [1, 4, 2]);
  assert.deepEqual(parseVersion(' V2.10.0 \n'), [2, 10, 0]);
  assert.equal(parseVersion('1.4'), null);
  assert.equal(parseVersion('1.4.1-beta.1'), null);
  assert.equal(parseVersion(''), null);
  assert.equal(parseVersion(null), null);
});

test('extractRemoteVersion supports GitHub Release JSON and ignores draft/prerelease', () => {
  assert.equal(
    extractRemoteVersion(JSON.stringify({ tag_name: 'v1.4.2', draft: false, prerelease: false })),
    'v1.4.2'
  );
  assert.equal(
    extractRemoteVersion(JSON.stringify({ tag_name: 'v1.5.0', draft: true, prerelease: false })),
    null
  );
  assert.equal(
    extractRemoteVersion(JSON.stringify({ tag_name: 'v1.5.0', draft: false, prerelease: true })),
    null
  );
  assert.equal(extractRemoteVersion('{broken json'), null);
  assert.equal(extractRemoteVersion('v1.4.3\n'), 'v1.4.3');
});

test('newerVersion compares GitHub Release payload against installed version', () => {
  const payloadNewer = JSON.stringify({ tag_name: 'v1.4.2', draft: false, prerelease: false });
  const payloadSame = JSON.stringify({ tag_name: 'v1.4.1', draft: false, prerelease: false });
  const payloadOlder = JSON.stringify({ tag_name: 'v1.4.0', draft: false, prerelease: false });

  assert.equal(newerVersion(payloadNewer, '1.4.1'), '1.4.2');
  assert.equal(newerVersion(payloadSame, '1.4.1'), null);
  assert.equal(newerVersion(payloadOlder, '1.4.1'), null);
  assert.equal(newerVersion('v2.0.0', '1.9.9'), '2.0.0');
});

test('Community previews can upgrade to stable releases without accepting remote previews', () => {
  const current = '1.5.0-alpha.1';
  assert.equal(newerVersion('v1.5.0', current), '1.5.0');
  assert.equal(newerVersion('v1.5.1', current), '1.5.1');
  assert.equal(newerVersion('v1.4.7', current), null);
  assert.equal(newerVersion('v1.5.1-beta.1', current), null);
  assert.equal(newerVersion(JSON.stringify({tag_name:'v1.5.1', prerelease:true}), current), null);
  assert.equal(newerVersion(JSON.stringify({tag_name:'v1.5.1', draft:true}), current), null);
  assert.equal(newerVersion('v1.5.0', '1.5.0'), null);
  assert.equal(newerVersion('v1.5.0', '1.5.0-other.1'), null);
});

test('release dialog shows plain text from newer stable releases only', () => {
  const { releaseDetails } = require('../app/src/main/update-check');
  const data = {tag_name:'v1.4.4', body:'## 更新内容\r\n\r\n- <b>文本</b>\r\n## 安装\r\n步骤'};
  assert.deepEqual(releaseDetails(JSON.stringify(data), '1.4.3'), { latest:'1.4.4', notes:'- <b>文本</b>' });
  assert.equal(releaseDetails(JSON.stringify(data), '1.4.4'), null);
  assert.equal(releaseDetails(JSON.stringify({...data, draft:true}), '1.4.3'), null);
  assert.equal(releaseDetails(JSON.stringify({...data, prerelease:true}), '1.4.3'), null);
  assert.equal(releaseDetails('v1.4.4', '1.4.3').notes, '');
  assert.equal(releaseDetails(JSON.stringify({...data, body:'x'.repeat(3000)}), '1.4.3').notes.length, 2000);
});

test('the 1.5.0 notice points old clients to the new update entry before the installation section', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const {releaseDetails} = require('../app/src/main/update-check');
  const body = fs.readFileSync(path.join(__dirname,'../docs/releases/v1.5.0.md'),'utf8');
  const payload = JSON.stringify({tag_name:'v1.5.0', body, draft:false, prerelease:false});
  for (const version of ['1.4.6','1.4.7','1.5.0-alpha.1']) {
    const {latest,notes} = releaseDetails(payload, version);
    assert.equal(latest, '1.5.0');
    assert.ok(notes.split('\n')[0].includes('CommunityUpdate\\Update.cmd'));
    assert.ok(!notes.includes('## 安装'));
  }
  assert.equal(releaseDetails(payload,'1.5.0'), null);
});

test('the 1.5.2 notice shows only the short update summary on earlier clients', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const {releaseDetails} = require('../app/src/main/update-check');
  const body = fs.readFileSync(path.join(__dirname,'../docs/releases/v1.5.2.md'),'utf8');
  const payload = JSON.stringify({tag_name:'v1.5.2', body});
  for (const version of ['1.4.7','1.5.0','1.5.1']) {
    const {latest,notes} = releaseDetails(payload,version);
    assert.equal(latest,'1.5.2');
    assert.ok(notes.split('\n')[0].includes('CommunityUpdate\\Update.cmd'));
    assert.ok(notes.includes('押镖'));
    assert.doesNotMatch(notes,/##|https?:\/\/|Portable\.zip/);
    assert.ok(notes.length < 2000);
  }
  assert.equal(releaseDetails(payload,'1.5.2'), null);
});
