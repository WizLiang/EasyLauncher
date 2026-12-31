'use strict';

const pkg = 'com.tencent.morefun.naruto.plugin.operatingActivity.activitys.christmas.item.';
const missionOwner = pkg + 'ChristmasTaskView';
const missionItem = pkg + 'ChrisTaskItem';

function missionBindings(abc) {
  const view = abc.classes.get(missionOwner), item = abc.classes.get(missionItem);
  const layout = view?.get('m_layout');
  if (layout?.kind !== 0 || layout.type !== 'EasyLayout') return null;
  function body(owner, name, signature, kind = 1) {
    const member = owner?.get(name);
    const method = member?.kind === kind && abc.methods.get(member.value);
    return method && method.signature?.join(',') === signature ? method : null;
  }
  const refresh = body(view, 'updateData', 'void,uint,Array');
  const close = body(view, 'dispose', 'void');
  // R2 holds the sorted list assigned to the native layout at normal return.
  if (!refresh || refresh.locals < 3 || refresh.code.indexOf(0x47) !== refresh.code.length - 1 ||
      !close || !close.locals || !body(item, 'data', 'void,Object', 3) ||
      !body(item, '_click', 'void,MouseEvent') || !body(item, 'conFirm', 'void,int,Object,Boolean')) return null;
  const helper = 'EasyMissionCards';
  return [
    {body:refresh, helper, action:'refresh', fields:[layout.id,0], registers:[0,2]},
    {body:close, helper, action:'close', fields:[layout.id], before:true}
  ];
}

function missionHelper() {
  return Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.missionCards\0'),
    Buffer.from(require('./missioncards-adapter.json').abc,'base64')]);
}

module.exports = {missionOwner, missionItem, missionBindings, missionHelper};
