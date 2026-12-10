'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const asar = require('@electron/asar');
const { stageCleanApp } = require('./stage-app');

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-asar-verify-'));
  try {
    const stagedDir = path.join(tempRoot, 'app');
    const archivePath = path.join(tempRoot, 'app.asar');
    const pkg = stageCleanApp(stagedDir);

    await asar.createPackage(stagedDir, archivePath);
    const stat = fs.statSync(archivePath);
    if (stat.size <= 0) {
      throw new Error('生成的 app.asar 文件为空');
    }

    const entries = new Set(asar.listPackage(archivePath));
    const requiredEntries = [
      '/main.js',
      '/package.json',
      '/THIRD-PARTY-NOTICES.md',
      '/src/main/application.js',
      '/src/main/update-check.js',
      '/src/preload/bridge.js',
      '/src/renderer/launcher.html',
      '/src/renderer/game.html',
      '/node_modules/lzma-purejs/package.json',
      '/node_modules/yauzl/package.json'
    ];
    for (const expected of requiredEntries) {
      if (!entries.has(expected)) {
        throw new Error('app.asar 缺少必要条目: ' + expected);
      }
    }

    const forbiddenPrefixes = ['/.git', '/tests', '/scripts', '/dist', '/.eslintrc'];
    for (const entry of entries) {
      if (forbiddenPrefixes.some(prefix => entry === prefix || entry.startsWith(prefix + '/'))) {
        throw new Error('app.asar 混入了非应用文件: ' + entry);
      }
    }

    const packedPkg = JSON.parse(asar.extractFile(archivePath, 'package.json').toString('utf8'));
    if (packedPkg.version !== pkg.version || packedPkg.main !== 'main.js') {
      throw new Error('app.asar 内的 package.json 元数据校验不匹配');
    }

    const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
    console.log(`asar 打包校验通过: v${pkg.version}, 共 ${entries.size} 个条目, 包大小 ${sizeMb} MB`);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error('asar 打包校验失败:', error.message);
  process.exit(1);
});
