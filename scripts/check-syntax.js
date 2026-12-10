'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT_DIR, APP_DIR, readAppMetadata } = require('./stage-app');

const SCAN_DIRS = [
  path.join(APP_DIR, 'src', 'main'),
  path.join(APP_DIR, 'src', 'preload'),
  path.join(APP_DIR, 'src', 'renderer'),
  path.join(APP_DIR, 'src', 'shared'),
  path.join(ROOT_DIR, 'scripts'),
  path.join(ROOT_DIR, 'tests')
];

const EXTRA_JS_FILES = [
  path.join(APP_DIR, 'main.js'),
  path.join(ROOT_DIR, '.eslintrc.cjs')
];

const EXTRA_JSON_FILES = [
  path.join(ROOT_DIR, 'package.json'),
  path.join(APP_DIR, 'package.json')
];

function collectFiles(dir, ext, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, ext, results);
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

function main() {
  const jsFiles = [...EXTRA_JS_FILES.filter(f => fs.existsSync(f))];
  const jsonFiles = [...EXTRA_JSON_FILES.filter(f => fs.existsSync(f))];
  for (const dir of SCAN_DIRS) {
    collectFiles(dir, '.js', jsFiles);
    collectFiles(dir, '.json', jsonFiles);
  }

  const failures = [];

  for (const file of jsFiles) {
    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (check.status !== 0) {
      failures.push(`JS 语法错误 (${path.relative(ROOT_DIR, file)}):\n${check.stderr || check.stdout}`);
    }
  }

  for (const file of jsonFiles) {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      failures.push(`JSON 格式错误 (${path.relative(ROOT_DIR, file)}): ${error.message}`);
    }
  }

  const pkg = readAppMetadata();
  const mainEntry = path.join(APP_DIR, pkg.main);
  if (!fs.existsSync(mainEntry)) {
    failures.push(`app/package.json 指定的入口不存在: app/${pkg.main}`);
  }

  const requiredHtml = [
    'src/renderer/launcher.html',
    'src/renderer/game.html',
    'src/renderer/usage-notice.html',
    'src/renderer/tray.html'
  ];
  for (const rel of requiredHtml) {
    if (!fs.existsSync(path.join(APP_DIR, rel))) {
      failures.push(`缺少必要的界面文件: app/${rel}`);
    }
  }

  if (failures.length > 0) {
    console.error('静态语法与结构检查未通过:\n');
    for (const item of failures) console.error(' - ' + item);
    process.exit(1);
  }

  console.log(`语法与结构检查通过: ${jsFiles.length} 个 JS 文件, ${jsonFiles.length} 个 JSON 文件 (EasyLauncher v${pkg.version})`);
}

main();
