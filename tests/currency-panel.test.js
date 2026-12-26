'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture() {
  const nodes = new Map(), requests = [], intervals = new Set();
  class Element extends EventTarget {
    constructor() {
      super();
      this.dataset = {};
      this.childNodes = [];
      this.classList = { toggle() {} };
    }
    append(...items) { this.childNodes.push(...items); }
    prepend(item) { this.childNodes.unshift(item); }
    add(item) { this.append(item); }
    replaceChildren(...items) { this.childNodes = items; }
    querySelector(key) {
      if (!nodes.has(key)) nodes.set(key, new Element());
      return nodes.get(key);
    }
    querySelectorAll() { return this.childNodes; }
    focus() { document.activeElement = this; }
    blur() { document.activeElement = null; this.dispatchEvent(new Event('blur')); }
    remove() {}
  }
  const document = Object.assign(new EventTarget(), {
    getElementById: () => null, head: new Element(), body: new Element(),
    createElement: () => new Element(), createDocumentFragment: () => new Element()
  });
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../app/src/renderer/currency-panel'), 'utf8'), {
    window, document, Option: Element,
    setInterval(fn, ms) { assert.equal(ms, 30000); intervals.add(fn); return fn; },
    clearInterval(fn) { intervals.delete(fn); }
  });
  const panel = window.EasyCurrencyPanel;
  panel.open({guestId: 7, invoke: (channel, action, id, payload) => {
    assert.deepEqual([channel, action, id], ['currency-log', 'read', 7]);
    return new Promise(resolve => requests.push({payload, resolve}));
  }});
  async function answer(index, revision) {
    const {payload, resolve} = requests[index];
    resolve({qq:'1', zone:'2', date:payload.date, enabled:true, revision, records:[], total:0});
    await new Promise(done => setImmediate(done));
  }
  return {panel, nodes, requests, answer, document, intervals};
}

test('journal events coalesce, refresh samples once and a late result cannot repaint a closed panel', async () => {
  const {panel, requests, nodes, answer, intervals} = fixture();
  panel.changed();
  panel.changed();
  assert.equal(requests.length, 1);
  await answer(0, 1);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].payload.revision, 1);
  assert.equal(requests[1].payload.sampleNow, undefined);
  await answer(1, 2);
  const button = nodes.get('[data-action="refresh"]');
  button.dispatchEvent(new Event('click'));
  assert.equal(button.disabled, true);
  assert.equal(requests[2].payload.sampleNow, true);
  await answer(2, 3);
  assert.equal(button.disabled, false);
  panel.changed();
  assert.equal(requests[3].payload.revision, 3);
  const cards = nodes.get('[data-role="cards"]');
  const before = cards.childNodes;
  panel.close();
  assert.equal(intervals.size, 0);
  await answer(3, 4);
  panel.changed();
  assert.equal(cards.childNodes, before);
  assert.equal(requests.length, 4);
});

test('hidden updates resume once, and out-of-order replies never overwrite the chosen day', async () => {
  const {panel, requests, nodes, answer, document} = fixture();
  await answer(0, 1);
  document.hidden = true;
  panel.changed();
  assert.equal(requests.length, 1);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  nodes.get('[data-action="prev"]').dispatchEvent(new Event('click'));
  assert.notEqual(requests[1].payload.date, requests[2].payload.date);
  await answer(2, 4);
  await answer(1, 2);
  const date = nodes.get('[data-role="date"]');
  assert.equal(date.value, requests[2].payload.date);
  date.focus();
  panel.changed();
  assert.equal(requests.length, 3);
  date.blur();
  assert.equal(requests[3].payload.revision, 4);
  assert.equal(requests[3].payload.date, date.value);
  await answer(3, 5);
  panel.close();
});
