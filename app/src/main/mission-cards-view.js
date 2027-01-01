'use strict';

const base = 'com.tencent.morefun.naruto.plugin.operatingActivity.activitys.christmas.';
const missionOwner = base + 'item.ChristmasTaskView';
const missionItem = base + 'item.ChrisTaskItem';
const executor = base + 'ChristmasProtoExecuter';
const model = base + 'ChristmasModel';
const remove = base + 'command.DelteTaskCommand';
const give = base + 'command.ZengSongTaskCommand';
const missionDependencies = [missionItem, executor, model, remove, give];
const merchant = 'EasyMissionMerchant';

// Use the original local component only. Never accept helper code from the movie.
function originalMerchant(profiles) {
  // This ABC defines EasyMissionCards itself. Loading the single-card
  // adapter alongside it would introduce a second class of the same name.
  for (const profile of Object.values(profiles || {})) {
    const encoded = profile?.variants?.m?.[2]?.[0];
    if (typeof encoded !== 'string' || encoded.length !== 18732) continue;
    const bytes = Buffer.from(encoded,'base64');
    if (require('crypto').createHash('sha256').update(bytes).digest('hex') ===
        '3e670c509c1abe012d021af4725d6828b3805be7388c95178c70cb6b40503864') {
      const abc = require('./activity-classes').activityClasses(bytes,new Set(['.EasyMissionCards']));
      const methods = {attach:'void,Sprite,Object', reply:'void,Object', consumeFull:'Boolean,Object'};
      if (Object.entries(methods).every(([name,signature]) => {
        const member = abc?.merchantStatics.get(name);
        return member?.kind === 1 && abc.names[member.id].ns?.kind === 22 &&
          abc.signatures[member.value]?.join() === signature;
      })) return bytes;
    }
  }
  return null;
}

function missionBindings(abc, original = false) {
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
  // Only offer batches when the model, both actions and all three native
  // responses are present together. A view update alone is not a receipt.
  const replies = ['onGetTaskRet', 'deleteTaskRet', 'onSendTaskRet'].map(name =>
    body(abc.classes.get(executor), name, 'void,SocketProtocol'));
  const field = (owner, name, type) => {
    const slot = abc.classes.get(owner)?.get(name);
    return slot?.kind === 0 && slot.type === type;
  };
  const ctor = owner => abc.signatures[abc.classes.get(owner)?.get('$init')?.value]?.slice(1).join(',');
  if (replies.every(b => b && b.locals >= 2 && b.code.indexOf(0x47) === b.code.length - 1) &&
      new Set(replies).size === replies.length &&
      field(model, 'taskInfo', 'Array') && field(model, 'friArr', 'Array') && field(model, 'endTime', 'uint') &&
      field(remove, 'index', 'int') && ctor(remove) === 'int' &&
      field(give, 'index', 'int') && field(give, 'name', 'ProtoPlayerKey') && ctor(give) === 'ProtoPlayerKey,int') {
    if (original) {
      const init = body(view,'initUI','void');
      const content = abc.names.findIndex(n => n?.kind === 7 && n.ns?.kind === 22 &&
        n.ns.name === '' && n.name === 'content');
      if (!init || !init.locals || content <= 0 || replies.includes(init)) return missionBindings(abc);
      const helper = 'EasyMissionCards';
      return [
        {body:init, helper, action:'attach', fields:[0,content]},
        ...replies.map((body,i) => ({body, helper, action:'reply', fields:[0], registers:[1],
          consumeFull:i === 0}))
      ];
    }
    return [
      {body:refresh, helper:merchant, action:'refresh', fields:[layout.id,0,0], registers:[0,2,1]},
      {body:close, helper:merchant, action:'close', fields:[layout.id], before:true},
      ...replies.map(b => ({body:b, helper:merchant, action:'reply', fields:[0], registers:[1]}))
    ];
  }
  // Older resources with only a compatible view retain single-card mode.
  const helper = 'EasyMissionCards';
  return [
    {body:refresh, helper, action:'refresh', fields:[layout.id,0], registers:[0,2]},
    {body:close, helper, action:'close', fields:[layout.id], before:true}
  ];
}

function missionHelper(batch = false) {
  const adapter = batch ? require('./missionmerchant-adapter.json') : require('./missioncards-adapter.json');
  return Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.missionCards\0'),
    Buffer.from(adapter.abc,'base64')]);
}

module.exports = {originalMerchant, missionOwner, missionItem, missionDependencies, merchant, missionBindings, missionHelper};
