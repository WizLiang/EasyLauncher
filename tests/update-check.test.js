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
