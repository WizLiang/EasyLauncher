'use strict';
const assets = require('./flash-assets');
const crypto = require('crypto');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const activityVersions = new Map([
  ['f064a284dd075a89ceaf7a412c1d8dd91151011c4344d81eed45d04cd812a50d', {
    missionCards: ['mission-cards-11.40.swf', '37068914dd3ae3a690e4737757786b50f18574a17cb5ab9261d045e0d9ee7a21'],
    damo: ['damo-11.40.swf', '55b4ca5ee5a4879550c41fc4b74896c17bb6cd5eb5488ae9ee3bafda741ac31e'],
    missionCardsDamo: ['mission-cards-damo-11.40.swf', '195224fb736d4f7526b9749d7d84d447078ce21e1d9007eac0159d172d0e0a83']
  }],
  ['bba0669559fee89e874e0810d9c5f691d67aa427f9fa65dacbf9928473fe3299', {
    missionCards: ['mission-cards-11.39.swf', '2bcf226c76e30370427c2d6725b205407999042316662185b2aa951aa9dcc424'],
    damo: ['damo-11.39.swf', '48b1c12bc9429fd70f7c5886f4e32ac8fbf191150d64ab29e2b355f6986d009f'],
    missionCardsDamo: ['mission-cards-damo-11.39.swf', '0968682e3dca8b98c07b6a9ba734276512596d3991f824b8ca423a94e190e6fb']
  }],
  ['0b5aaaf306f0e6694428819373bffe3d27685611b5a23b3ef0f49b8ec6790d7e', {
    damo: ['damo.swf', '6b36dbacf48e5beaf2996ad1be44aada19ead584d4b55eae8d8ef63d1227306a'],
    jigsaw: ['jigsaw-activity.swf', '0abd3c444fac7704cec39ffd423b9e4e0b77b0a050f0be146cd107fb580f3e00'],
    both: ['jigsaw-damo-activity.swf', 'a1ef337b0c80de3507750e3d10cb4e4b84340d884db14184c7309309682925e0']
  }],
  ['f3461d52372381269db917d10b8a56e5062433ecd715d266f365c8730ca21aab', {
    damo: ['damo-11.38.swf', 'b1ddfe7cfefebbcff9fb4647f58528d166d44121df3d6309ccb4f4cd180dbcce'],
    jigsaw: ['jigsaw-activity-11.38.swf', 'bb6b07f9c5c51c8148b3a9fd81b4b2de00b045ef198e97579db536d4fce36aea'],
    both: ['jigsaw-damo-activity-11.38.swf', '43d4c3d472ed72ecaac700a9bf800c0cd2f778ff91b4165b623463bddf926023']
  }]
]);
const loadedPatches = new Map();
function isDamoResource(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && url.hostname === 'res.huoying.qq.com' &&
      !url.port && !url.username && !url.password && /^\/NarutoBeta[\w.]+\/flash\/operatingActivity\/OperatingActivityPlugin\.swf$/.test(url.pathname);
  } catch (_) { return false; }
}
function patchActivity(data, feature) {
  const version = activityVersions.get(hash(data));
  if (!version?.[feature]) return null;
  const [file, expectedHash] = version[feature];
  if (!loadedPatches.has(file)) {
    const candidate = assets.optional(file);
    if (!candidate) return null;
    if (hash(candidate) !== expectedHash) throw new Error('活动补丁校验失败');
    loadedPatches.set(file, candidate);
  }
  return loadedPatches.get(file);
}
function patchDamo(data) {
  return patchActivity(data, 'damo');
}
function patchActivityWithJigsaw(data, damoEnabled, report) {
  const both = damoEnabled && patchActivity(data, 'both');
  if (both) { report?.('dj'); return both; }
  const single = patchActivity(data, 'jigsaw');
  if (single) report?.('j');
  return single;
}
function patchMissionCards(data, damoEnabled = false, report) {
  const both = damoEnabled && patchActivity(data, 'missionCardsDamo');
  if (both) { report?.('dm'); return both; }
  const single = patchActivity(data, 'missionCards');
  if (single) report?.('m');
  return single;
}
module.exports = { isDamoResource, patchDamo, patchActivityWithJigsaw, patchMissionCards };
