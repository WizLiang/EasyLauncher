"""Build a cumulative Windows updater from the pinned 1.4.1 archive."""
import argparse
import base64
import difflib
import hashlib
import itertools
import json
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
BASE = 'e9d99720deebc376ea4f0f3e3e5c6c84ec5956f8'
SOURCE_HASH = '8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a'


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def legacy_package(commit):
    package = json.loads(git('show', f'{commit}:app/package.json'))
    if package.get('communityLayout'):
        raise ValueError('累积补丁只支持旧版布局。社区版请用 npm run community:build -- <Electron ZIP>，随包附上许可和源码清单')
    return package


def index(archive):
    size = struct.unpack_from('<I', archive, 4)[0] + 8
    length = struct.unpack_from('<I', archive, 12)[0]
    entries = {}

    def walk(tree, prefix):
        for name, info in tree.items():
            path = prefix + name
            if 'files' in info:
                walk(info['files'], path + '/')
            else:
                entries[path] = (size + int(info['offset']), info['size'])

    walk(json.loads(archive[16:16 + length])['files'], '')
    return size, entries


def operations(old, new, changed):
    _, before = index(old)
    header, after = index(new)
    ops = []

    def literal(data):
        if data:
            ops.append(base64.b64encode(data).decode('ascii'))

    def copy(offset, length):
        if length and ops and isinstance(ops[-1], list) and sum(ops[-1]) == offset:
            ops[-1][1] += length
        elif length:
            ops.append([offset, length])

    literal(new[:header])
    for name, (offset, length) in sorted(after.items(), key=lambda item: item[1][0]):
        start, size = before.get(name, (0, 0))
        src, dst = old[start:start + size], new[offset:offset + length]
        if src == dst:
            copy(start, length)
            continue
        if name not in changed:
            raise ValueError(f'出现意外的文件改动：{name}')
        a, b = src.splitlines(True), dst.splitlines(True)
        offsets = [0, *itertools.accumulate(map(len, a))]
        for kind, i, j, k, end in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
            if kind == 'equal':
                copy(start + offsets[i], offsets[j] - offsets[i])
            else:
                literal(b''.join(b[k:end]))
    rebuilt = b''.join(base64.b64decode(op) if isinstance(op, str) else old[op[0]:sum(op)] for op in ops)
    if rebuilt != new:
        raise ValueError('增量还原与目标文件不一致')
    return ops


def read_base(base_zip):
    with zipfile.ZipFile(base_zip) as package:
        paths = [p for p in package.namelist() if p == 'resources/app.asar' or p.endswith('/resources/app.asar')]
        if len(paths) != 1:
            raise ValueError('请选择含单个 resources/app.asar 的原版 ZIP')
        old = package.read(paths[0])
    if hashlib.sha256(old).hexdigest() != SOURCE_HASH:
        raise ValueError('1.4.1 底包校验失败')
    return old


def build(base_zip, output, commit=None):
    if commit is None:
        commit = git('rev-parse', 'HEAD').decode().strip()
    legacy_package(commit)
    old = read_base(base_zip)
    changed = [p[4:] for p in git('diff', '--name-only', '--no-renames', '-z', BASE, commit, '--', 'app').decode().split('\0') if p]
    asar = ROOT / 'node_modules/@electron/asar/bin/asar.js'
    with tempfile.TemporaryDirectory() as work:
        tmp = Path(work)
        source, tree, target = tmp/'base.asar', tmp/'app', tmp/'target.asar'
        source.write_bytes(old)
        subprocess.run(['node', asar, 'extract', source, tree], check=True)
        for name in changed:
            if Path(name).suffix not in {'.js', '.css', '.html', '.json', '.md'} or 'node_modules' in Path(name).parts:
                raise ValueError(f'需复核的资源或依赖改动：{name}')
            file = tree/name
            tracked = subprocess.run(['git', 'cat-file', '-e', f'{commit}:app/{name}'], cwd=ROOT, stderr=subprocess.DEVNULL)
            if tracked.returncode:
                file.unlink(missing_ok=True)
            else:
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(git('show', f'{commit}:app/{name}'))
        original = json.loads(git('show', f'{BASE}:app/package.json'))
        if json.loads((tree/'package.json').read_bytes()).get('dependencies') != original.get('dependencies'):
            raise ValueError('运行时依赖已变更，需要先适配增量构建')
        subprocess.run(['node', asar, 'pack', tree, target], check=True)
        new = target.read_bytes()
        manifest = {'outputHash': hashlib.sha256(new).hexdigest(), 'operations': operations(old, new, changed)}
        output.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(tmp/'update.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
            # Stable timestamps make a retry of the same draft byte-identical.
            for name in ('Update.cmd', 'update.js'):
                archive.writestr(zipfile.ZipInfo(name), git('show', f'{commit}:scripts/delta/{name}'), zipfile.ZIP_DEFLATED)
            archive.writestr(zipfile.ZipInfo('delta.json'), json.dumps(manifest, separators=(',', ':')), zipfile.ZIP_DEFLATED)
        shutil.copyfile(tmp/'update.zip', output)
        print(f'{output}  app.asar SHA-256 {manifest["outputHash"]}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base_zip', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.base_zip, args.output)
