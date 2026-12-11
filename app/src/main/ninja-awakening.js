'use strict';
const vision = require('./ninja-awakening-view');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const inactive = '已停止，请保持原游戏标签在前台。';
const otherPage = '未识别到觉醒页面。请在「忍者」中选择一名忍者，打开底部「觉醒」。';

function pageFromFrame(frame, layout) {
  if (!layout || !vision.rosterChrome(frame, layout)) throw Error(otherPage);
  const tab = vision.trainingTab(frame, layout);
  return {
    layout, frame, tab,
    cards: vision.candidates(frame, layout),
    material: vision.materialState(frame, layout, tab),
    buttons: vision.controls(frame, layout),
    thumb: vision.scrollThumb(frame, layout),
    emptyTail: vision.emptyRosterTail(frame, layout),
    selected: card => vision.selected(frame, layout, card),
    portrait: card => vision.cardPortrait(frame, layout, card.col, card.top),
    strip: () => vision.rosterStrip(frame, layout)
  };
}

function checkPage(page, buttons) {
  if (vision.distance(page.buttons, buttons) > .065) throw Error('觉醒面板或按钮已变化，本轮已停止。');
}
function sameNinja(one, two) { return vision.distance(one, two) < 16; }
function samePosition(page, card) { return page.selected(card) && sameNinja(card.portrait, page.portrait(card)); }
function sameMaterials(a, b) { return a.state === b.state && vision.distance(a.amounts, b.amounts) < .013; }

async function runBatch(io) {
  const result = { confirmed: 0, skipped: 0, unconfirmed: 0, message: '' };
  const seen = [];
  let offset = 0;
  let awaitingResult = false;
  const read = async () => { io.check(); const page = await io.read(); io.check(); return page; };
  const sleep = io.wait || wait;
  const act = (page, action, card) => { io.check(); io.act(page, action, card); };
  try {
    let page = await read();
    if (page.material.state === 'unknown') throw Error(otherPage);
    const buttons = page.buttons;
    async function scroll(before, direction) {
      checkPage(before, buttons);
      const strip = before.strip();
      for (const control of ['wheel', 'arrow']) {
        if (control === 'arrow' && !before.thumb) break;
        act(before, control + (direction > 0 ? '-down' : '-up'));
        await sleep(320);
        let next = await read();
        // Wait for scrolling to settle before identifying a new card.
        let settled = false;
        for (let i = 0; i < 5; i++) {
          await sleep(140);
          const later = await read();
          if (vision.scrollDistance(next.strip(), later.strip(), 1) === 0 &&
              vision.distance(next.strip(), later.strip()) < 4) { next = later; settled = true; break; }
          next = later;
        }
        checkPage(next, buttons);
        if (!settled) throw Error('列表仍在移动，本轮已停止。');
        const moved = vision.scrollDistance(strip, next.strip(), direction);
        if (moved === null) throw Error('未能确认列表滚动的范围，本轮已停止。');
        if (moved > 1) {
          if (before.thumb && next.thumb && direction * (next.thumb.start - before.thumb.start) < -5) {
            throw Error('忍者列表的位置发生变化，本轮已停止。');
          }
          return { page: next, moved };
        }
        before = next;
        const thumb = before.thumb;
        if (control === 'arrow' && thumb &&
            (direction < 0 ? thumb.start <= 280 : thumb.start + thumb.length >= 730)) {
          return { page: before, moved: 0 };
        }
        // Filtered rosters can fit on one page with no draggable thumb.
        if (!thumb && before.emptyTail) return { page: before, moved: 0 };
      }
      throw Error('无法确认列表边界，本轮已停止。');
    }

    // Always visit the roster in display order, even when the user opened the panel halfway down.
    async function rewind() {
      for (;;) {
        const up = await scroll(page, -1);
        page = up.page;
        if (!up.moved) break;
      }
      offset = 0;
    }
    await rewind();
    for (;;) {
      checkPage(page, buttons);
      const card = page.cards.find(candidate => !seen.some(entry => entry.col === candidate.col &&
        Math.abs(entry.top - (candidate.top + offset)) < 12 && sameNinja(entry.card, candidate.portrait)));
      if (!card) {
        const down = await scroll(page, 1);
        page = down.page;
        if (!down.moved) {
          result.message = '已检查到列表末尾。';
          break;
        }
        offset += down.moved;
        continue;
      }

      const alreadySelected = samePosition(page, card);
      const previousLabel = page.material.label;
      if (!alreadySelected) act(page, 'select', card);
      let stable = null, previous = null, otherTab = null, reopened = false;
      for (let attempt = 0; attempt < 14; attempt++) {
        await sleep(220);
        page = await read();
        if (samePosition(page, card) && page.tab && page.tab !== 'awakening') {
          // Some roster selections return to another training tab. Only reopen the lit roster's
          // Awakening page after the same character and subpage appear twice.
          if (!reopened && otherTab === page.tab) {
            act(page, 'awakening-tab', card);
            reopened = true;
          }
          otherTab = page.tab;
          previous = null;
          continue;
        }
        otherTab = null;
        if (!samePosition(page, card) || page.material.state === 'unknown' ||
            (!alreadySelected && previousLabel && vision.distance(previousLabel, page.material.label) < .0005)) {
          previous = null; continue;
        }
        checkPage(page, buttons);
        if (previous && sameMaterials(page.material, previous) && vision.distance(page.material.label, previous.label) < .0005) {
          stable = page.material; break;
        }
        previous = page.material;
      }
      if (!stable) throw Error('未能确认所选忍者及其「一键觉醒」按钮，已停止。');
      // Record before submitting. A slow response or stale exclamation mark must never cause a second click.
      const repeated = seen.some(entry => vision.distance(entry.portrait, stable.portrait) < 8 &&
        (vision.distance(entry.label, stable.label) < .0005 || vision.distance(entry.afterLabel, stable.label) < .0005));
      const visit = { col: card.col, top: card.top + offset, card: card.portrait, portrait: stable.portrait, label: stable.label };
      seen.push(visit);
      if (repeated) continue;
      if (stable.state !== 'ready' || !page.cards.some(current => current.col === card.col &&
          Math.abs(current.top - card.top) < 7 && sameNinja(current.portrait, card.portrait))) {
        result.skipped++; io.progress(result); continue;
      }

      io.check();
      awaitingResult = true;
      const beforeClick = page;
      act(page, 'quick-awaken', card);
      let evidence = null;
      for (let attempt = 0; attempt < 26; attempt++) {
        await sleep(300);
        page = await read();
        // Flash may scroll or reorder the right-hand grid as soon as the rank changes.
        // Confirm the character from the large portrait, then check the material change
        // together with a rank, quality-color or button-state change.
        const next = page.material;
        const gradeChanged = stable.grade && next.grade && vision.distance(stable.grade, next.grade) > 28;
        const promoted = next.state === 'disabled' || gradeChanged || vision.rankChanged(stable.label, next.label);
        if (next.state === 'unknown' || vision.distance(stable.portrait, next.portrait) >= 8 || !promoted ||
            !page.material.amounts || vision.distance(stable.amounts, page.material.amounts) < .007) {
          evidence = null; continue;
        }
        checkPage(page, buttons);
        if (evidence && sameMaterials(page.material, evidence) && vision.distance(page.material.label, evidence.label) < .0005) {
          visit.afterLabel = page.material.label;
          awaitingResult = false; result.confirmed++; io.progress(result); break;
        }
        evidence = page.material;
      }
      if (awaitingResult) throw Error('已点击「一键觉醒」，结果尚未确认，请核对该忍者。');
      if (!samePosition(page, card)) {
        // On success Flash often nudges the roster upwards by less than one row.
        // When the same portraits overlap, keep the already checked positions.
        const up = vision.scrollDistance(beforeClick.strip(), page.strip(), -1);
        if (up > 0 && up <= offset && beforeClick.thumb && page.thumb && page.thumb.start <= beforeClick.thumb.start) {
          offset -= up;
        } else {
          await rewind();
        }
      }
    }
  } catch (error) {
    if (awaitingResult) result.unconfirmed++;
    result.message = error.message;
  }
  return result;
}

function officialGuest(guest) {
  try {
    const url = new URL(guest.getURL());
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
    if (url.hostname === 'minigame.qq.com') {
      return url.pathname.replace(/\/$/, '') === '/plat/social_hall/app_frame' &&
        url.searchParams.get('appid') === '10190';
    }
    return url.hostname === 'game.huoying.qq.com' || url.hostname === 'huoying.qq.com';
  } catch (_) { return false; }
}

function sendRosterInput(guest, page, width, height, kind, card) {
  function position(x, y) {
    const { layout, frame } = page;
    const pos = {
      x: Math.round((layout.x0 + x * layout.scale) * width / frame.width),
      y: Math.round((layout.y0 + y * layout.scale) * height / frame.height)
    };
    if (pos.x < 0 || pos.y < 0 || pos.x >= width || pos.y >= height) throw Error('目标已移出游戏区域。');
    return pos;
  }
  const away = position(777, 450);
  const down = kind.endsWith('-down');
  if (kind.startsWith('wheel-')) {
    // Electron 11 reverses the native delta when delivering the DOM wheel event.
    guest.sendInputEvent({ type:'mouseWheel', ...position(1111, 489), deltaX:0, deltaY: down ? -80 : 80, canScroll:true });
  } else {
    let point;
    if (kind === 'quick-awaken') point = position(650, 565);
    else if (kind === 'awakening-tab') point = position(513, 687);
    else if (kind === 'select') point = position(908 + 165 * card.col, card.top + 38);
    else if (kind === 'arrow-up' || kind === 'arrow-down') point = position(1349, down ? 773 : 234);
    else throw Error('无效的觉醒操作');
    for (const type of ['mouseDown','mouseUp']) guest.sendInputEvent({type,...point,button:'left',clickCount:1});
  }
  // Flash opens a skill tooltip over adjacent cards while the pointer remains on the portrait.
  guest.sendInputEvent({type:'mouseMove',...away});
}

function createAwakeningService(isActive, measureGuest) {
  const jobs = new Map();
  function stop(owner) { const job = jobs.get(owner); if (job) job.stopped = true; }
  function foregroundChanged() {
    for (const [owner, job] of jobs) if (!isActive(owner, job.guest)) job.stopped = true;
  }
  async function handle(owner, guest, action) {
    if (action === 'stop') { stop(owner); return; }
    if (!['preview', 'run'].includes(action) || !guest || guest.isDestroyed() || !officialGuest(guest)) throw Error(otherPage);
    if (jobs.has(owner)) throw Error('当前游戏窗口正在批量觉醒。');
    const { width, height } = measureGuest(owner);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || height < 240 ||
        width > 8192 || height > 8192) throw Error('游戏画面尺寸无效。');
    const job = { guest, stopped: false };
    const check = () => {
      if (job.stopped || guest.isDestroyed() || !isActive(owner, guest) || !officialGuest(guest)) throw Error(inactive);
    };
    const stopJob = () => {job.stopped = true;};
    const navigate = (_event, _url, inPlace, main) => {if (main && !inPlace) stopJob();};
    jobs.set(owner, job);
    guest.on('did-start-navigation', navigate);
    owner.on('blur', stopJob); owner.on('resize', stopJob);
    let layout = null, sourceSize = '';
    async function read() {
      check();
      const image = await guest.capturePage();
      check();
      const size = image.getSize(), key = size.width + 'x' + size.height;
      if (image.isEmpty() || (sourceSize && sourceSize !== key) ||
          Math.abs(size.width / size.height - width / height) > .025) throw Error('游戏画面尺寸已变化，请重新打开批量觉醒。');
      sourceSize = key;
      // Analyze one bounded bitmap. Input is mapped back to the guest's displayed DIP size.
      const sampled = image.resize({ width: Math.min(size.width, 1440), quality: 'good' });
      const raster = sampled.getSize(), data = sampled.toBitmap({ scaleFactor: 1 });
      if (data.length !== raster.width * raster.height * 4) throw Error('未能读取当前游戏画面。');
      const frame = { ...raster, data };
      if (!layout) layout = vision.findLayout(frame);
      return pageFromFrame(frame, layout);
    }
    function act(page, kind, card) {
      check();
      sendRosterInput(guest, page, width, height, kind, card);
    }
    try {
      if (action === 'preview') {
        const page = await read();
        if (page.material.state === 'unknown') throw Error(otherPage);
        return { visible: page.cards.length };
      }
      return await runBatch({ read, act, check, progress: result => {
        if (!owner.isDestroyed()) owner.webContents.send('ninja-awakening-progress', guest.id, result.confirmed, result.skipped);
      } });
    } finally {
      jobs.delete(owner);
      guest.removeListener('did-start-navigation', navigate);
      owner.removeListener('blur', stopJob); owner.removeListener('resize', stopJob);
    }
  }
  return { handle, foregroundChanged, stop };
}

module.exports = { createAwakeningService, runBatch, pageFromFrame, officialGuest, sendRosterInput };
