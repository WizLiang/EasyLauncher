'use strict';

// These options determine which resources the game loads. Runtime options
// (including potion logging) and launcher restart options have separate lifetimes.
// PlayerPlugin and KnowledgeTestPlugin are left untouched when their feature is
// off during load. In-game controls can toggle visibility or stop a quiz later,
// but can't retrofit either component into an already loaded tab.
const reloadSettings = Object.freeze([
  'flashRenderMode', 'gameFrameRate', 'reduceStreetEffects', 'isolateMapPlayers', 'battleStatusDisplay',
  'mailAssist', 'meowQuizAssist', 'assistLevels', 'fashionFilters',
  'autoEightGates', 'autoDamo', 'carnivalOdds', 'weaponTrainingAssist', 'autoNinjaJigsaw',
  'missionCardsAssist', 'autoMerchantPotions',
]);

function hasGameTabs(guests) {
  for (const tabs of guests.values()) if (tabs.size) return true;
  return false;
}

function checkSettingChange(guests, key) {
  if (typeof key !== 'string') throw Error('未知设置');
  if (reloadSettings.includes(key) && hasGameTabs(guests)) {
    throw Error('请关闭所有游戏标签后再修改此设置');
  }
}

module.exports = { reloadSettings, hasGameTabs, checkSettingChange };
