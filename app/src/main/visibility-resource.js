'use strict';
const { FlashAssetError } = require('./flash-assets');
const { effects, movies } = require('./resource-budget');
const { isEntryResource, patchEntry, MAX_MOVIE } = require('./visibility-swf');
const { isHuntLifeResource, patchHuntLife } = require('./huntlife-swf');
const { isDamoResource, patchDamo, patchActivityWithJigsaw, patchMissionCards } = require('./damo-swf');
const { isRankingStoreResource, patchRankingStore } = require('./ranking-store-swf');
const { isJigsawResource, patchJigsaw } = require('./jigsaw-swf');
const { isFashionResource, patchFashion } = require('./fashion-filters-swf');
const { isAssistResource, patchAssist } = require('./assist-levels-swf');
const { isMapPlayerResource, patchMapPlayers } = require('./map-player-isolation-swf');
const { isSecretRollResource, patchSecretRoll } = require('./secret-roll-effect-swf');
const { isMeowQuizResource, patchMeowQuiz } = require('./meow-quiz-swf');
const { isFilteredPracticeResource, patchFilteredPractice } = require('./filtered-practice-swf');
const { isMailboxResource, patchMailbox } = require('./mailbox-swf');
const { corePattern, isCoreFrameRateResource, patchCoreFrameRate } = require('./core-frame-rate-swf');
const { peinEffectPattern, isPeinEffectResource, patchPeinEffect } = require('./pein-effect-swf');
const { battleUnitPattern, isBattleUnitResource, patchBattleUnitDetails } = require('./battle-unit-details-swf');
const { madaraEffectPatterns, isMadaraEffectResource, MADARA_EFFECT_MAX, patchMadaraEffect } = require('./madara-effect-swf');
const { patchWeaponTraining } = require('./weapon-training-swf');
const { patchActivityCode } = require('./activity-code-swf');
const { MAP_PATTERNS, MAP_IMAGE_MAX, isMapResource, patchMapImage } = require('./map-resource');

// 按替换图字节判断真实类型，避免 JPEG URL 返回 PNG 素材时 Chromium 解码失败。
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const imageMimeOf = bytes => bytes.length >= 4 && bytes.slice(0, 4).equals(PNG_SIGNATURE) ? 'image/png' : 'image/jpeg';

const targetResource = url => isEntryResource(url) || isCoreFrameRateResource(url) || isHuntLifeResource(url) || isDamoResource(url) || isRankingStoreResource(url) || isJigsawResource(url) || isFashionResource(url) || isAssistResource(url) || isMapPlayerResource(url) || isSecretRollResource(url) || isFilteredPracticeResource(url) || isMeowQuizResource(url) || isMailboxResource(url) || isPeinEffectResource(url) || isBattleUnitResource(url) || isMadaraEffectResource(url) || isMapResource(url);
const patchResource = (bytes, url, enabled) => {
  if (isMapResource(url)) return patchMapImage(bytes, url, enabled);
  if (isMadaraEffectResource(url)) return patchMadaraEffect(bytes, url);
  if (isBattleUnitResource(url)) return patchBattleUnitDetails(bytes, enabled('battleStatusDisplay'));
  if (isPeinEffectResource(url)) return patchPeinEffect(bytes);
  if (isCoreFrameRateResource(url)) return patchCoreFrameRate(bytes);
  if (isMailboxResource(url)) return patchMailbox(bytes);
  if (isMeowQuizResource(url)) return patchMeowQuiz(bytes);
  if (isMapPlayerResource(url)) return patchMapPlayers(bytes, enabled('mapPlayersHidden'));
  if (isSecretRollResource(url)) return patchSecretRoll(bytes);
  if (isFilteredPracticeResource(url)) return patchFilteredPractice(bytes);
  if (isAssistResource(url)) return patchAssist(bytes);
  if (isFashionResource(url)) return patchFashion(bytes);
  if (isHuntLifeResource(url)) return patchHuntLife(bytes);
  if (isDamoResource(url)) {
    const features = (enabled('autoDamo') ? 'd' : '') +
      (enabled('autoNinjaJigsaw') ? 'j' : '') +
      (enabled('missionCardsAssist') ? 'm' : '') +
      (enabled('weaponTrainingAssist') ? 'w' : '');
    if (!features) return null;
    const combined = patchActivityCode(bytes, features);
    if (combined) return combined;
    if (enabled('weaponTrainingAssist')) {
      const training = patchWeaponTraining(bytes);
      if (training) return training;
    }
    const damoEnabled = enabled('autoDamo');
    if (enabled('missionCardsAssist')) {
      const missionCards = patchMissionCards(bytes, damoEnabled);
      if (missionCards) return missionCards;
    }
    if (enabled('autoNinjaJigsaw')) {
      const jigsaw = patchActivityWithJigsaw(bytes, damoEnabled);
      if (jigsaw) return jigsaw;
    }
    return damoEnabled ? patchDamo(bytes) : null;
  }
  if (isRankingStoreResource(url)) return patchRankingStore(bytes);
  if (isJigsawResource(url)) return patchJigsaw(bytes);
  return patchEntry(bytes);
};

class VisibilityResource {
  constructor(contents, log, { target = targetResource, patch = patchResource,
    enabled = key => key !== 'autoMerchantPotions' && key !== 'autoNinjaJigsaw' && key !== 'mapPlayersHidden' && key !== 'gameFrameRate',
    patterns = [
      '*://res.huoying.qq.com/*/entry.swf*',
      corePattern,
      peinEffectPattern,
      ...madaraEffectPatterns,
      battleUnitPattern,
      '*://res.huoying.qq.com/*/flash/huntLife/HuntLifePlugin.swf*',
      '*://res.huoying.qq.com/*/flash/operatingActivity/OperatingActivityPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/rankingStore/RankingStorePlugin.swf*',
      '*://res.huoying.qq.com/*/assets/miniGame/800034.swf*',
      '*://res.huoying.qq.com/*/flash/tabard/TabardPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/ninjaAid/NinjaAidPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/player/PlayerPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/secretRoll/SecretRollPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/knowledgeTest/KnowledgeTestPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/ninja/NinjaPlugin.swf*',
      '*://res.huoying.qq.com/*/flash/mail/MailPlugin.swf*',
      ...MAP_PATTERNS
    ] } = {}) {
    this.contents = contents; this.log = log; this.target = target; this.patch = patch; this.pending = new Set();
    this.api = contents.debugger; this.stopped = false;
    this.enabled = enabled;
    this.message = (_event, method, params) => { if (method === 'Fetch.requestPaused') this.respond(params); };
    this.api.on('message', this.message);
    this.ready = this.api.sendCommand('Fetch.enable', { patterns: patterns.map(urlPattern => ({ urlPattern, requestStage: 'Response' })) })
      .catch(() => { if (!this.stopped) log('玩家显示：资源适配初始化失败，保留原游戏资源'); });
    contents.once('destroyed', () => this.stop());
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    // WebContents.debugger is a native getter and throws after WebContents destruction.
    this.api.removeListener('message', this.message);
    effects.cancel(this);
    movies.cancel(this);
    this.pending.clear();
  }
  async respond(request) {
    if (this.stopped || this.contents.isDestroyed()) return;
    const api = this.api, id = request.requestId;
    if (this.pending.has(id)) return;
    this.pending.add(id);
    let fulfilled = false, release;
    let feature = '玩家显示', setting = null;
    const madara = isMadaraEffectResource(request.request.url);
    const map = isMapResource(request.request.url);
    const sizeLimit = map ? MAP_IMAGE_MAX : madara ? MADARA_EFFECT_MAX : MAX_MOVIE;
    if (madara) feature = '终焉斑特效';
    if (map) feature = '地图美化';
    if (isBattleUnitResource(request.request.url)) feature = this.enabled('battleStatusDisplay') ? '不良状态显示' : '战斗特效清理';
    if (isPeinEffectResource(request.request.url)) feature = '神罚六天舞特效';
    if (isCoreFrameRateResource(request.request.url)) { feature = '游戏帧率'; setting = 'gameFrameRate'; }
    if (isMailboxResource(request.request.url)) { feature = '邮箱辅助'; setting = 'mailAssist'; }
    if (isMapPlayerResource(request.request.url)) { feature = '屏蔽其他玩家'; setting = 'isolateMapPlayers'; }
    if (isSecretRollResource(request.request.url)) { feature = '密卷辅助'; setting = 'assistLevels'; }
    if (isMeowQuizResource(request.request.url)) { feature = '喵问答辅助'; setting = 'meowQuizAssist'; }
    if (isFilteredPracticeResource(request.request.url)) { feature = '按收集属性修行'; setting = 'assistLevels'; }
    if (isAssistResource(request.request.url)) { feature = '忍者协助'; setting = 'assistLevels'; }
    if (isFashionResource(request.request.url)) { feature = '时装筛选'; setting = 'fashionFilters'; }
    if (isHuntLifeResource(request.request.url)) { feature = '八门修炼'; setting = 'autoEightGates'; }
    const activity = isDamoResource(request.request.url);
    if (activity) {
      const features = [['autoDamo', '一键达摩'], ['autoNinjaJigsaw', '忍者拼图'], ['missionCardsAssist', '任务总动员辅助'], ['weaponTrainingAssist', '忍具特训辅助']];
      feature = features.filter(([key]) => this.enabled(key)).map(([, label]) => label).join('、');
    }
    if (isRankingStoreResource(request.request.url)) { feature = '商人体力药水'; setting = 'autoMerchantPotions'; }
    if (isJigsawResource(request.request.url)) { feature = '忍者拼图'; setting = 'autoNinjaJigsaw'; }
    try {
      if (activity && !feature) return;
      if (setting && !this.enabled(setting)) return;
      // 关闭美化时直接放行，避免读取并复制地图响应体到主进程
      if (map && !this.enabled('mapBeauty')) return;
      if (!this.target(request.request.url) || request.responseStatusCode !== 200 || request.responseErrorReason) return;
      // 地图只用 URL 选图，不读取远端响应体，避免大图占用主进程内存
      let bytes = null;
      if (!map) {
        const declared = (request.responseHeaders || []).find(h => h.name.toLowerCase() === 'content-length');
        if (declared && Number(declared.value) > sizeLimit) return;
        const budget = madara ? effects :
          (isBattleUnitResource(request.request.url) || isPeinEffectResource(request.request.url)) ? movies : null;
        if (budget) {
          release = await budget.acquire(this);
          if (this.stopped || this.contents.isDestroyed()) return;
          if (!release) {
            this.log(feature + '：等待资源处理超时，保留原游戏资源');
            return;
          }
        }
        const body = await api.sendCommand('Fetch.getResponseBody', { requestId: id });
        if (this.stopped || this.contents.isDestroyed()) return;
        if (body.body.length > sizeLimit * (body.base64Encoded ? 1.34 : 1)) return;
        bytes = Buffer.from(body.body, body.base64Encoded ? 'base64' : 'utf8');
      }
      const patched = await this.patch(bytes, request.request.url, this.enabled);
      if (this.stopped || this.contents.isDestroyed()) return;
      if (!patched) {
        if (map) return; // 地图未命中素材 → 静默使用原图
        const resourcePath = new URL(request.request.url).pathname;
        this.log(feature + '：游戏资源版本未适配，保留原资源 ' + resourcePath);
        return;
      }
      const dropped = ['content-length', 'content-encoding', 'transfer-encoding', 'etag', 'content-md5'];
      if (map) dropped.push('content-type'); // 替换图格式可能与请求不同，按实际字节重设
      const headers = (request.responseHeaders || []).filter(h => !dropped.includes(h.name.toLowerCase()));
      if (map) headers.push({ name: 'Content-Type', value: imageMimeOf(patched) });
      headers.push({ name: 'Content-Length', value: String(patched.length) }, { name: 'Cache-Control', value: 'no-store' });
      await api.sendCommand('Fetch.fulfillRequest', { requestId: id, responseCode: 200, responseHeaders: headers, body: patched.toString('base64') });
      fulfilled = true; if (!this.stopped) this.log(feature + '：Flash 资源已加载');
    } catch (error) { if (!this.stopped && !(error instanceof FlashAssetError)) this.log(feature + '：资源适配失败，保留原游戏资源（' + (error && error.message) + '）'); }
    finally {
      if (release) release();
      if (!fulfilled && !this.stopped && !this.contents.isDestroyed()) { try { await api.sendCommand('Fetch.continueRequest', { requestId: id }); } catch (_) {} }
      this.pending.delete(id);
    }
  }
}
module.exports = { VisibilityResource };
