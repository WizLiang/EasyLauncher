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
const { readActivityCode, patchActivityCode, patchActivityViews, attachDamoControls } = require('./activity-code-swf');

const {isCrew,patchCrew}=require('./crew-refresh');
const targetResource = url => isCrew(url) || isEntryResource(url) || isCoreFrameRateResource(url) || isHuntLifeResource(url) || isDamoResource(url) || isRankingStoreResource(url) || isJigsawResource(url) || isFashionResource(url) || isAssistResource(url) || isMapPlayerResource(url) || isSecretRollResource(url) || isFilteredPracticeResource(url) || isMeowQuizResource(url) || isMailboxResource(url) || isPeinEffectResource(url) || isBattleUnitResource(url) || isMadaraEffectResource(url);
const activityLabels = [
  ['autoDamo', '一键达摩', 'd'], ['autoNinjaJigsaw', '忍者拼图', 'j'],
  ['missionCardsAssist', '任务总动员辅助', 'm'], ['weaponTrainingAssist', '忍具特训辅助', 'w'],
  ['carnivalOdds', '嘉年华概率', 'c']
];
// Whole-movie replacements are keyed to the original response. Never stack
// two replacements. Apply compatible view hooks to the selected base once.
function combineActivityFallbacks(bytes, features, movie, report, adapters = {
  patchMissionCards, patchActivityWithJigsaw, patchWeaponTraining, patchDamo,
  patchActivityViews, attachDamoControls
}) {
  const wants = key => features.includes(key);
  let applied = '';
  const record = keys => { applied = keys; };
  const base = (wants('m') && adapters.patchMissionCards(bytes, wants('d'), record)) ||
    (wants('j') && adapters.patchActivityWithJigsaw(bytes, wants('d'), record));
  let output = base || bytes;
  let mode;
  const remaining = () => [...features].filter(key => !applied.includes(key)).join('');
  function addViews() {
    const keys = remaining();
    if (!/[djmw]/.test(keys)) return;
    const views = adapters.patchActivityViews(output, keys, output === bytes ? movie : undefined);
    if (!views) return;
    output = views.bytes;
    applied += views.applied;
    mode = '结构适配';
  }
  addViews();
  if (!base && remaining().includes('w')) {
    const training = adapters.patchWeaponTraining(bytes);
    if (training) {
      // Preserve every working view if the training base cannot host it.
      const prior = {output, applied, mode};
      output = training;
      applied = 'w';
      mode = undefined;
      addViews();
      if ([...prior.applied].some(key => !applied.includes(key))) {
        ({output, applied, mode} = prior);
      }
    }
  }
  if (remaining().includes('d')) {
    const legacy = !applied && adapters.patchDamo(bytes);
    const controls = !legacy && adapters.attachDamoControls(output, applied.includes('w'),
      output === bytes ? movie : undefined);
    if (legacy || controls) {
      output = legacy || controls;
      if (controls) mode = applied ? '含达摩控件识别' : '控件识别';
      applied += 'd';
    }
  }
  if (!applied) return null;
  report?.(applied, mode);
  return output;
}

function patchActivities(bytes, enabled, report) {
  const wantsOdds = enabled('carnivalOdds');
  const features = activityLabels.filter(([key,,id]) => id !== 'c' && enabled(key)).map(([,,id]) => id).join('');
  if (!features && !wantsOdds) return null;
  const movie = readActivityCode(bytes);
  let base = null, applied = '', mode;
  if (features) {
    base = patchActivityCode(bytes, features, movie);
    if (base) applied = features;
    else base = combineActivityFallbacks(bytes, features, movie, (keys, how) => {
      applied = keys;
      mode = how;
    });
  }
  // Existing variants are keyed to the original bytes. Attach the read-only
  // overlay last, even if a legacy variant already supplied the other features.
  if (wantsOdds) {
    let odds;
    try {
      odds = patchActivityViews(base || bytes, 'c', base ? undefined : movie, !!base);
    } catch (error) {
      // A failure in the optional overlay must not discard an already verified variant.
      if (!base) throw error;
    }
    if (odds) {
      report?.(applied + 'c', mode || '结构适配');
      return odds.bytes;
    }
  }
  if (base && (mode || applied !== features || wantsOdds)) report?.(applied, mode);
  return base;
}

const patchResource = (bytes, url, enabled, report, contents) => {
  if(isCrew(url))return patchCrew(bytes);
  if (isMadaraEffectResource(url)) return patchMadaraEffect(bytes, url);
  if (isBattleUnitResource(url)) return patchBattleUnitDetails(bytes, enabled('battleStatusDisplay'), report);
  if (isPeinEffectResource(url)) return patchPeinEffect(bytes);
  if (isCoreFrameRateResource(url)) return patchCoreFrameRate(bytes);
  if (isMailboxResource(url)) return patchMailbox(bytes);
  if (isMeowQuizResource(url)) return patchMeowQuiz(bytes);
  if (isMapPlayerResource(url)) {
    const isolate=enabled('isolateMapPlayers');
    if(!enabled('reduceStreetEffects'))return isolate?patchMapPlayers(bytes,enabled('mapPlayersHidden')):null;
    let base=null,error;
    if(isolate){
      try{base=patchMapPlayers(bytes,enabled('mapPlayersHidden'));}
      catch(e){error=e;}
    }
    const reduced=require('./street-effects').reduceStreet(base||bytes);
    if(!reduced&&error)throw error;
    if(isolate&&!!base!==!!reduced)report?.({street:!!reduced,isolated:!!base,
      reason:error instanceof FlashAssetError?'missingAsset':error?'exception':null});
    return reduced||base;
  }
  if (isSecretRollResource(url)) return patchSecretRoll(bytes);
  if (isFilteredPracticeResource(url)) return patchFilteredPractice(bytes);
  if (isAssistResource(url)) return patchAssist(bytes);
  if (isFashionResource(url)) return patchFashion(bytes);
  if (isHuntLifeResource(url)) return patchHuntLife(bytes);
  if (isDamoResource(url)) return patchActivities(bytes, enabled, report);
  if (isRankingStoreResource(url)) return patchRankingStore(bytes);
  if (isJigsawResource(url)) return patchJigsaw(bytes);
  return patchEntry(bytes, contents);
};

class VisibilityResource {
  constructor(contents, log, { target = targetResource, patch = patchResource, diagnostics,
    enabled = key => key !== 'carnivalOdds' && key !== 'reduceStreetEffects' && key !== 'autoMerchantPotions' && key !== 'autoNinjaJigsaw' && key !== 'mapPlayersHidden' && key !== 'gameFrameRate',
    patterns = [
      '*://res.huoying.qq.com/*/entry.swf*',
      '*://res.huoying.qq.com/*/flash/crew/CrewPlugin.swf*',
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
      '*://res.huoying.qq.com/*/flash/mail/MailPlugin.swf*'
    ] } = {}) {
    this.contents = contents; this.log = log; this.target = target; this.patch = patch; this.pending = new Set();
    this.api = contents.debugger; this.stopped = false;
    this.enabled = enabled;
    this.diagnostics = diagnostics;
    this.message = (_event, method, params) => { if (method === 'Fetch.requestPaused') this.respond(params); };
    this.api.on('message', this.message);
    this.ready = this.api.sendCommand('Fetch.enable', { patterns: patterns.map(urlPattern => ({ urlPattern, requestStage: 'Response' })) })
      .then(()=>diagnostics?.monitor(true))
      .catch(() => { diagnostics?.monitor(false); if (!this.stopped) log('玩家显示：资源适配初始化失败，保留原游戏资源'); });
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
    let finish, outcome='response', continued=false;
    const unsupported=[],failures=new Map();
    const options=new Map();
    const enabled=key=>{
      if(!options.has(key))options.set(key,this.enabled(key));
      return options.get(key);
    };
    let feature = '玩家显示', setting = null;
    const madara = isMadaraEffectResource(request.request.url);
    const sizeLimit = madara ? MADARA_EFFECT_MAX : MAX_MOVIE;
    if (madara) feature = '终焉斑特效';
    if (isBattleUnitResource(request.request.url)) feature = enabled('battleStatusDisplay') ? '不良状态显示' : '战斗特效清理';
    if (isPeinEffectResource(request.request.url)) feature = '神罚六天舞特效';
    if (isCoreFrameRateResource(request.request.url)) { feature = '游戏帧率'; setting = 'gameFrameRate'; }
    if (isMailboxResource(request.request.url)) { feature = '邮箱辅助'; setting = 'mailAssist'; }
    if (isMapPlayerResource(request.request.url)) {
      feature=[enabled('isolateMapPlayers')&&'屏蔽其他玩家',enabled('reduceStreetEffects')&&'减弱站街特效'].filter(Boolean).join('、');
    }
    if (isSecretRollResource(request.request.url)) { feature = '密卷辅助'; setting = 'assistLevels'; }
    if (isMeowQuizResource(request.request.url)) { feature = '喵问答辅助'; setting = 'meowQuizAssist'; }
    if (isFilteredPracticeResource(request.request.url)) { feature = '按收集属性修行'; setting = 'assistLevels'; }
    if (isAssistResource(request.request.url)) { feature = '忍者协助'; setting = 'assistLevels'; }
    if (isFashionResource(request.request.url)) { feature = '时装筛选'; setting = 'fashionFilters'; }
    if (isHuntLifeResource(request.request.url)) { feature = '八门修炼'; setting = 'autoEightGates'; }
    if(isCrew(request.request.url))feature='转职后原页刷新';
    const activity = isDamoResource(request.request.url);
    if (activity) {
      feature = activityLabels.filter(([key]) => enabled(key)).map(([, label]) => label).join('、');
    }
    if (isRankingStoreResource(request.request.url)) { feature = '商人体力药水'; setting = 'autoMerchantPotions'; }
    if (isJigsawResource(request.request.url)) { feature = '忍者拼图'; setting = 'autoNinjaJigsaw'; }
    try {
      if (!feature) return;
      if (setting && !enabled(setting)) return;
      if (!this.target(request.request.url)) return;
      const labels=feature.split('、');
      if (feature==='不良状态显示') labels.push('战斗特效清理');
      finish=this.diagnostics?.begin(request.request.url,labels);
      if (request.responseStatusCode !== 200 || request.responseErrorReason) return;
      outcome='oversize';
      const declared = (request.responseHeaders || []).find(h => h.name.toLowerCase() === 'content-length');
      if (declared && Number(declared.value) > sizeLimit) return;
      const budget = madara ? effects :
        (isBattleUnitResource(request.request.url) || isPeinEffectResource(request.request.url)) ? movies : null;
      if (budget) {
        release = await budget.acquire(this);
        if (this.stopped || this.contents.isDestroyed()) return;
        if (!release) {
          outcome='timeout';
          this.log(feature + '：等待资源处理超时，保留原游戏资源');
          return;
        }
      }
      const body = await api.sendCommand('Fetch.getResponseBody', { requestId: id });
      if (this.stopped || this.contents.isDestroyed()) return;
      if (body.body.length > sizeLimit * (body.base64Encoded ? 1.34 : 1)) return;
      const bytes = Buffer.from(body.body, body.base64Encoded ? 'base64' : 'utf8');
      const patched = await this.patch(bytes, request.request.url, enabled, (applied, mode) => {
        if (isMapPlayerResource(request.request.url)){
          const missing=applied.street?'屏蔽其他玩家':'减弱站街特效';
          if(applied.reason)failures.set(missing,applied.reason);
          else unsupported.push(missing);
          feature=applied.street?'减弱站街特效':'屏蔽其他玩家';
          this.log(missing+'：未能加载，保留原功能');
          return;
        }
        if (isBattleUnitResource(request.request.url)) {
          if (!applied.panel) unsupported.push('不良状态显示');
          if (!applied.cleanup) unsupported.push('战斗特效清理');
          if (applied.statusFallback==='panel') this.log('不良状态显示：资源过大，已跳过面板，保留战斗特效清理');
          else if (!applied.panel && enabled('battleStatusDisplay')) this.log('不良状态显示：未适配，保留原功能');
          if (applied.statusFallback==='names') this.log('不良状态显示：扩展名称未加载，保留原版名称和叠层显示');
          if (applied.statusFallback==='layers') this.log('不良状态显示：已跳过叠层合并，保留原版面板');
          if (!applied.cleanup) this.log('战斗特效清理：未适配，保留原功能');
          feature = [applied.panel && '不良状态显示',applied.cleanup && '战斗特效清理'].filter(Boolean).join('、');
          if (applied.structural) feature += '（结构适配）';
          return;
        }
        const selected = activityLabels.filter(([,label]) => feature.split('、').includes(label));
        const missing = selected.filter(([, ,key]) => !applied.includes(key)).map(([,label]) => label);
        unsupported.push(...missing);
        if (missing.length) this.log(missing.join('、') + '：游戏资源版本未适配，保留原功能');
        feature = selected.filter(([, ,key]) => applied.includes(key)).map(([,label]) => label).join('、');
        if (mode) feature += '（' + mode + '）';
      }, this.contents);
      if (this.stopped || this.contents.isDestroyed()) return;
      if (!patched) {
        outcome='unsupported';
        if(isMailboxResource(request.request.url)){
          this.log('邮箱辅助：日印和月印过滤未适配，已停用辅助提取。游戏原有的提取全部不会过滤附件。');
          return;
        }
        const resourcePath = new URL(request.request.url).pathname;
        this.log(feature + '：游戏资源版本未适配，保留原资源 ' + resourcePath);
        return;
      }
      const headers = (request.responseHeaders || []).filter(h => !['content-length', 'content-encoding', 'transfer-encoding', 'etag', 'content-md5'].includes(h.name.toLowerCase()));
      headers.push({ name: 'Content-Length', value: String(patched.length) }, { name: 'Cache-Control', value: 'no-store' });
      await api.sendCommand('Fetch.fulfillRequest', { requestId: id, responseCode: 200, responseHeaders: headers, body: patched.toString('base64') });
      fulfilled = true; if (!this.stopped) this.log(feature + '：Flash 资源已加载');
    } catch (error) {
      outcome=error instanceof FlashAssetError?'missingAsset':'exception';
      if (!this.stopped && !(error instanceof FlashAssetError)) this.log(feature + '：资源适配失败，保留原游戏资源（' + (error && error.message) + '）'); }
    finally {
      if (release) release();
      if (!fulfilled && !this.stopped && !this.contents.isDestroyed()) {
        try { await api.sendCommand('Fetch.continueRequest', { requestId: id }); continued=true; }
        catch (_) { outcome='resumeFailed'; }
      }
      this.pending.delete(id);
      if (!this.stopped) finish?.(fulfilled?'loaded':outcome,unsupported,continued,failures);
    }
  }
}
module.exports = { VisibilityResource, combineActivityFallbacks };
