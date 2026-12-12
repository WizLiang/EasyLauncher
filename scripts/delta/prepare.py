"""Prepare a verified cumulative update and optionally upload it as a GitHub draft."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

from build import ROOT, SOURCE_HASH, build, git, read_base

REPO = 'WizLiang/EasyLauncher'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def gh(*args):
    return subprocess.check_output(['gh', *args], cwd=ROOT, encoding='utf-8',
                                   env={**os.environ, 'GH_PROMPT_DISABLED': '1'}).strip()


def api(endpoint):
    return json.loads(gh('api', f'repos/{REPO}/{endpoint}'))


def verify(base, previous, patch, work):
    original = read_base(base)
    with zipfile.ZipFile(patch) as archive:
        if sorted(archive.namelist()) != ['Update.cmd', 'delta.json', 'update.js']:
            raise ValueError('补丁文件清单异常')
        archive.extractall(work / 'new')
    # Only use the prior release as data. Execute the current reviewed installer.
    (work / 'old').mkdir()
    with zipfile.ZipFile(previous) as archive:
        (work / 'old/delta.json').write_bytes(archive.read('delta.json'))
    shutil.copyfile(work / 'new/update.js', work / 'old/update.js')

    def install(folder, root):
        manifest = json.loads((work / folder / 'delta.json').read_bytes())
        subprocess.run(['node', work / folder / 'update.js', root], check=True)
        if sha(root / 'resources/app.asar') != manifest['outputHash']:
            raise ValueError('更新后 ASAR 校验失败')
        if sha(root / 'resources/app.asar.before-pr6') != SOURCE_HASH:
            raise ValueError('原版备份校验失败')
        return manifest['outputHash']

    expected = None
    for kind in ['original', 'upgrade']:
        root = work / kind
        target = root / 'resources/app.asar'
        target.parent.mkdir(parents=True)
        target.write_bytes(original)
        if kind == 'upgrade':
            old_hash = install('old', root)
            if old_hash in (SOURCE_HASH, expected):
                raise ValueError('请提供实际的旧版补丁')
        result = install('new', root)
        if kind == 'original':
            expected = result
        elif result != expected:
            raise ValueError('跨版安装与首次安装结果不同')
        before = target.stat().st_mtime_ns
        install('new', root)
        if target.stat().st_mtime_ns != before:
            raise ValueError('重复安装改写了 ASAR')
    return expected


def check_tag(tag):
    refs = api('git/matching-refs/tags/' + tag)
    if any(ref['ref'] == 'refs/tags/' + tag for ref in refs):
        raise ValueError('远程已有同名标签，请检查对应版本')


def draft(tag, commit, patch, notes):
    remote = api('commits/main')['sha']
    expected = notes.read_text(encoding='utf-8').rstrip('\n')
    def matches_notes(release):
        return (release.get('body') or '').replace('\r\n', '\n').rstrip('\n') == expected

    check_tag(tag)
    digest = sha(patch)
    releases = api('releases?per_page=100')
    matches = [r for r in releases if r['tag_name'] == tag]
    if remote != commit:
        if not matches or api(f'compare/{commit}...{remote}')['status'] != 'ahead':
            raise ValueError('仅允许从当前 main 创建草稿或续传 main 历史上的已有草稿')
    if not matches:
        gh('release', 'create', tag, '--repo', REPO, '--draft', '--target', commit,
           '--title', 'EasyLauncher ' + tag, '--notes-file', str(notes))
        matches = [r for r in api('releases?per_page=100') if r['tag_name'] == tag]
    if len(matches) != 1:
        raise ValueError('无法唯一定位草稿，请检查 GitHub Releases')
    release = matches[0]
    if not release['draft'] or release['target_commitish'] != commit:
        raise ValueError('同名版本已发布或指向不同提交')
    if digest not in expected or not matches_notes(release):
        raise ValueError('同名草稿的说明或校验值不同，请核对草稿正文后重试')
    if not release['assets']:
        gh('release', 'upload', tag, str(patch), '--repo', REPO)
    current = api(f"releases/{release['id']}")
    assets = current['assets']
    check_tag(tag)
    if (current['tag_name'] != tag or current['target_commitish'] != commit or not current['draft']
            or len(assets) != 1 or assets[0]['name'] != patch.name
            or assets[0].get('digest') != 'sha256:' + digest or not matches_notes(current)):
        raise ValueError('草稿目标、附件或说明不一致，请检查草稿及未完成的上传')
    print('草稿已验证，确认后点击 Publish', current['html_url'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path, help='原版 1.4.1 ZIP')
    parser.add_argument('previous', type=Path, help='上个正式版的补丁 ZIP')
    parser.add_argument('--dry-run', action='store_true', help='仅本地构建验证')
    parser.add_argument('--notes', type=Path, help='可选的玩家更新摘要')
    args = parser.parse_args()
    commit = git('rev-parse', 'HEAD').decode().strip()
    if git('status', '--porcelain'):
        raise ValueError('请先提交或暂存到工作区之外，再运行发版检查')
    version = json.loads(git('show', f'{commit}:app/package.json'))['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('需要正式版本号')
    tag = 'v' + version
    if not args.dry_run:
        if not shutil.which('gh'):
            raise ValueError('请先安装 GitHub CLI 并运行 gh auth login')
        gh('auth', 'status', '--hostname', 'github.com')
    last = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', '--exclude', '*-*', commit).decode().strip()
    if tuple(map(int, last[1:].split('.'))) >= tuple(map(int, version.split('.'))):
        raise ValueError('请先提交新的 app 版本号')
    notes_path = f'docs/releases/{tag}.md'
    if args.notes:
        summary = args.notes.read_text(encoding='utf-8').strip()
    elif git('ls-tree', '--name-only', commit, '--', notes_path):
        summary = git('show', f'{commit}:{notes_path}').decode().strip()
    else:
        summary = git('log', '--no-merges', '--format=- %s', last + '..' + commit, '--', 'app').decode().strip()
    if not summary:
        raise ValueError('请用 --notes 提供更新摘要')
    subprocess.run([shutil.which('npm') or 'npm', 'run', 'check'], cwd=ROOT, check=True)
    subprocess.run([sys.executable, ROOT / 'tests/test_release_draft.py'], cwd=ROOT, check=True)
    dist = ROOT / 'dist' / tag
    dist.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dist) as temp:
        work = Path(temp)
        patch = work / f'EasyLauncher-1.4.1-update-{tag}.zip'
        build(args.base, patch, commit)
        output_hash = verify(args.base, args.previous, patch, work)
        if git('rev-parse', 'HEAD').decode().strip() != commit or git('status', '--porcelain'):
            raise ValueError('构建期间代码发生变化，请重试')
        notes = work / 'release.md'
        notes.write_text(f"""## 更新内容

{summary}

## 安装

1. 退出启动器和托盘，备份 data 文件夹。
2. 下载 {patch.name}，解压到 EasyLauncher.exe 所在目录。
3. 双击 Update.cmd，完成后重新启动。使用原版 1.4.1 或保留原版备份的旧补丁均可跳版。

ZIP SHA-256  `{sha(patch)}`

app.asar SHA-256  `{output_hash}`
""", encoding='utf-8')
        checksum = work / (patch.name + '.sha256')
        checksum.write_text(f'{sha(patch)}  {patch.name}\n', encoding='ascii')
        for file in [patch, checksum, notes]:
            staged = work / (file.name + '.copy')
            shutil.copyfile(file, staged)
            os.replace(staged, dist / file.name)
        print('三项安装校验通过', dist)
        if not args.dry_run:
            draft(tag, commit, patch, notes)


if __name__ == '__main__':
    main()
