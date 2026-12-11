'use strict';

// Coordinates are in the roster panel's own layout. The five filter arrows give
// its position and scale in the captured guest, independently of desktop/window placement.
const arrows = [876.5, 971.5, 1067.5, 1163.5, 1239.5];
const red = (r, g, b) => r > 154 && r > g + 55 && r > b + 50;
const green = (r, g, b) => g > 88 && g > r + 35 && g > b + 25;
const white = (r, g, b) => Math.min(r, g, b) > 180 && Math.max(r, g, b) - Math.min(r, g, b) < 22;
const blue = (r, g, b) => b > 105 && b > r + 45 && g > r + 24;
const cyan = (r, g, b) => r < 110 && b > 135 && g > 92 && b > r + 55 && g > r + 40;
const gold = (r, g, b) => r > 196 && g > 143 && r > b + 45 && g > b + 18;
const orange = (r, g, b) => r > 145 && r > g + 48 && g > b + 12;
const gray = (r, g, b) => r > 38 && r < 170 && Math.max(r, g, b) - Math.min(r, g, b) < 10;
const rankInk = (r, g, b) => white(r, g, b) || (Math.max(r, g, b) > 160 && Math.max(r, g, b) - Math.min(r, g, b) > 55);

function at(frame, x, y, test) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || x >= frame.width || y < 0 || y >= frame.height) return false;
  const i = (y * frame.width + x) * 4, d = frame.data;
  return test(d[i + 2], d[i + 1], d[i]);
}

function findLayout(frame) {
  const { width, height } = frame;
  let best = null, bestScore = Infinity;
  for (let y = Math.floor(height * .08); y < height * .63; y++) {
    const runs = [];
    let left = -1;
    for (let x = Math.floor(width * .32); x < width; x++) {
      if (at(frame, x, y, cyan)) {
        if (left < 0) left = x;
      } else if (left >= 0) {
        const length = x - left;
        if (length >= 5 && length <= 36) runs.push({ x: (left + x - 1) / 2, length });
        left = -1;
      }
    }
    for (let i = 0; i < runs.length - 4; i++) {
      for (let j = i + 1; j < runs.length - 3; j++) {
        const scaleGuess = (runs[j].x - runs[i].x) / (arrows[1] - arrows[0]);
        if (scaleGuess < .42 || scaleGuess > 2) continue;
        const chosen = [runs[i], runs[j]];
        for (const anchor of arrows.slice(2)) {
          const expected = runs[i].x + (anchor - arrows[0]) * scaleGuess;
          const match = runs.find(p => Math.abs(p.x - expected) <= Math.max(2, 2.8 * scaleGuess));
          if (!match) break;
          chosen.push(match);
        }
        if (chosen.length !== arrows.length) continue;
        const scale = (chosen[4].x - chosen[0].x) / (arrows[4] - arrows[0]);
        const x0 = chosen[0].x - arrows[0] * scale, y0 = y - 202 * scale;
        const score = chosen.reduce((sum, p, k) => sum + Math.abs(p.x - x0 - arrows[k] * scale) +
          Math.abs(p.length - 18 * scale) * .6, 0);
        if (score >= bestScore || x0 + 1349 * scale >= width || y0 + 773 * scale >= height) continue;
        const proposed = { scale, x0, y0 };
        if (!rosterChrome(frame, proposed)) continue;
        best = proposed; bestScore = score;
      }
    }
  }
  return best;
}

function read(frame, layout, x, y, test) {
  return at(frame, layout.x0 + x * layout.scale, layout.y0 + y * layout.scale, test);
}
function count(frame, layout, x, y, width, height, test, step = 1) {
  let total = 0;
  for (let dy = 0; dy < height; dy += step) for (let dx = 0; dx < width; dx += step) {
    if (read(frame, layout, x + dx, y + dy, test)) total++;
  }
  return total;
}
function rosterChrome(frame, layout) {
  return arrows.every(x => count(frame, layout, x - 5, 200, 11, 5, cyan) > 16 &&
    count(frame, layout, x - 6, 205, 13, 12, (r, g, b) => r > 150 && g > 175 && b >= g && b - r < 65) > 2) &&
    count(frame, layout, 1258, 168, 88, 22, blue, 2) > 145;
}

// Look for the red upright stroke, tapering amber lower stroke and detached
// golden dot at a card's upper right. Stars in the row lack this vertical sequence.
function badgeScore(f, l, x, top) {
  const tip = count(f, l, x - 3, top - 5, 8, 4, orange);
  const stroke = count(f, l, x - 2, top - 1, 5, 8, red);
  const lower = count(f, l, x - 3, top + 7, 7, 5, gold);
  const dot = count(f, l, x - 3, top + 13, 7, 5, gold);
  const sides = count(f, l, x - 13, top + 1, 8, 13, gold) + count(f, l, x + 4, top, 9, 13, gold);
  if (tip < 4 || stroke < 17 || lower < 9 || dot < 12 || sides < 21) return 0;
  return stroke + lower + dot + Math.min(sides, 70);
}

function signature(f, l, x, y, w, h, step, test) {
  const result = [];
  for (let dy = 0; dy < h; dy += step) for (let dx = 0; dx < w; dx += step) {
    if (test) result.push(Number(read(f, l, x + dx, y + dy, test)));
    else {
      const px = Math.round(l.x0 + (x + dx) * l.scale), py = Math.round(l.y0 + (y + dy) * l.scale);
      const i = (py * f.width + px) * 4;
      result.push(f.data[i + 2], f.data[i + 1], f.data[i]);
    }
  }
  return Uint8Array.from(result);
}
function distance(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let total = 0;
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
  return total / a.length;
}
function cardPortrait(f, l, col, top) {
  // Exclude the level, awakening rank, stars, badge and animated selection rim.
  const portrait = [];
  for (let y = 0; y < 24; y += 6) {
    for (let x = 0; x < 42; x += 6) {
      const patch = signature(f, l, 847 + 165 * col + x, top + 24 + y, 6, 6, 2);
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (let i = channel; i < patch.length; i += 3) sum += patch[i];
        portrait.push(Math.round(sum / (patch.length / 3)));
      }
    }
  }
  return Uint8Array.from(portrait);
}

function candidates(f, l) {
  const cards = [];
  for (let col = 0; col < 3; col++) {
    const x = 989 + 165 * col;
    const matches = [];
    for (let top = 234; top <= 724; top++) {
      if (count(f, l, x - 2, top, 5, 4, red, 2) < 2) continue;
      const score = badgeScore(f, l, x, top);
      if (!score) continue;
      const prev = matches[matches.length - 1];
      if (prev && top - prev.last < 15) {
        prev.last = top;
        if (score > prev.score) { prev.score = score; prev.top = top; }
      } else matches.push({ top, last: top, score });
    }
    for (const { top } of matches) cards.push({ col, top, portrait: cardPortrait(f, l, col, top) });
  }
  return cards.sort((a, b) => Math.abs(a.top - b.top) < 9 ? a.col - b.col : a.top - b.top);
}

function selected(f, l, card) {
  // The selected card has a continuous cream rim above the portrait. Prove that
  // this specific card is highlighted before looking at its material quantities.
  const x = 837 + 165 * card.col + 21;
  for (let dy = -6; dy <= 5; dy++) {
    if (count(f, l, x, card.top + dy, 109, 1, (r, g, b) => r > 198 && g > 155 && b > 67, 3) > 26) return true;
  }
  return false;
}

function trainingTab(frame, layout) {
  const tabs = [['level', 295], ['stars', 370], ['training', 441], ['awakening', 513], ['breakthrough', 588]];
  const glow = (r, g, b) => b > 122 && b > r + 22 && g > 95 && g > r + 5;
  const lit = tabs.filter(([, x]) => count(frame, layout, x - 18, 699, 37, 11, glow, 2) >= 20);
  return lit.length === 1 ? lit[0][0] : null;
}

function materialState(f, l, tab = trainingTab(f, l)) {
  const states = [], amounts = [];
  if (tab !== 'awakening') return { state: 'unknown' };
  const help = count(f, l, 710, 551, 28, 26, blue, 2) > 85;
  const heading = count(f, l, 554, 210, 120, 23, white, 2) > 24;
  if (!help || !heading) return { state: 'unknown' };
  for (const y of [388, 493]) for (const x of [550, 630]) {
    const positive = count(f, l, x, y, 64, 16, green), negative = count(f, l, x, y, 64, 16, red);
    const denominator = count(f, l, x, y, 64, 16, white);
    if (denominator < 9 || (positive >= 7) === (negative >= 7)) return { state: 'unknown' };
    states.push(positive >= 7);
    amounts.push(...signature(f, l, x, y, 64, 16, 2, (r, g, b) => green(r, g, b) || red(r, g, b) || white(r, g, b)));
  }
  const ordinary = count(f, l, 514, 556, 76, 17, blue, 2);
  const multi = count(f, l, 610, 556, 78, 17, orange, 2);
  const ordinaryText = count(f, l, 527, 554, 48, 20, white);
  if (ordinaryText < 36) return { state: 'unknown' };
  let state = 'unknown';
  if (states.every(Boolean) && ordinary > 77 && multi > 67) state = 'ready';
  if (states.includes(false) && ordinary < 15 && count(f, l, 514, 556, 76, 17, gray, 2) > 90) state = 'missing';
  return { state, amounts: Uint8Array.from(amounts),
    label: signature(f, l, 96, 582, 396, 26, 1, rankInk) };
}

function rankChanged(before, after) {
  if (!before || !after || before.length !== after.length) return false;
  let left = 396, right = -1, countChanged = 0;
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) {
    const col = i % 396; left = Math.min(left, col); right = Math.max(right, col); countChanged++;
  }
  if (countChanged < 5 || right - left < 2 || right - left > 37 || left <= 54) return false;
  // A rank changes the last glyph(s). A change in the middle of a name is a different selection.
  for (let x = right + 5; x < 396; x++) {
    let ink = 0;
    for (let y = 0; y < 26; y++) if (before[y * 396 + x] || after[y * 396 + x]) ink++;
    if (ink >= 3) return false;
  }
  return true;
}

function controls(f, l) {
  return Uint8Array.from([
    ...signature(f, l, 548, 209, 139, 25, 2, white),
    ...signature(f, l, 530, 555, 43, 20, 1, white),
    ...signature(f, l, 618, 555, 65, 20, 1, white)
  ]);
}

function rosterStrip(f, l) {
  const strip = [];
  for (let y = 247; y < 758; y++) {
    for (const x of [853, 882, 1021, 1052, 1187, 1214]) {
      const i = (Math.round(l.y0 + y * l.scale) * f.width + Math.round(l.x0 + x * l.scale)) * 4;
      strip.push(f.data[i + 2], f.data[i + 1], f.data[i]);
    }
  }
  return Uint8Array.from(strip);
}

// Match overlapping portraits to measure actual motion. A changed filter or a
// jump past a full page cannot be mistaken for a successful scan to the end.
function scrollDistance(before, after, direction) {
  const stride = 18;
  let best = Infinity, shift = 0;
  for (let d = 0; d <= 220; d++) {
    let error = 0, n = 0;
    const offset = direction * d;
    for (let y = Math.max(0, offset) + 5; y < Math.min(511, 511 + offset) - 5; y += 9) {
      for (let x = 0; x < stride; x++) { error += Math.abs(before[y * stride + x] - after[(y - offset) * stride + x]); n++; }
    }
    if (error / n < best) { best = error / n; shift = d; }
  }
  return best < 19 ? shift : null;
}

function emptyRosterTail(frame, layout) {
  // When the filtered roster fits, the last two rows contain only the dark panel background.
  // Never infer a one-page roster solely from a missing scrollbar thumb.
  for (const top of [596, 686]) {
    for (let col = 0; col < 3; col++) {
      const area = signature(frame, layout, 848 + 165 * col, top + 8, 128, 54, 6);
      if (Math.max(...area) > 110) return false;
      for (let channel = 0; channel < 3; channel++) {
        let low = 255, high = 0;
        for (let i = channel; i < area.length; i += 3) {
          low = Math.min(low, area[i]);
          high = Math.max(high, area[i]);
        }
        if (high - low > 21) return false;
      }
    }
  }
  return true;
}

function scrollThumb(f, l) {
  let start = 0, best = null;
  for (let y = 246; y <= 761; y++) {
    const active = read(f, l, 1349, y, (r, g, b) => b > 123 && b > r + 55 && g > 80);
    if (active && !start) start = y;
    if (!active && start) {
      if (y - start >= 5 && (!best || y - start > best.length)) best = { start, length: y - start };
      start = 0;
    }
  }
  return best;
}

module.exports = { findLayout, rosterChrome, trainingTab, materialState, candidates, cardPortrait, selected, distance, rankChanged, scrollThumb, emptyRosterTail, controls, rosterStrip, scrollDistance };
