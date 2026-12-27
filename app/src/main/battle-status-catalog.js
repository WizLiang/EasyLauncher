'use strict';
const path = require('path');
const { matches, readVerified } = require('./runtime-files');
const { atomicWrite } = require('./settings');
const { activityClasses } = require('./activity-classes');

// Both supported sources have the same compact data. Neither the source
// application nor its Flash helper is installed or executed.
const panel = {size:156882, sha256:'55b16ec2d673556668a410c5851d72cbfd11292744ecaa8f452b61603814813c'};
const catalog = {size:146690, sha256:'0789f8ab5a2a8b0b270ee535d96ffdb3fe89c6b2214b43b898a2867426bdbbc1'};
const source = {size:155364, sha256:'dd12b15ad888e5b8e085dc8d6b6e6d47af87ce76e4a52d88e10dba00c96c2e2a'};

function extract(file) {
  let data;
  if (path.extname(file).toLowerCase() === '.asar') {
    // Electron treats the selected ASAR as a directory. Only read this
    // fixed entry. Look up the JSON constant without running any bytecode.
    const bytes = readVerified(path.join(file,'src','flash','battle-unit-details.abc'),panel);
    const abc = activityClasses(Buffer.concat([Buffer.alloc(5),bytes]),new Set(['.EasyBattleStatusCatalog']));
    const json = abc?.strings.find(s=>s && s[0]==='{' && Buffer.byteLength(s)===catalog.size);
    if (json) data = Buffer.from(json);
  } else {
    const bytes = readVerified(file,source);
    data = Buffer.from(JSON.stringify(JSON.parse(bytes.toString('utf8'))));
  }
  if (!matches(catalog,data)) throw Error('不支持的战斗状态表');
  return data;
}

function createCatalog(root, log) {
  const local = path.join(root,'battle-status-catalog.json');
  let cached;
  function get() {
    if (cached === undefined) {
      try { cached = readVerified(local,catalog); }
      catch (error) {
        cached = null;
        if (error.code !== 'ENOENT') log('战斗状态名称校验失败，已使用原版名称');
      }
    }
    return cached;
  }
  function install(file) {
    const data = extract(file);
    atomicWrite(local,data.toString('utf8'));
    cached = data;
  }
  return {get,install};
}

module.exports = { createCatalog, valid:data=>matches(catalog,data) };
