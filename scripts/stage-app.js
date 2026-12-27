'use strict';

const fs = require('fs');
const path = require('path');
const { finished } = require('node:stream/promises');
const asar = require('@electron/asar');

const ROOT_DIR = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT_DIR, 'app');
const APP_NOTICES = Object.freeze({
  'LICENSE': path.join(ROOT_DIR, 'LICENSE'),
  'LICENSE-SCOPE.md': path.join(APP_DIR, 'LICENSE-SCOPE.md'),
  'THIRD-PARTY-NOTICES.md': path.join(APP_DIR, 'THIRD-PARTY-NOTICES.md'),
});

const APP_ENTRIES = [
  'main.js',
  'package.json',
  'src/main',
  'src/preload',
  'src/renderer',
  'src/shared',
  'node_modules'
];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store' || entry.endsWith('.tmp')) continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function readAppMetadata() {
  const pkgPath = path.join(APP_DIR, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (!pkg.name || !pkg.version || !pkg.main) {
    throw new Error('app/package.json 缺少必要的 name / version / main 字段');
  }
  return pkg;
}

function verifyAppDependencies() {
  const pkg = readAppMetadata();
  const deps = Object.keys(pkg.dependencies || {});
  const missing = deps.filter(dep => !fs.existsSync(path.join(APP_DIR, 'node_modules', dep, 'package.json')));
  if (missing.length > 0) {
    throw new Error(
      'app/node_modules 缺少运行时依赖: ' + missing.join(', ') +
      '（请先执行 npm --prefix app ci --omit=dev 或 npm --prefix app install --omit=dev）'
    );
  }
  return pkg;
}

function stageCleanApp(destDir) {
  const pkg = verifyAppDependencies();
  fs.mkdirSync(destDir, { recursive: true });
  for (const [name, source] of Object.entries(APP_NOTICES)) {
    fs.copyFileSync(source, path.join(destDir, name));
  }
  for (const rel of APP_ENTRIES) {
    const src = path.join(APP_DIR, rel);
    if (!fs.existsSync(src)) {
      throw new Error('缺少必要的应用目录或文件: app/' + rel);
    }
    copyRecursive(src, path.join(destDir, rel));
  }
  return pkg;
}

// @electron/asar 3.4.1 resolves createPackage with the output stream just
// after end(). Its last write may still be pending when the Promise resolves.
async function writeArchive(directory, archive) {
  const parent = path.dirname(archive);
  fs.mkdirSync(parent, { recursive: true });
  const work = fs.mkdtempSync(path.join(parent, '.asar-'));
  try {
    const pending = path.join(work, 'pending.asar');
    const output = await asar.createPackage(directory, pending);
    await finished(output);
    fs.renameSync(pending, archive);
  } finally {
    // Never serve a cached index after an attempted rewrite.
    asar.uncache(archive);
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = {
  writeArchive,
  ROOT_DIR,
  APP_DIR,
  APP_NOTICES,
  APP_ENTRIES,
  copyRecursive,
  readAppMetadata,
  verifyAppDependencies,
  stageCleanApp
};
