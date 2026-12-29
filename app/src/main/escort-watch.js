'use strict';

// This is the entire expression evaluated in the guest. The user's list never enters it.
function readOpenBox() {
  try {
    const movies = [...document.querySelectorAll('object,embed')].filter(m => typeof m.easyEscortWatch === 'function');
    if (movies.length !== 1) return 'unavailable';
    const value = movies[0].easyEscortWatch();
    return typeof value === 'string' && value.length <= 16384 ? value : 'invalid';
  } catch { return 'bridgeError'; }
}
const expression = '(' + readOpenBox.toString() + ')()';
const pending = new WeakMap();
const states = new Set(['busy', 'closed', 'other', 'multiple', 'limit', 'unavailable', 'sceneError', 'panelError', 'bridgeError']);
const kinds = new Set(['quota', 'route', 'target', 'attack', 'role', 'coupon', 'copper', 'cost', 'free']);
const zone = /^[0-9０-９]{1,6}区[-－—](.+)$/u;
const normalize = s => s.normalize('NFKC').replace(/\s+/gu, '');

// Compare text supplied by Flash, independent of how each platform draws it.
// Never match a bare term against a server number or a suffix of that number.
function nameParts(text, ignoreDecorations, unwrap = false) {
  const clean = normalize(text).replace(/[\u200B\uFE0E\uFE0F]/gu, '');
  const match = /^([0-9]{1,6})区[-—](.*)$/u.exec(clean);
  let name = match ? match[2] : clean;
  if (ignoreDecorations) {
    const bare = name.replace(/^(?:[\p{P}\p{S}\p{Co}]\p{M}*\u200D?)+/u, '');
    // A wrapped keyword such as 【风】 can be entered as-is. Do not remove
    // punctuation from the middle of a name, or a delimiter from a plain term.
    name = unwrap && bare !== name ? bare.replace(/(?:[\p{P}\p{S}\p{Co}]\p{M}*\u200D?)+$/u, '') : bare;
  }
  return { zone:match ? match[1] : '', name };
}

function matches(label, term, prefs) {
  if (prefs.exact) return exactMatch(label, term);
  const role = nameParts(label, prefs.ignoreDecorations);
  const {zone, name} = nameParts(term, prefs.ignoreDecorations, true);
  if (!name || (zone && zone !== role.zone)) return false;
  return prefs.prefix ? role.name.startsWith(name) : role.name.includes(name);
}

function sameName(a, b, prefs) {
  if (prefs.exact) return true; // Both entries already matched the full term.
  return nameParts(a, prefs.ignoreDecorations, true).name === nameParts(b, prefs.ignoreDecorations, true).name;
}

function preferences(input) {
  if (typeof input?.list !== 'string' || input.list.length > 1024 ||
      typeof input.exact !== 'boolean' || typeof input.couponsOnly !== 'boolean') return null;
  const terms = [...new Set(input.list.split(/[\n,，、]/u).map(s => s.trim()).filter(Boolean))];
  if (terms.length > 30 || terms.some(s => s.length > 48)) return null;
  const { prefix = false, ignoreDecorations = false } = input;
  if (typeof prefix !== 'boolean' || typeof ignoreDecorations !== 'boolean' ||
      (prefix && input.exact) || (ignoreDecorations && !prefix)) return null;
  if (prefix && terms.some(term => {
    const { name } = nameParts(term, ignoreDecorations, true);
    return ignoreDecorations ? !/[\p{L}\p{N}]/u.test(name) : !/[^\p{Z}\p{Cc}\p{Cf}\p{M}]/u.test(name);
  })) return null;
  return { terms, exact:input.exact, couponsOnly:input.couponsOnly, prefix, ignoreDecorations };
}

function identity(label, word) {
  const name = zone.exec(label);
  return name && !zone.test(word) ? name[1] : label;
}

function exactMatch(label, word) {
  return identity(label, word).normalize('NFC') === word.normalize('NFC');
}

function validTag(t) {
  if (!kinds.has(t?.kind) || typeof t.value !== 'string' || typeof t.path !== 'string' ||
      t.path.length > 120 || !/^(?:[1-9]\d{0,3}\/)+$/.test(t.path) ||
      !Number.isFinite(t.y) || t.y < 0 || t.y > 65536) return false;
  if (t.slot !== undefined && (!Number.isInteger(t.slot) || t.slot < 0 || t.slot >= 1000)) return false;
  if (t.kind === 'role') return t.value.trim().length > 0 && t.value.length <= 48 && !/[\u0000-\u001f\u007f]/u.test(t.value);
  if (t.kind === 'attack') return ['', 'text', 'button', 'listener', 'disabled'].includes(t.value);
  return t.kind === 'quota' ? /^[0-3]\/3$/.test(t.value) : t.value === '';
}

// Paths are parent IDs from the visible display tree. Pick only the branch containing
// a single row marker. Never pair labels by distance, by array order, or across branches.
function rowScope(anchor, anchors, tags) {
  // A path such as "1/8/12/" includes the immediate parent (12) and a trailing separator.
  const parts = anchor.path.split('/').filter(Boolean);
  let prefix = parts[0] + '/';
  for (const part of parts.slice(1)) {
    prefix += part + '/';
    if (anchors.filter(t => t.path.startsWith(prefix)).length === 1)
      return tags.filter(t => t.path.startsWith(prefix));
  }
  return [];
}

// A single visible row may be wrapped with unrelated icons. Only a shared
// provider slot, or the branch shared by the name and its anchor, can own a
// reward. The whole list is not a row even if it has exactly one route.
function rowDetails(scope, anchor, role) {
  if (!role) return [];
  const slot = role.slot ?? anchor.slot;
  if (slot !== undefined) return scope.filter(t => t.slot === slot);
  let group = anchor.path;
  while (group && !role.path.startsWith(group))
    group = group.slice(0, group.lastIndexOf('/', group.length - 2) + 1);
  return group ? scope.filter(t => t.slot === undefined && t.path.startsWith(group)) : [];
}

const scrollStates = new Set(['unseen','multiple','seen','fixed','top','middle','bottom']);
const refreshStates = new Set(['unseen','text','control']);
const validPaging = info => scrollStates.has(info?.scroll) && refreshStates.has(info?.refresh) &&
  (info.total === undefined || (Number.isInteger(info.total) && info.total >= 0 && info.total <= 1000));

// A recycled list can show [1,2,3] then [2,3,4]. An index is trustworthy
// only when all visible rows have a unique, consecutive data binding.
function visibleRange(entries, total, paging) {
  if (!total || total < entries.length || entries.some(r => !r.label || r.conflict)) return;
  const start = entries[0].slot;
  const contiguous = start !== undefined && start + entries.length <= total &&
    entries.every((e, i) => e.slot === start + i);
  if (!contiguous && entries.some(e => e.slot !== undefined)) return;
  paging.total = total;
  if (total === entries.length) {
    // A positive range or multiple bars contradict a single-page provider.
    paging.scroll = ['fixed','unseen','seen'].includes(paging.scroll) ? 'fixed' : 'seen';
    return;
  }
  if (!contiguous) return;
  const end = start + entries.length;
  const at = start === 0 ? 'top' : end === total ? 'bottom' : 'middle';
  if (!['unseen','seen',at].includes(paging.scroll)) {
    paging.scroll = 'seen';
    return;
  }
  paging.first = start + 1;
  paging.scroll = at;
}

// Only fixed categories and bounded counts can leave the adapter. Never
// log Flash class names, raw fields, text, terms or identifiers.
const layoutStates = new Set(['missing','panel','unlinked','multiple','bound','wrapped','grid','absent','unsupported','outside','unverified','fallback']);
const readStages = new Set(['layout','display','provider','binding','reward','scroll','summary']);
function evidenceOf(value) {
  if (!layoutStates.has(value?.layout)) return null;
  const {layout,renderers,bound,features} = value;
  if (![renderers,bound,features].every(n=>Number.isInteger(n) && n>=0 && n<=3000) || features>31) return null;
  const result={layout,renderers,bound,features};
  // Bitset for optional reward items, reward currency and fee. No field values or exception text.
  if (Number.isInteger(value.issues) && value.issues>0 && value.issues<=7) result.issues=value.issues;
  if (Number.isInteger(value.skin) && value.skin>0 && value.skin<=255) result.skin=value.skin;
  if (Number.isInteger(value.icons) && value.icons>0 && value.icons<=63) result.icons=value.icons;
  if (value.origin==='layout' && bound===3 && Number.isInteger(value.nameRows) && value.nameRows>=0 &&
      value.nameRows<=32 && Number.isInteger(value.zoneRows) && value.zoneRows>=0 && value.zoneRows<=value.nameRows) {
    result.nameRows=value.nameRows;
    result.zoneRows=value.zoneRows;
  }
  if (layout==='fallback' && readStages.has(value.fault)) result.fault=value.fault;
  if (['layout','panel','task'].includes(value.origin)) result.origin=value.origin;
  return result;
}

function summarize(raw, prefs) {
  if (states.has(raw)) return { state:raw };
  if (typeof raw !== 'string' || raw.length > 16384) return { state:'invalid' };
  let snapshot;
  try { snapshot = JSON.parse(raw); } catch { return { state:'invalid' }; }
  if (!['list','panel','offer'].includes(snapshot?.state) || !Array.isArray(snapshot.tags) ||
      snapshot.tags.length > 96 || !snapshot.tags.every(validTag)) return { state:'invalid' };
  const { state, tags } = snapshot;
  const quota = tags.filter(t => t.kind === 'quota');
  const remaining = quota.length === 1 ? Number(quota[0].value[0]) : null;
  if (state !== 'list') return { state, remaining };

  const paging = snapshot.paging;
  if (paging !== undefined && !validPaging(paging)) return { state:'invalid' };
  const page = paging ? { paging:{ scroll:paging.scroll, refresh:paging.refresh } } : {};
  const evidence = evidenceOf(snapshot.evidence);
  if (evidence) page.evidence = evidence;
  const markers = ['route','attack','target'].map(kind => tags.filter(t => t.kind === kind));
  const signals = {
    routes:markers[0].length, controls:markers[1].length, names:tags.filter(t => t.kind === 'role').length,
    rewards:tags.filter(t => t.kind === 'coupon' || t.kind === 'copper').length
  };
  // No visible labels alone is not proof of an empty list. Require a real
  // zero-length provider and reject any conflicting item, cost or button.
  if (paging?.total === 0) {
    if (tags.some(t => t.kind !== 'quota')) return {state:'invalid'};
    if (remaining === null || tags.length !== 1 || paging.refresh !== 'control' ||
        !['fixed','unseen','seen'].includes(paging.scroll)) return {state:'uncertain',remaining,signals};
    return {state, remaining, rows:[], signals, preferred:null, paging:{...page.paging,total:0,scroll:'fixed'}};
  }
  const anchors = markers.sort((a, b) => b.length - a.length)[0].sort((a,b) => a.y - b.y);
  if (!anchors.length || anchors.length > 3 || anchors.some((a,i) => i && a.y === anchors[i-1].y))
    return { state:'uncertain', remaining, signals, ...page };

  const entries = anchors.map(anchor => {
    const scope = rowScope(anchor, anchors, tags);
    const names = scope.filter(t => t.kind === 'role');
    const role = names.length === 1 ? names[0] : null;
    const label = role?.value || '';
    const details = rowDetails(scope, anchor, role);
    const has = kind => details.some(t => t.kind === kind);
    const reward = has('coupon') === has('copper') ? 'unknown' : has('coupon') ? 'coupon' : 'copper';
    const buttons = scope.filter(t => t.kind === 'attack');
    const attack = buttons.length > 1 ? 'multiple' : buttons.length ? (buttons[0].value || 'marker') : 'unseen';
    const slots = new Set(scope.map(t => t.slot).filter(n => n !== undefined));
    const conflict = slots.size > 1;
    const cost = has('cost'), free = has('free');
    return { label:conflict ? '' : label, reward:conflict ? 'unknown' : reward, cost:!conflict && cost && !free,
      free:!conflict && free && !cost, control:buttons.length > 0, attack, slot:names[0]?.slot, conflict };
  });

  if (paging) visibleRange(entries, paging.total, page.paging);
  // Report booleans and local list positions only, even when a label itself is untrusted.
  let first = null;
  const rows = entries.map(({ label, reward, cost, free, control, attack }, index) => {
    const found = label ? prefs.terms.findIndex(term => matches(label, term, prefs)) : -1;
    const filtered = found >= 0 && prefs.couponsOnly && reward !== 'coupon';
    const pos = filtered ? -1 : found;
    const term = prefs.terms[pos];
    const ambiguous = pos >= 0 && entries.some((e, n) => n !== index && e.label &&
      matches(e.label, term, prefs) && sameName(e.label, label, prefs));
    if (pos >= 0 && (first === null || pos < first.pos)) first = { index, pos, ambiguous };
    return { name:!!label, zone:zone.test(label), reward, cost, free, filtered, control, attack, match:pos < 0 ? null : pos + 1,
      partial:pos >= 0 && !exactMatch(label, term), ambiguous };
  });
  // An unknown reward can affect priority only if that name is on the list.
  const complete = signals.names === rows.length && rows.every(r => r.name && !(r.filtered && r.reward === 'unknown'));
  const preferred = complete && first && !first.ambiguous && remaining > 0 ? first.index : null;
  return { state, remaining, rows, signals, preferred, ...page };
}

async function read(controller, current, options) {
  const prefs = preferences(options);
  if (!prefs) return { state:'options' };
  if (!current()) return { state:'changed' };
  if (controller.readyContexts.size !== 1) return { state:'unavailable' };
  const [contextId] = controller.readyContexts;
  if (pending.get(controller)?.contextId === contextId) return { state:'pending' };
  let timer;
  try {
    // Timing out the UI does not cancel an in-flight CDP command. Do not enqueue another
    // read in that context until the original command settles. A navigation gets a fresh slot.
    const request = { contextId };
    const command = controller.api.sendCommand('Runtime.evaluate', { contextId, returnByValue:true, expression });
    pending.set(controller, request);
    const response = await Promise.race([
      Promise.resolve(command).finally(() => {
        if (pending.get(controller) === request) pending.delete(controller);
      }),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 3000); })
    ]);
    if (!current() || controller.readyContexts.size !== 1 || !controller.readyContexts.has(contextId))
      return { state:'changed' };
    if (!response) return { state:'timeout' };
    if (response.exceptionDetails) return { state:'bridgeError' };
    try { return summarize(response.result?.value, prefs); }
    catch { return { state:'panelError' }; }
  } catch {
    return { state:'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

// One line per manual read or initial lookup. No role text, terms, matches or actual quota.
function diagnostic(result) {
  const { state, rows = [], signals } = result;
  const counts = signals ? ' 路线=' + signals.routes + ' 名称=' + signals.names + ' 奖励=' + signals.rewards +
    ' 攻击标记=' + signals.controls + ' 已关联=' + rows.filter(row => row.name).length +
    ' 含区服=' + rows.filter(row => row.zone).length : '';
  const { paging } = result;
  const evidence = evidenceOf(result.evidence);
  const fields = evidence ? ' 布局=' + evidence.layout + ' 数据行=' + evidence.renderers +
    ' 已绑定=' + evidence.bound + ' 字段=' + evidence.features +
    ' 总行=' + (validPaging(paging) ? paging.total ?? '未知' : '未知') +
    (evidence.origin ? ' 列表来源=' + evidence.origin : '') +
    (evidence.issues ? ' 解析异常=' + evidence.issues : '') +
    (evidence.icons ? ' 图标=' + evidence.icons : '') +
    (evidence.skin ? ' 样式=' + evidence.skin : '') +
    (evidence.nameRows!==undefined && evidence.nameRows<=paging?.total ?
      ' 全表名称=' + evidence.nameRows + ' 全表区服=' + evidence.zoneRows : '') +
    (evidence.fault ? ' 降级阶段=' + evidence.fault : '') : '';
  const markers = validPaging(paging) ? ' 滚动条=' + paging.scroll + ' 刷新=' + paging.refresh : '';
  const count = key => rows.filter(row => row.attack === key).length;
  const buttons = rows.some(row => row.attack && !['marker','unseen'].includes(row.attack))
    ? ' 按钮=' + (count('button') + count('listener') + count('disabled')) + ' 监听=' + count('listener') +
      ' 停用=' + count('disabled') + ' 仅文字=' + count('text') + ' 重复=' + count('multiple') : '';
  return '劫掠只读 ' + state + ' 次数字段=' + (Number.isInteger(result.remaining) ? '可读' : '未知') + counts + fields + markers + buttons;
}

module.exports = { read, preferences, summarize, diagnostic };
