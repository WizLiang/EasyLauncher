'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const asar = require('@electron/asar');
const { APP_NOTICES, stageCleanApp, writeArchive } = require('./stage-app');

async function buildVerifiedApp(archivePath) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-asar-verify-'));
  try {
    const stagedDir = path.join(tempRoot, 'app');
    if (!archivePath) archivePath = path.join(tempRoot, 'app.asar');
    const pkg = stageCleanApp(stagedDir);

    await writeArchive(stagedDir, archivePath);
    const stat = fs.statSync(archivePath);
    if (stat.size <= 0) {
      throw new Error('生成的 app.asar 文件为空');
    }

    const entries = new Set(asar.listPackage(archivePath).map(name => name.replace(/\\/g, '/')));
    const requiredEntries = [
      '/main.js',
      '/package.json',
      ...Object.keys(APP_NOTICES).map(name => '/' + name),
      '/src/main/application.js',
      '/src/main/flash-assets.js',
      '/src/main/runtime-manifest.json',
      '/src/main/runtime-versions.js',
      '/src/main/runtime-files.js',
      '/src/main/runtime-source.js',
      '/src/main/runtime-install.js',
      '/src/main/import-window.js',
      '/src/preload/import-runtime.js',
      '/src/renderer/import-runtime.html',
      '/src/renderer/import-runtime.js',
      '/src/renderer/import-runtime.css',
      '/src/main/battle-status-catalog.js',
      '/src/main/battle-status-view.js',
      '/src/main/battlestatus-adapter.json',
      '/src/main/gvg.js',
      '/src/main/gvg-bridge.json',
      '/src/main/awaken-bridge.json',
      '/src/main/break-attrs-bridge.json',
      '/src/main/update-check.js',
      '/src/main/cdn-preview.js',
      '/src/preload/bridge.js',
      '/src/renderer/launcher.html',
      '/src/renderer/game.html',
      '/src/renderer/preview-dialog.html',
      '/src/renderer/preview-dialog.js',
      '/src/renderer/preview-dialog.css',
      '/node_modules/lzma-purejs/package.json',
      '/node_modules/yauzl/package.json'
    ];
    for (const expected of requiredEntries) {
      if (!entries.has(expected)) {
        throw new Error('app.asar 缺少必要条目: ' + expected);
      }
    }
    for (const [name, file] of Object.entries(APP_NOTICES)) {
      const source = fs.readFileSync(file);
      if (!source.length || !asar.extractFile(archivePath, name).equals(source)) {
        throw new Error('app.asar 许可文件缺失或内容不一致 ' + name);
      }
    }

    const forbiddenPrefixes = ['/.git', '/tests', '/scripts', '/dist', '/.eslintrc', '/src/flash', '/data', '/resources'];
    for (const entry of entries) {
      if (/\.(swf|abc|exe|dll|asar|enc|flv|zip|bak)$/i.test(entry) || forbiddenPrefixes.some(prefix => entry === prefix || entry.startsWith(prefix + '/'))) {
        throw new Error('app.asar 混入了非应用文件: ' + entry);
      }
    }

    const packedPkg = JSON.parse(asar.extractFile(archivePath, 'package.json').toString('utf8'));
    if (packedPkg.version !== pkg.version || packedPkg.main !== 'main.js' ||
        packedPkg.license !== 'SEE LICENSE IN LICENSE-SCOPE.md') {
      throw new Error('app.asar 内的 package.json 元数据校验不匹配');
    }

    const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
    console.log(`asar 打包校验通过: v${pkg.version}, 共 ${entries.size} 个条目, 包大小 ${sizeMb} MB`);
    return pkg;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

module.exports = {buildVerifiedApp};

if (require.main === module) buildVerifiedApp().catch(error => {
  console.error('asar 打包校验失败:', error.message);
  process.exit(1);
});
