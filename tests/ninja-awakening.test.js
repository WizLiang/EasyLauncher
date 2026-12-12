'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { runBatch, pageFromFrame, createAwakeningService, officialGuest, sendRosterInput } = require('../app/src/main/ninja-awakening');
const vision = require('../app/src/main/ninja-awakening-view');

const portrait = id => Uint8Array.of(30 * id, 230 - 30 * id, 25 * id);
function roleLabel(id, rank) {
  const mask = new Uint8Array(396 * 26);
  for (let y = 5; y < 19; y++) {
    for (let x = 35; x < 42; x++) mask[y * 396 + x] = 1;
    for (let x = 55 + id * 8; x < 60 + id * 8; x++) mask[y * 396 + x] = 1;
    for (let x = 145 + rank * 2; x < 149 + rank * 2; x++) mask[y * 396 + x] = 1;
  }
  return mask;
}

// Row-major roster with shared inventory, a short scroll with overlapping cards,
// and a delayed response that leaves the old panel visible for several captures.
function fixture(options = {}) {
  const rows = [
    { id: 1, col: 0, top: 237, cost: 3 },
    { id: 2, col: 2, top: 237, cost: 4 },
    { id: 3, col: 1, top: 507, cost: 2 },
    { id: 4, col: 0, top: 777, cost: 1 }
  ];
  const ranks = new Map(rows.map(row => [row.id, 4]));
  const screen = Array.from({ length: 691 * 18 }, (_, i) => {
    const n = Math.imul(i + 13, 2654435761) >>> 0;
    return (n ^ (n >>> 12)) & 255;
  });
  const calls = [], progress = [];
  let offset = options.offset ?? 180, selected = options.selected ?? 2;
  let stock = 6, pending, ticks = 0, cancelled = false, tab = 'awakening';
  let clearedBadge = null;
  function read() {
    if (pending && !options.freeze && ++ticks >= 4) {
      ranks.set(pending.id, 5);
      stock -= pending.cost;
      if (options.reorder && pending.id === 1) {
        [rows[0].col, rows[1].col] = [rows[1].col, rows[0].col];
      }
      pending = null;
    }
    const current = rows.find(row => row.id === selected);
    const stamp = roleLabel(selected, options.gradeOnly ? 4 : ranks.get(selected));
    const cards = rows.filter(row => row.id !== clearedBadge && row.top - offset >= 234 && row.top - offset <= 724 &&
      (options.stale || ranks.get(row.id) === 4)).map(row => ({
      col: row.col, top: row.top - offset, portrait: portrait(row.id), id: row.id
    })).sort((a, b) => a.top - b.top || a.col - b.col);
    return {
      cards, tab, selected: card => card.id === selected && card.col === current.col && card.top === current.top - offset,
      portrait: card => portrait(card.id),
      emptyTail: !!options.shortList,
      thumb: options.noThumb ? null : { start: 266 + offset * 2.5, length: 18 },
      strip: () => Uint8Array.from(screen.slice(offset * 18, (offset + 511) * 18)),
      buttons: Uint8Array.of(0, 1, 0, 1),
      material: {
        state: options.unknown || tab !== 'awakening' ? 'unknown' : stock >= current.cost ? 'ready' : 'disabled',
        amounts: Uint8Array.of(stock, ranks.get(selected)), label: stamp,
        grade: options.gradeOnly && ranks.get(selected) === 5 ? Uint8Array.of(0, 160, 240) : Uint8Array.of(0, 195, 32),
        portrait: portrait(options.changedPortrait && ranks.get(selected) === 5 ? selected + 1 : selected)
      }
    };
  }
  const io = {
    read,
    act(_page, action, card) {
      if (action === 'quick-awaken') {
        assert.equal(card.id, selected);
        assert.ok(!pending && stock >= rows.find(row => row.id === selected).cost);
        calls.push(['quick-awaken', selected]);
        pending = rows.find(row => row.id === selected);
        ticks = 0;
        if (options.cancelAfterClick) cancelled = true;
      } else if (action === 'select') {
        calls.push(['select', card.id]);
        if (!options.unselectable) selected = card.id;
        if (options.clearFirstBadge && card.id === 1) clearedBadge = card.id;
        if (options.resetTab) tab = 'level';
      } else if (action === 'awakening-tab') {
        assert.equal(selected, card.id);
        calls.push(['awakening-tab', selected]);
        tab = 'awakening';
      } else if (/^(wheel|arrow)-(up|down)$/.test(action)) {
        if (!options.noThumb && !(options.ignoreWheel && action.startsWith('wheel'))) {
          offset = action.endsWith('up') ? 0 : 180;
        }
      } else {
        assert.fail('Unexpected control ' + action);
      }
    },
    check() { if (cancelled) throw Error('前台已切换'); },
    wait: async () => {},
    progress: result => progress.push([result.confirmed, result.skipped])
  };
  return { io, calls, progress, stock: () => stock };
}

test('rewinds, scans in roster order, skips newly unaffordable ninja and visits overlapping cards once', async () => {
  const f = fixture({ stale: true });
  assert.deepEqual(await runBatch(f.io), { confirmed: 3, skipped: 1, unconfirmed: 0, message: '已检查到列表末尾。' });
  assert.deepEqual(f.calls.filter(call => call[0] === 'quick-awaken'), [['quick-awaken', 1], ['quick-awaken', 3], ['quick-awaken', 4]]);
  assert.deepEqual(f.calls.filter(call => call[0] === 'select').map(call => call[1]), [1, 2, 3, 4]);
  assert.equal(f.stock(), 0);
});

test('a marked card that loses its badge during selection is skipped even if orange stays enabled', async () => {
  const f = fixture({ clearFirstBadge: true });
  const result = await runBatch(f.io);
  assert.match(result.message, /末尾/);
  assert.ok(f.calls.some(([kind, id]) => kind === 'select' && id === 1));
  assert.ok(!f.calls.some(([kind, id]) => kind === 'quick-awaken' && id === 1));
});

test('a rank change can move a card, keeping the same character on the detail panel', async () => {
  const f = fixture({ reorder: true, stale: true });
  const result = await runBatch(f.io);
  assert.deepEqual(result, { confirmed: 3, skipped: 1, unconfirmed: 0, message: '已检查到列表末尾。' });
  assert.deepEqual(f.calls.filter(c => c[0] === 'quick-awaken').map(c => c[1]), [1, 3, 4]);
});

test('a changed name color and materials confirm a grade promotion without a numeric suffix', async () => {
  const f = fixture({ gradeOnly: true, stale: true });
  const result = await runBatch(f.io);
  assert.equal(result.confirmed, 3);
  assert.equal(result.unconfirmed, 0);
  assert.deepEqual(f.calls.filter(c => c[0] === 'quick-awaken').map(c => c[1]), [1, 3, 4]);
});

test('a different character portrait cannot confirm the previous ordinary click', async () => {
  const f = fixture({ changedPortrait: true });
  const result = await runBatch(f.io);
  assert.equal(result.unconfirmed, 1);
  assert.equal(result.confirmed, 0);
  assert.deepEqual(f.calls.filter(c => c[0] === 'quick-awaken').map(c => c[1]), [1]);
});

test('reopens the awakening subpage when selecting a different ninja resets it', async () => {
  const f = fixture({ resetTab: true });
  assert.equal((await runBatch(f.io)).confirmed, 3);
  assert.deepEqual(f.calls.filter(c => c[0] === 'awakening-tab').map(c => c[1]), [1, 2, 3, 4]);
});

test('native scroll arrows are tried when the wheel does not move the roster', async () => {
  const f = fixture({ ignoreWheel: true });
  assert.equal((await runBatch(f.io)).confirmed, 3);
});

test('a short list without a thumb finishes when the empty tail is visible', async () => {
  const f = fixture({ noThumb: true, shortList: true, offset: 0 });
  const result = await runBatch(f.io);
  assert.equal(result.confirmed, 2);
  assert.equal(result.skipped, 1);
  assert.match(result.message, /末尾/);
});

test('ambiguous scroll position stops before spending shared materials', async () => {
  const f = fixture({ noThumb: true });
  assert.match((await runBatch(f.io)).message, /边界/);
  assert.deepEqual(f.calls, []);
});

test('an unchanged panel after pressing the orange button never causes a retry', async () => {
  const f = fixture({ freeze: true });
  const result = await runBatch(f.io);
  assert.equal(result.unconfirmed, 1);
  assert.equal(result.confirmed, 0);
  assert.deepEqual(f.calls.filter(c => c[0] === 'quick-awaken'), [['quick-awaken', 1]]);
});

test('switching away with an outcome pending stops without another click', async () => {
  const f = fixture({ cancelAfterClick: true });
  const result = await runBatch(f.io);
  assert.deepEqual([result.confirmed, result.unconfirmed], [0, 1]);
  assert.equal(f.calls.filter(c => c[0] === 'quick-awaken').length, 1);
});

test('unsupported material panel or failed selection never sends a material-consuming click', async () => {
  for (const options of [{ unknown: true }, { unselectable: true }]) {
    const f = fixture(options);
    const result = await runBatch(f.io);
    assert.ok(result.message);
    assert.equal(result.confirmed, 0);
    assert.ok(!f.calls.some(c => c[0] === 'quick-awaken'));
  }
});

test('vision rejects a blank page, a different name and a change inside a name', () => {
  const blank = { width: 640, height: 360, data: Buffer.alloc(640 * 360 * 4) };
  assert.equal(vision.findLayout(blank), null);
  assert.throws(() => pageFromFrame(blank, null), /觉醒/);
  const old = roleLabel(1, 4), next = roleLabel(1, 5);
  assert.ok(vision.rankChanged(old, next));
  assert.equal(vision.rankChanged(old, roleLabel(2, 4)), false);
  assert.equal(vision.rankChanged(old, old), false);
});

test('only the enabled orange one-click button on the awakening page authorizes a click', () => {
  // Synthetic colored rectangles keep game screenshots and account details out of the test suite.
  const frame = { width: 1440, height: 810, data: Buffer.alloc(1440 * 810 * 4) };
  function rect(x, y, w, h, r, g, b) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      const offset = (j * frame.width + i) * 4;
      frame.data.set([b, g, r, 255], offset);
    }
  }
  for (const x of [877, 972, 1068, 1164, 1240]) {
    rect(x - 9, 201, 18, 3, 28, 150, 190);
    rect(x - 3, 207, 6, 6, 181, 203, 212);
  }
  rect(1258, 168, 88, 22, 25, 130, 165);
  rect(710, 551, 28, 26, 25, 130, 165);
  rect(554, 210, 120, 23, 230, 230, 230);
  rect(495, 699, 37, 11, 45, 140, 170);
  const layout = vision.findLayout(frame);
  assert.ok(layout);
  function quickButton(r, g, b) {
    rect(610, 556, 78, 17, r, g, b);
    rect(625, 556, 17, 12, 230, 230, 230);
  }
  rect(514, 556, 76, 17, 25, 130, 165);
  quickButton(103, 103, 103);
  assert.equal(vision.materialState(frame, layout).state, 'disabled');
  rect(514, 556, 76, 17, 103, 103, 103);
  quickButton(201, 90, 27);
  assert.equal(vision.materialState(frame, layout).state, 'ready');
  // Counter positions change with the number of items. A centered row still gives a receipt.
  const before = vision.materialState(frame, layout).amounts;
  rect(608, 446, 18, 8, 24, 160, 50);
  assert.ok(vision.distance(before, vision.materialState(frame, layout).amounts) > .007);
  rect(610, 554, 78, 22, 201, 90, 27);
  assert.equal(vision.materialState(frame, layout).state, 'unknown');
  quickButton(200, 125, 180);
  assert.equal(vision.materialState(frame, layout).state, 'unknown');
  quickButton(201, 90, 27);
  rect(495, 699, 37, 11, 15, 20, 20);
  assert.equal(vision.materialState(frame, layout).state, 'unknown');
});

test('sends Electron 11 native wheel deltas that scroll the roster down and back up', () => {
  const events = [], guest = { sendInputEvent(event) { events.push(event); } };
  const page = {layout:{x0:0,y0:0,scale:1},frame:{width:1440,height:810}};
  sendRosterInput(guest, page, 1440, 810, 'wheel-down');
  sendRosterInput(guest, page, 1440, 810, 'wheel-up');
  const wheels = events.filter(event => event.type === 'mouseWheel');
  assert.deepEqual(wheels.map(({x, y, deltaX, deltaY}) => [x, y, deltaX, deltaY]),
    [[1111, 489, 0, -80], [1111, 489, 0, 80]]);
});

test('clicks the orange one-click button and moves off the controls to dismiss Flash tooltips', () => {
  const events = [], guest = { sendInputEvent(event) { events.push(event); } };
  const page = {layout:{x0:0,y0:0,scale:1},frame:{width:1440,height:810}};
  sendRosterInput(guest, page, 1440, 810, 'select', {col:0,top:327});
  assert.deepEqual(events.map(e => [e.type,e.x,e.y]), [['mouseDown',908,365],['mouseUp',908,365],['mouseMove',777,450]]);
  events.length = 0;
  sendRosterInput(guest, page, 1440, 810, 'quick-awaken');
  assert.deepEqual(events.map(e => [e.type,e.x,e.y]), [['mouseDown',650,565],['mouseUp',650,565],['mouseMove',777,450]]);
});

test('both lit sides identify a scrolled selection when its upper glow is partial', () => {
  const frame = {width:1440,height:810,data:Buffer.alloc(1440*810*4)};
  const mark = (x, y, lit = true) => frame.data.set(lit ? [130, 211, 255, 255] : [0, 0, 0, 255], (y * frame.width + x) * 4);
  const card = {col:2,top:669}, layout = {x0:0,y0:0,scale:1}, x=837+165*card.col;
  for (let dx=21;dx<76;dx++) mark(x+dx,card.top);
  for (let dy=10;dy<62;dy++) mark(x+2,card.top+dy);
  assert.equal(vision.selected(frame,layout,card), false);
  for (let dy=10;dy<62;dy++) mark(x+163,card.top+dy);
  assert.ok(vision.selected(frame,layout,card));
  for (let dx = 21; dx < 76; dx++) mark(x + dx, card.top, false);
  assert.ok(vision.selected(frame,layout,card));
  assert.equal(vision.selected(frame,layout,{col:1,top:card.top}),false);
});

test('service only accepts official HTTPS guests and releases a stopped preview', async () => {
  const owner = new EventEmitter(), guest = new EventEmitter();
  let resolveCapture;
  guest.isDestroyed = () => false;
  guest.getURL = () => 'https://other.invalid';
  const service = createAwakeningService(() => true, () => ({ width: 1440, height: 810 }));
  await assert.rejects(service.handle(owner, guest, 'preview'), /觉醒/);
  guest.getURL = () => 'https://minigame.qq.com/plat/social_hall/app_frame/?appid=999';
  assert.equal(officialGuest(guest), false);
  guest.getURL = () => 'https://minigame.qq.com/plat/social_hall/app_frame/?appid=10190';
  assert.ok(officialGuest(guest));
  guest.getURL = () => 'https://game.huoying.qq.com/';
  assert.ok(officialGuest(guest));
  guest.capturePage = () => new Promise(resolve => { resolveCapture = resolve; });
  const pending = service.handle(owner, guest, 'preview');
  await assert.rejects(service.handle(owner, guest, 'run'), /正在/);
  owner.emit('blur');
  resolveCapture(null);
  await assert.rejects(pending, /停止/);
  assert.equal(owner.listenerCount('blur'), 0);
  assert.equal(guest.listenerCount('did-start-navigation'), 0);
});
