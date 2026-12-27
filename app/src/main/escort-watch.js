'use strict';

// This is the entire expression evaluated in the guest. The user's list never enters it.
function readOpenBox() {
  const movies = [...document.querySelectorAll('object,embed')].filter(m => typeof m.easyEscortWatch === 'function');
  if (movies.length !== 1) return 'unavailable';
  const value = movies[0].easyEscortWatch();
  return typeof value === 'string' && value.length <= 16384 ? value : 'invalid';
}
const expression = '(' + readOpenBox.toString() + ')()';
const pending = new WeakMap();
const states = new Set(['busy', 'closed', 'other', 'multiple', 'limit', 'unavailable']);
const kinds = new Set(['quota', 'route', 'target', 'attack', 'role', 'coupon', 'copper', 'cost', 'free']);
const zone = /^[0-9０-９]{1,6}区[-－—](.+)$/u;
const normalize = s => s.normalize('NFKC').replace(/\s+/gu, '');

// Compare text supplied by Flash, independent of how each platform draws it.
// Keep zone digits separate so a bare prefix can never match the server number.
function prefixParts(text, ignoreDecorations, keyword = false) {
  const clean = normalize(text).replace(/[\u200B\uFE0E\uFE0F]/gu, '');
  const match = /^([0-9]{1,6})区[-—](.*)$/u.exec(clean);
  let name = match ? match[2] : clean;
  if (ignoreDecorations) {
    const bare = name.replace(/^(?:[\p{P}\p{S}\p{Co}]\p{M}*\u200D?)+/u, '');
    // A wrapped keyword such as 【风】 can be entered as-is. Do not remove
    // punctuation from the middle of a name, or a delimiter from a plain term.
    name = keyword && bare !== name ? bare.replace(/(?:[\p{P}\p{S}\p{Co}]\p{M}*\u200D?)+$/u, '') : bare;
  }
  return { zone:match ? match[1] : '', name };
}

function prefixMatch(label, word, ignoreDecorations) {
  const role = prefixParts(label, ignoreDecorations);
  const term = prefixParts(word, ignoreDecorations, true);
  return !!term.name && (!term.zone || term.zone === role.zone) && role.name.startsWith(term.name);
}

function matches(label, term, prefs) {
  if (prefs.prefix) return prefixMatch(label, term, prefs.ignoreDecorations);
  return prefs.exact ? exactMatch(label, term) : normalize(label).includes(normalize(term));
}

function sameName(a, b, term, prefs) {
  if (prefs.prefix) return prefixParts(a, prefs.ignoreDecorations).name === prefixParts(b, prefs.ignoreDecorations).name;
  if (prefs.exact) return true; // Both entries already matched the full term.
  return normalize(identity(a, term)) === normalize(identity(b, term));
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
    const { name } = prefixParts(term, ignoreDecorations, true);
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

const scrollStates = new Set(['unseen','multiple','seen','fixed','top','middle','bottom']);
const refreshStates = new Set(['unseen','text','control']);
const validPaging = info => scrollStates.has(info?.scroll) && refreshStates.has(info?.refresh) &&
  (info.total === undefined || (Number.isInteger(info.total) && info.total > 0 && info.total <= 1000));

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
    paging.scroll = 'fixed';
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
  const markers = ['route','attack','target'].map(kind => tags.filter(t => t.kind === kind));
  const signals = {
    routes:markers[0].length, controls:markers[1].length, names:tags.filter(t => t.kind === 'role').length,
    rewards:tags.filter(t => t.kind === 'coupon' || t.kind === 'copper').length
  };
  const anchors = markers.sort((a, b) => b.length - a.length)[0].sort((a,b) => a.y - b.y);
  if (!anchors.length || anchors.length > 3 || anchors.some((a,i) => i && a.y === anchors[i-1].y))
    return { state:'uncertain', remaining, signals, ...page };

  const entries = anchors.map(anchor => {
    const scope = rowScope(anchor, anchors, tags);
    const has = kind => scope.some(t => t.kind === kind);
    const names = scope.filter(t => t.kind === 'role');
    const label = names.length === 1 ? names[0].value : '';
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
      matches(e.label, term, prefs) && sameName(e.label, label, term, prefs));
    if (pos >= 0 && (first === null || pos < first.pos)) first = { index, pos, ambiguous };
    return { name:!!label, zone:zone.test(label), reward, cost, free, filtered, control, attack, match:pos < 0 ? null : pos + 1,
      partial:pos >= 0 && !exactMatch(label, term), ambiguous };
  });
  const complete = signals.names === rows.length && rows.every(r => r.name && (!prefs.couponsOnly || r.reward !== 'unknown'));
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
    if (response.exceptionDetails) return { state:'unavailable' };
    return summarize(response.result?.value, prefs);
  } catch {
    return { state:'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

// One line per manual read. Never include role text, list terms, matches or the actual quota.
function diagnostic(result) {
  const { state, rows = [], signals } = result;
  const counts = signals ? ' 路线=' + signals.routes + ' 名称=' + signals.names + ' 奖励=' + signals.rewards +
    ' 攻击标记=' + signals.controls + ' 已关联=' + rows.filter(row => row.name).length +
    ' 含区服=' + rows.filter(row => row.zone).length : '';
  const { paging } = result;
  const markers = validPaging(paging) ? ' 滚动条=' + paging.scroll + ' 刷新=' + paging.refresh : '';
  const count = key => rows.filter(row => row.attack === key).length;
  const buttons = rows.some(row => row.attack && !['marker','unseen'].includes(row.attack))
    ? ' 按钮=' + (count('button') + count('listener') + count('disabled')) + ' 监听=' + count('listener') +
      ' 停用=' + count('disabled') + ' 仅文字=' + count('text') + ' 重复=' + count('multiple') : '';
  return '劫掠只读 ' + state + ' 次数字段=' + (Number.isInteger(result.remaining) ? '可读' : '未知') + counts + markers + buttons;
}

module.exports = { read, preferences, summarize, diagnostic };
