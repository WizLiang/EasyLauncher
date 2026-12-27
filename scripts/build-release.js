'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const asar = require('@electron/asar');
const { ROOT_DIR, stageCleanApp, writeArchive } = require('./stage-app');

function parseArgs(argv) {
  const options = {
    outDir: path.join(ROOT_DIR, 'dist'),
    tag: process.env.RELEASE_TAG || '',
    baseZip: process.env.BASELINE_ZIP_PATH || ''
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out-dir' && argv[i + 1]) options.outDir = path.resolve(argv[++i]);
    else if (arg === '--tag' && argv[i + 1]) options.tag = argv[++i];
    else if (arg === '--base-zip' && argv[i + 1]) options.baseZip = path.resolve(argv[++i]);
    else throw new Error('未知参数: ' + arg);
  }
  return options;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function createZipFromDir(sourceDir, outputZip) {
  if (fs.existsSync(outputZip)) fs.rmSync(outputZip, { force: true });
  if (process.platform === 'win32') {
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path * -DestinationPath "${outputZip}" -Force`
    ], { cwd: sourceDir, stdio: 'inherit' });
    return;
  }
  execFileSync('zip', ['-qry', outputZip, '.'], { cwd: sourceDir, stdio: 'inherit' });
}

function extractZipToDir(zipPath, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath "${zipPath}" -DestinationPath "${targetDir}" -Force`
    ], { stdio: 'inherit' });
    return;
  }
  execFileSync('unzip', ['-q', zipPath, '-d', targetDir], { stdio: 'inherit' });
}

function resolveExtractedRoot(extractDir) {
  if (fs.existsSync(path.join(extractDir, 'EasyLauncher.exe')) && fs.existsSync(path.join(extractDir, 'resources'))) {
    return extractDir;
  }
  const children = fs.readdirSync(extractDir, { withFileTypes: true }).filter(d => d.isDirectory());
  if (children.length === 1) {
    const nested = path.join(extractDir, children[0].name);
    if (fs.existsSync(path.join(nested, 'EasyLauncher.exe')) && fs.existsSync(path.join(nested, 'resources'))) {
      return nested;
    }
  }
  throw new Error('基础发行包结构无效：未找到 EasyLauncher.exe 与 resources/ 目录');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'easylauncher-release-'));
  let pending;

  try {
    const stagedApp = path.join(tempRoot, 'staged-app');
    const pkg = stageCleanApp(stagedApp);
    const version = pkg.version;

    if (options.tag) {
      const normalizedTag = options.tag.replace(/^refs\/tags\//, '').replace(/^v/, '');
      if (normalizedTag !== version) {
        throw new Error(`Git 标签版本 (${options.tag}) 与 app/package.json 版本 (${version}) 不一致，请先同步版本号`);
      }
    }

    fs.mkdirSync(options.outDir, { recursive: true });
    pending = fs.mkdtempSync(path.join(options.outDir, '.release-'));
    const builtFiles = [];

    // 1. 构建开源应用层覆盖包 EasyLauncher-app-v<version>.zip
    const appZipPath = path.join(pending, `EasyLauncher-app-v${version}.zip`);
    createZipFromDir(stagedApp, appZipPath);
    builtFiles.push(appZipPath);

    // 2. 构建开源应用层归档 EasyLauncher-app-v<version>.asar
    const appAsarPath = path.join(pending, `EasyLauncher-app-v${version}.asar`);
    await writeArchive(stagedApp, appAsarPath);
    builtFiles.push(appAsarPath);

    // 3. 若提供了基础完整运行包 (--base-zip)，自动叠加新代码并重打包完整 Windows x64 发行包
    if (options.baseZip) {
      if (!fs.existsSync(options.baseZip)) {
        throw new Error('指定的基础运行包不存在: ' + options.baseZip);
      }
      const baseExtractDir = path.join(tempRoot, 'base-dist');
      extractZipToDir(options.baseZip, baseExtractDir);
      const distRoot = resolveExtractedRoot(baseExtractDir);
      const baseAsar = path.join(distRoot, 'resources', 'app.asar');
      const unpackedApp = path.join(distRoot, 'resources', 'app');

      if (fs.existsSync(baseAsar)) {
        asar.extractAll(baseAsar, unpackedApp);
        fs.rmSync(baseAsar, { force: true });
      } else if (!fs.existsSync(unpackedApp)) {
        throw new Error('基础运行包内未找到 resources/app.asar 或 resources/app');
      }

      // 用当前仓库构建出的干净 app/ 内容覆盖同名文件，保留基础包内的二进制/Flash 补丁资源
      stageCleanApp(unpackedApp);
      await writeArchive(unpackedApp, baseAsar);
      fs.rmSync(unpackedApp, { recursive: true, force: true });
      fs.rmSync(path.join(distRoot, 'data'), { recursive: true, force: true });

      const fullZipPath = path.join(pending, `EasyLauncher-${version}-x64.zip`);
      createZipFromDir(distRoot, fullZipPath);
      builtFiles.push(fullZipPath);
    }

    // 4. 生成 SHA256SUMS.txt
    const checksums = builtFiles.map(file => `${sha256File(file)}  ${path.basename(file)}`).join('\n') + '\n';
    const checksumPath = path.join(pending, 'SHA256SUMS.txt');
    fs.writeFileSync(checksumPath, checksums, 'utf8');

    // Keep the previous set intact until all outputs have been built.
    // Publish the manifest last so an interrupted swap has no stale sums.
    fs.rmSync(path.join(options.outDir, 'SHA256SUMS.txt'), { force: true });
    const published = [];
    for (const file of [...builtFiles, checksumPath]) {
      const dest = path.join(options.outDir, path.basename(file));
      fs.renameSync(file, dest);
      published.push(dest);
    }

    console.log(`Release 构建完成 (v${version})，输出目录: ${options.outDir}`);
    for (const file of published) {
      const mb = (fs.statSync(file).size / (1024 * 1024)).toFixed(2);
      console.log(` - ${path.basename(file)} (${mb} MB)`);
    }
  } finally {
    if (pending) fs.rmSync(pending, { recursive: true, force: true });
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error('Release 构建失败:', error.message);
  process.exit(1);
});
