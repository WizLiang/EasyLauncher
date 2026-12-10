'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const asar = require('@electron/asar');
const { stageCleanApp } = require('./stage-app');

function parseArgs(argv) {
  const options = {
    runtimeDir: process.env.EASYLAUNCHER_RUNTIME_DIR || '',
    baseZip: process.env.BASELINE_ZIP_PATH || '',
    wineBin: process.env.WINE_BIN || '',
    winePrefix: process.env.WINEPREFIX || path.join(os.homedir(), '.wine-easylauncher'),
    syncOnly: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) options.runtimeDir = path.resolve(argv[++i]);
    else if (arg === '--base-zip' && argv[i + 1]) options.baseZip = path.resolve(argv[++i]);
    else if (arg === '--wine' && argv[i + 1]) options.wineBin = argv[++i];
    else if (arg === '--prefix' && argv[i + 1]) options.winePrefix = path.resolve(argv[++i]);
    else if (arg === '--sync-only') options.syncOnly = true;
    else throw new Error('未知参数: ' + arg);
  }
  return options;
}

function findCommandInPath(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

function resolveWineBinary(preferred) {
  if (preferred) return preferred;
  const fromPath = findCommandInPath('wine') || findCommandInPath('wine64');
  if (fromPath) return fromPath;
  const candidates = [
    path.join(os.homedir(), '.local', 'opt', 'huoying-wine-11.0', 'bin', 'wine'),
    '/opt/wine-stable/bin/wine',
    '/usr/local/bin/wine'
  ];
  for (const item of candidates) {
    if (fs.existsSync(item)) return item;
  }
  throw new Error('未找到 wine 可执行文件，可通过 WINE_BIN 或 --wine <path> 指定');
}

function resolveRuntimeDir(preferred, baseZip) {
  if (preferred) {
    if (!fs.existsSync(preferred) && baseZip) {
      fs.mkdirSync(preferred, { recursive: true });
      execFileSync('unzip', ['-q', baseZip, '-d', preferred], { stdio: 'inherit' });
    }
    return preferred;
  }

  // 自动查找 /tmp 下已解压的 easylauncher-* 测试运行目录
  const tmpDir = os.tmpdir();
  const candidates = fs.readdirSync(tmpDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^easylauncher-/i.test(d.name))
    .map(d => path.join(tmpDir, d.name))
    .filter(dir => fs.existsSync(path.join(dir, 'EasyLauncher.exe')))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);

  if (candidates.length > 0) return candidates[0];

  if (baseZip && fs.existsSync(baseZip)) {
    const target = path.join(os.homedir(), '.cache', 'easylauncher-wine-runtime');
    if (!fs.existsSync(path.join(target, 'EasyLauncher.exe'))) {
      fs.mkdirSync(target, { recursive: true });
      execFileSync('unzip', ['-q', baseZip, '-d', target], { stdio: 'inherit' });
    }
    return target;
  }

  throw new Error(
    '未找到已解压的 EasyLauncher 运行目录。请通过 --dir <运行目录> 指定，或配合 --base-zip <发行包.zip> 自动初始化'
  );
}

function prepareAndSyncRuntime(runtimeDir) {
  const exePath = path.join(runtimeDir, 'EasyLauncher.exe');
  const resourcesDir = path.join(runtimeDir, 'resources');
  if (!fs.existsSync(exePath) || !fs.existsSync(resourcesDir)) {
    throw new Error(`无效的运行目录 (${runtimeDir})：未找到 EasyLauncher.exe 或 resources/`);
  }

  const packedAsar = path.join(resourcesDir, 'app.asar');
  const backupAsar = path.join(runtimeDir, 'original-app.asar');
  const unpackedApp = path.join(resourcesDir, 'app');

  if (fs.existsSync(packedAsar)) {
    if (!fs.existsSync(unpackedApp)) {
      console.log('正在解包 resources/app.asar -> resources/app ...');
      asar.extractAll(packedAsar, unpackedApp);
    }
    if (!fs.existsSync(backupAsar)) {
      fs.renameSync(packedAsar, backupAsar);
    } else {
      fs.rmSync(packedAsar, { force: true });
    }
  }

  if (!fs.existsSync(unpackedApp)) {
    throw new Error('运行目录缺少 resources/app（且无 resources/app.asar 可解包）');
  }

  const pkg = stageCleanApp(unpackedApp);
  console.log(`已同步最新仓库 app/ 代码 (v${pkg.version}) -> ${unpackedApp}`);
  return exePath;
}

function main() {
  if (process.platform === 'win32') {
    throw new Error('dev-wine.js 仅用于 Linux / macOS Wine 调试环境');
  }
  const options = parseArgs(process.argv.slice(2));
  const runtimeDir = resolveRuntimeDir(options.runtimeDir, options.baseZip);
  const exePath = prepareAndSyncRuntime(runtimeDir);

  if (options.syncOnly) return;

  const wineBin = resolveWineBinary(options.wineBin);
  console.log(`使用 Wine 启动: ${wineBin}`);
  console.log(`WINEPREFIX: ${options.winePrefix}`);
  console.log(`工作目录:   ${runtimeDir}`);

  const logPath = path.join(runtimeDir, 'wine.log');
  const logFd = fs.openSync(logPath, 'a');

  const child = spawn(wineBin, [exePath], {
    cwd: runtimeDir,
    env: {
      ...process.env,
      WINEPREFIX: options.winePrefix
    },
    stdio: ['ignore', logFd, logFd]
  });

  child.on('exit', code => {
    fs.closeSync(logFd);
    process.exit(code || 0);
  });
}

main();
