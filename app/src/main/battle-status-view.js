'use strict';
const { activityClasses, u30 } = require('./activity-classes');
const { matches } = require('./runtime-files');
const catalog = require('./battle-status-catalog');

const original = {size:97871, sha256:'74bc57b360eed09242afda91df7fa5b5ec3a2a93a1a5fb965edc0374b99e9581'};
const adapter = Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.battleStatus\0'),
  Buffer.from(require('./battlestatus-adapter.json').abc,'base64')]);

// Only the checked 1.4.1 helper reaches here. Keep the existing string
// index, so status captions, colours, skill links and the detail view use
// exactly the same table. Do not copy any method from the imported file.
function upgradePanel(library, data) {
  const abc = activityClasses(library,new Set(['.EasyBattleUnitDetails']));
  if (!abc?.conditions || abc.conditions.signature.join() !== 'String,Array') return null;
  let result = abc.assemble([{body:abc.conditions,helper:'EasyBattleStatus',action:'group',
    registers:[1],fields:[0],before:true}]);
  if (catalog.valid(data)) {
    const old = abc.strings.find(s=>s && s.length>30000 && matches(original,Buffer.from(s)));
    if (old) {
      const field = Buffer.concat([u30(original.size),Buffer.from(old)]);
      const pos = result.indexOf(field);
      if (pos>=0 && pos===result.lastIndexOf(field)) {
        result = Buffer.concat([result.subarray(0,pos),u30(data.length),data,result.subarray(pos+field.length)]);
      }
    }
  }
  return result;
}

module.exports = { adapter, upgradePanel };
