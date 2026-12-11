'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { runBatch, pageFromFrame, createAwakeningService, officialGuest } = require('../app/src/main/ninja-awakening');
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
  function read() {
    if (pending && !options.freeze && ++ticks >= 4) {
      ranks.set(pending.id, 5);
      stock -= pending.cost;
      pending = null;
    }
    const current = rows.find(row => row.id === selected);
    const stamp = roleLabel(selected, ranks.get(selected));
    const cards = rows.filter(row => row.top - offset >= 234 && row.top - offset <= 724 &&
      (options.stale || ranks.get(row.id) === 4)).map(row => ({
      col: row.col, top: row.top - offset, portrait: portrait(row.id), id: row.id
    }));
    return {
      cards, tab, selected: card => card.id === selected, portrait: card => portrait(card.id),
      emptyTail: !!options.shortList,
      thumb: options.noThumb ? null : { start: 266 + offset * 2.5, length: 18 },
      strip: () => Uint8Array.from(screen.slice(offset * 18, (offset + 511) * 18)),
      buttons: Uint8Array.of(0, 1, 0, 1),
      material: {
        state: options.unknown || tab !== 'awakening' ? 'unknown' : stock >= current.cost ? 'ready' : 'missing',
        amounts: Uint8Array.of(stock, ranks.get(selected)), label: stamp
      }
    };
  }
  const io = {
    read,
    act(_page, action, card) {
      if (action === 'ordinary') {
        assert.equal(card.id, selected);
        assert.ok(!pending && stock >= rows.find(row => row.id === selected).cost);
        calls.push(['ordinary', selected]);
        pending = rows.find(row => row.id === selected);
        ticks = 0;
        if (options.cancelAfterClick) cancelled = true;
      } else if (action === 'select') {
        calls.push(['select', card.id]);
        if (!options.unselectable) selected = card.id;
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
  assert.deepEqual(f.calls.filter(call => call[0] === 'ordinary'), [['ordinary', 1], ['ordinary', 3], ['ordinary', 4]]);
  assert.deepEqual(f.calls.filter(call => call[0] === 'select').map(call => call[1]), [1, 2, 3, 4]);
  assert.equal(f.stock(), 0);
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

test('old material numbers and rank after a click are never grounds for retry', async () => {
  const f = fixture({ freeze: true });
  const result = await runBatch(f.io);
  assert.equal(result.unconfirmed, 1);
  assert.equal(result.confirmed, 0);
  assert.deepEqual(f.calls.filter(c => c[0] === 'ordinary'), [['ordinary', 1]]);
});

test('switching away with an outcome pending stops without another click', async () => {
  const f = fixture({ cancelAfterClick: true });
  const result = await runBatch(f.io);
  assert.deepEqual([result.confirmed, result.unconfirmed], [0, 1]);
  assert.equal(f.calls.filter(c => c[0] === 'ordinary').length, 1);
});

test('unsupported material panel or failed selection never sends a material-consuming click', async () => {
  for (const options of [{ unknown: true }, { unselectable: true }]) {
    const f = fixture(options);
    const result = await runBatch(f.io);
    assert.ok(result.message);
    assert.equal(result.confirmed, 0);
    assert.ok(!f.calls.some(c => c[0] === 'ordinary'));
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

test('visual classifier locates the panel and requires both the awakening tab and four current counters', () => {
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
  for (const y of [388, 493]) for (const x of [550, 630]) {
    rect(x + 12, y + 4, 10, 6, 24, 160, 50);
    rect(x + 25, y + 4, 5, 6, 225, 225, 225);
  }
  rect(514, 556, 76, 17, 25, 130, 165);
  rect(530, 556, 10, 12, 230, 230, 230);
  rect(610, 556, 78, 17, 201, 90, 27);
  const layout = vision.findLayout(frame);
  assert.ok(layout);
  assert.equal(vision.materialState(frame, layout).state, 'ready');
  rect(562, 392, 10, 6, 200, 30, 30);
  assert.equal(vision.materialState(frame, layout).state, 'unknown');
  rect(514, 556, 76, 17, 103, 103, 103);
  rect(530, 556, 10, 12, 230, 230, 230);
  assert.equal(vision.materialState(frame, layout).state, 'missing');
  rect(495, 699, 37, 11, 15, 20, 20);
  assert.equal(vision.materialState(frame, layout).state, 'unknown');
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
