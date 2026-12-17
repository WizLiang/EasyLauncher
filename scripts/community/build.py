"""Build local Windows x64 Community artifacts without an EasyLauncher base."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ELECTRON = 'bf444cebb0936206f8eacf1cd32a2910eefd3ed945183a5c471f1aa08666ed2b'
UPDATE_LIB = ('runtime-manifest.json', 'runtime-versions.js', 'runtime-files.js', 'runtime-install.js', 'runtime-source.js')
UPDATE_ICONS = {'CommunityStar.ico': 'EasyLauncher-app.ico', 'CommunityStar-Tray.png': 'Tray.png'}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def command(path, lines):
    path.write_bytes(('\r\n'.join(['@echo off', 'setlocal DisableDelayedExpansion', 'chcp 65001 >nul', *lines]) + '\r\n').encode())


def verify_update_files(update, rollback):
    """Check all files the tool will load, before requiring any of its JS.

    The user checks the outer ZIP against the separately published digest
    before extraction. This second check guards the extracted files.
    """
    names = ['update.js', *('lib/' + name for name in UPDATE_LIB)]
    if not rollback:
        names.extend(['application.bin', 'application.sha256', *UPDATE_ICONS])
    records = [[name, (update / name).stat().st_size, digest(update / name)] for name in names]
    entries = json.dumps(records, separators=(',', ':')).replace('"', "'")
    check = (
        "process.noAsar=true;"
        "const fs=require('fs'),crypto=require('crypto');"
        "if(!fs.lstatSync('lib').isDirectory())process.exit(1);"
        f"for(const [file,size,sha] of {entries}){{"
        "const info=fs.lstatSync(file);"
        "if(!info.isFile()||info.size!==size)process.exit(1);"
        "if(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==sha)process.exit(1);}"
    )
    return '"..\\EasyLauncher.exe" -e "' + check + '" >nul 2>&1'


def create_update(folder, app):
    update = folder / 'CommunityUpdate'
    lib = update / 'lib'
    lib.mkdir(parents=True)
    shutil.copyfile(app, update / 'application.bin')
    for target, source in UPDATE_ICONS.items():
        shutil.copyfile(app.parent / 'icons' / source, update / target)
    (update / 'application.sha256').write_text(digest(app) + '\n', encoding='ascii')
    shutil.copyfile(HERE / 'update.js', update / 'update.js')
    for name in UPDATE_LIB:
        shutil.copyfile(ROOT / 'app/src/main' / name, lib / name)
    for action, args in [('Update', ''), ('Rollback', ' --rollback')]:
        command(update / (action + '.cmd'), [
            'cd /d "%~dp0" || exit /b 1',
            'if not exist "..\\EasyLauncher.exe" (',
            '  echo Please extract CommunityUpdate beside EasyLauncher.exe.',
            '  pause',
            '  exit /b 1',
            ')',
            'tasklist /FI "IMAGENAME eq EasyLauncher.exe" /NH | find /I "EasyLauncher.exe" >nul',
            'if not errorlevel 1 (',
            '  echo Close EasyLauncher, including the tray icon, and try again.',
            '  pause',
            '  exit /b 1',
            ')',
            'set "ELECTRON_RUN_AS_NODE=1"',
            'set "NODE_OPTIONS="',
            verify_update_files(update, action == 'Rollback'),
            'if not "%ERRORLEVEL%"=="0" (',
            '  echo Update files failed verification. Re-extract the original verified ZIP.',
            '  pause',
            '  exit /b 1',
            ')',
            '"..\\EasyLauncher.exe" "%~dp0update.js"' + args + ' >"%~dp0update-result.txt" 2>&1',
            'set "RESULT=%ERRORLEVEL%"',
            'type "%~dp0update-result.txt"',
            'pause',
            'exit /b %RESULT%',
        ])


def archive(source, output):
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as z:
        for file in sorted(source.rglob('*')):
            if file.is_file():
                z.write(file, file.relative_to(source).as_posix())
    with zipfile.ZipFile(output) as z:
        bad = z.testzip()
        if bad:
            raise ValueError('压缩包校验失败 ' + bad)
        for name in z.namelist():
            if name.startswith(('data/', 'resources/flash/', 'resources/swf/', 'resources/native/',
                                'resources/videos/')) or name.endswith(('.abc', '.swf', '.bak')):
                raise ValueError('发行包混入本地文件 ' + name)


def build(electron, output):
    version = json.loads((ROOT / 'app/package.json').read_text(encoding='utf-8'))['version']
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as work:
        work = Path(work)
        portable = work / 'portable'
        resources = portable / 'resources'
        # Verify the exact bytes that will be unpacked, even if the source changes.
        runtime = work / 'electron.zip'
        shutil.copyfile(electron, runtime)
        if digest(runtime) != ELECTRON:
            raise ValueError('需要官方 electron-v11.5.0-win32-x64.zip，校验未通过')
        with zipfile.ZipFile(runtime) as z:
            for entry in z.infolist():
                if not entry.filename.startswith('resources/'):
                    z.extract(entry, portable)
        (portable / 'electron.exe').rename(portable / 'EasyLauncher.exe')
        snapshot = work / 'notices'
        subprocess.run(['node', HERE / 'stage.js', resources, snapshot], cwd=ROOT, check=True)
        for name in ['LICENSE', 'LICENSES.chromium.html', 'resources/icons/EasyLauncher-app.ico',
                     'resources/app.asar']:
            if not (portable / name).is_file():
                raise ValueError('缺少必要文件 ' + name)
        command(portable / 'Import.cmd', ['start "" "%~dp0EasyLauncher.exe" --import-runtime'])
        shutil.copyfile(HERE / 'INSTALL.txt', portable / 'INSTALL.txt')
        create_update(work / 'update', resources / 'app.asar')
        artifacts = []
        for folder, suffix in [(portable, 'Portable'), (work / 'update', 'Update')]:
            notices = folder if suffix == 'Portable' else folder / 'CommunityUpdate'
            # The portable root LICENSE already belongs to Electron.
            shutil.copyfile(snapshot / 'LICENSE', notices / 'LICENSE-EasyLauncher-Community.txt')
            for file_name in ('LICENSE-SCOPE.md', 'THIRD-PARTY-NOTICES.md'):
                shutil.copyfile(snapshot / file_name, notices / file_name)
            file = work / f'EasyLauncher-Community-v{version}-{suffix}.zip'
            archive(folder, file)
            artifacts.append(file)
        sums = work / 'SHA256SUMS.txt'
        sums.write_text(''.join(f'{digest(file)}  {file.name}\n' for file in artifacts), encoding='ascii')
        for file in [*artifacts, sums]:
            os.replace(file, output / file.name)
            print(output / file.name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('electron', type=Path, help='官方 electron-v11.5.0-win32-x64.zip')
    parser.add_argument('--output', type=Path, default=ROOT / 'dist/community')
    args = parser.parse_args()
    build(args.electron.resolve(), args.output.resolve())
