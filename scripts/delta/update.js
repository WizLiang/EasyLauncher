'use strict';
process.noAsar = true;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const hash = data => crypto.createHash('sha256').update(data).digest('hex');
function run(root) {
  const target = path.join(root, 'resources', 'app.asar');
  const sourceHash = '8f4b03afb28faf2ae5ca457b765c4c066cb9e5b5b27cf1d3fcc0c282613cd57a';
  const { outputHash, operations } = JSON.parse(fs.readFileSync(path.join(__dirname, 'delta.json'), 'utf8'));
  const current = hash(fs.readFileSync(target));
  if (current === outputHash) return console.log('该版本已经安装。');
  const backup = target + '.before-pr6';
  if (!fs.existsSync(backup) && current !== sourceHash) throw new Error('需要指定的原版 1.4.1 app.asar 或它的原始备份。');
  const old = fs.readFileSync(fs.existsSync(backup) ? backup : target);
  if (hash(old) !== sourceHash) throw new Error('原版备份校验失败，请从原版 1.4.1 恢复。');
  const chunks = operations.map(op => typeof op === 'string' ? Buffer.from(op, 'base64') : old.slice(op[0], op[0] + op[1]));
  const next = Buffer.concat(chunks);
  if (hash(next) !== outputHash) throw new Error('补丁校验失败，请重新解压更新包。');
  try {
    fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  if (hash(fs.readFileSync(backup)) !== sourceHash) throw new Error('备份文件与底包不匹配，请另存现有备份后重试。');
  const temp = target + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(temp, next, { flag: 'wx' });
    if (hash(fs.readFileSync(temp)) !== outputHash) throw new Error('写入校验失败。');
    fs.renameSync(temp, target);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  console.log('更新完成，可以打开 EasyLauncher。原版 1.4.1 备份保存在 resources/app.asar.before-pr6。');
}
try { run(process.argv[2] || __dirname); } catch (err) { console.error(err.message); process.exitCode = 1; }
