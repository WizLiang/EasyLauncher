'use strict';

// The keys are the entire export vocabulary. Never attach URLs, identities,
// exception messages, partition names, or provider responses to a step.
const upgradeLabels = Object.freeze({
  native:'社区版账号库', none:'没有旧账号库', incompatible:'旧格式不适用',
  notDirect:'未确认从 1.4.1 直接升级', noBrowser:'未找到旧版区服目录',
  noMatch:'没有符合条件的区服会话', cardsOnly:'仅迁移账号卡', retained:'已保留旧会话待验证'
});
const partitionLabels = Object.freeze({
  absent:'启动时没有 Partitions 目录', empty:'启动时 Partitions 目录为空',
  other:'仅有其他浏览器目录', legacy:'存在旧版区服目录'
});
const localLabels = Object.freeze({
  localNoRecord:'原版账号库中未匹配到此账号的旧登录记录',
  localNoBrowser:'未找到旧版区服目录', localNoOwner:'没有该账号的旧版区服目录',
  localNoZone:'账号卡缺少有效区服', localOtherZone:'仅找到该账号其他区服的目录',
  localUnlinked:'区服目录存在，但未关联旧记录', localBlocked:'原版记录已停用或受保护',
  localClearing:'原区服正在清理',
  localFormat:'旧记录格式不适用', localRoute:'原登录入口不匹配', localExpired:'旧记录有效期不适用',
  localUnsupported:'未找到兼容的本机登录', localIdentity:'旧记录身份无法确认',
  localSession:'已识别原版会话格式', localCompatible:'可验证原设备登录',
  localAmbiguous:'角色与原浏览器无法唯一对应', localInactive:'原设备登录引用已停用'
});
const cardLabels={local:'本机待续登',stored:'旧记录保留',legacy:'旧版待验证',review:'登录待确认',saved:'已记住此设备',missing:'官方登录'};
function cardStates(accounts,sessions){
  return accounts.items.map(item=>{
    const card=sessions.cardForWindow(accounts.view(item),[]);
    if(card.loginNeedsReview)return 'review';
    if(card.deviceRemembered)return 'saved';
    if(card.canVerifyLegacy)return card.canContinueLocal?'local':'legacy';
    return card.originalLoginStored?'stored':'missing';
  });
}
function localStatusLabel(key) {
  return known(localLabels,key) ? localLabels[key] : undefined;
}
const stepLabels = Object.freeze({
  offered:'可验证旧会话', sourceBusy:'同 QQ 来源区服非空闲', stale:'选择已失效',
  legacy:'打开旧版官方登录', shared:'同 QQ 换区', saved:'打开已记住的角色',
  localReady:'已准备原设备登录，等待官方验证', localFailed:'未能恢复原设备登录',
  localReturned:'旧版直达返回官方入口，等待验证',
  loginHeld:'已保留本机登录，暂停直达', loginForgotten:'已主动忘记登录', cardRemoved:'已主动删除角色卡',
  temporary:'临时登录', fresh:'新登录', waiting:'等待官方登录',
  game:'已加载游戏入口，尚未确认角色', player:'游戏角色已加载', confirmed:'角色确认成功',
  loginPage:'主页面打开官方登录页', loginFrame:'加载了内嵌官方登录页',
  selectionPage:'加载了选区页', hallPage:'加载了游戏大厅', homePage:'返回游戏官网首页',
  qqMismatch:'账号不符', zoneMismatch:'区服不符', retry:'未确认就关闭，可重试',
  loadSlow:'仍在等待角色加载', loadTimeout:'未检测到角色加载完成',
  rejected:'角色未通过验证', timeout:'角色已加载，身份确认超时', failed:'加载失败',
  ambiguous:'身份信息不一致', checkFailed:'登录检查失败', missingIdentity:'未确认登录身份'
});
function known(labels,key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(labels,key);
}

function loginHistory() {
  const steps = [];
  function step(key) {
    if (!known(stepLabels,key) || steps[steps.length-1] === key) return;
    steps.push(key);
    if (steps.length > 8) steps.shift();
  }
  function summary(login) {
    if (!login) return undefined;
    const state = {
      legacyMigration:login.legacyMigration===true,
      awaitingConfirmation:login.awaitingConfirmation===true,
      heldLogin:login.heldLogin===true
    };
    if (known(upgradeLabels,login.upgrade)) {
      state.upgrade = login.upgrade;
      if (known(partitionLabels,login.partitionLayout)) state.partitionLayout = login.partitionLayout;
      state.originalLoginStored = login.originalLoginStored === true;
      const checks = Array.isArray(login.localChecks) ? login.localChecks.filter(localStatusLabel) : [];
      if (checks.length) state.localChecks = [...new Set(checks)];
      state.legacyPending = login.legacyPending === true;
      state.legacyConfirmed = login.legacyConfirmed === true;
    }
    if(Array.isArray(login.cardStates)){
      state.cardCounts=Object.fromEntries(Object.keys(cardLabels).map(key=>[key,login.cardStates.filter(v=>v===key).length]));
    }
    if (steps.length) state.steps = steps.slice();
    return state;
  }
  return {step,summary};
}

function describeLogin(login) {
  const lines = [];
  if (known(upgradeLabels,login?.upgrade)) {
    const labels = [upgradeLabels[login.upgrade]];
    if (known(partitionLabels,login.partitionLayout)) labels.push(partitionLabels[login.partitionLayout]);
    if (login.originalLoginStored === true) labels.push('原加密库保留旧登录记录');
    if (login.legacyPending) labels.push('有旧会话待验证');
    if (login.legacyConfirmed) labels.push('有旧会话已确认');
    lines.push('升级状态 ' + labels.join('，'));
    if (Array.isArray(login.localChecks)) {
      const local = [...new Set(login.localChecks.map(localStatusLabel).filter(Boolean))];
      if (local.length) lines.push('本机续登检查 ' + local.join('，'));
    }
  }
  if(login?.cardCounts){
    const counts=Object.keys(cardLabels).filter(k=>Number.isSafeInteger(login.cardCounts[k])&&login.cardCounts[k]>0);
    if(counts.length)lines.push('账号卡状态 ' + counts.map(k=>cardLabels[k]+' '+login.cardCounts[k]).join('，'));
  }
  const stages = Array.isArray(login?.steps) ? login.steps.filter(s=>known(stepLabels,s)) : [];
  if (stages.length) lines.push('最近登录步骤（所有标签） ' + stages.map(s=>stepLabels[s]).join(' → '));
  return lines;
}
module.exports = {cardStates,loginHistory,describeLogin,localStatusLabel};
