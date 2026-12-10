'use strict';
const fs = require('fs').promises;
const path = require('path');
const { gameLocation, normalizeUin } = require('./credentials');

const names = new Map([[10200008, '体力药水（大）'], [10200009, '体力药水'], [10200010, '体力药水（小）']]);
const timestamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function createPotionGainLog(root, log) {
  const directory = path.join(root, '体力药水日志');
  const pending = new Map();
  let ready;
  return payload => {
    if (typeof payload !== 'string' || payload.length > 4096) return;
    let event;
    try { event = JSON.parse(payload); } catch (_) { return; }
    if (!event || typeof event.qq !== 'string' || typeof event.url !== 'string') return;
    const qq = normalizeUin(event.qq);
    const zone = gameLocation(event.url)?.zone;
    if (!qq || !zone || !Array.isArray(event.gains)) return;
    const time = timestamp.format(new Date());
    const lines = [];
    for (const row of event.gains) {
      if (!Array.isArray(row)) continue;
      const [id, count] = row;
      if (names.has(id) && Number.isSafeInteger(count) && count > 0) lines.push(`${time}\t${names.get(id)}\t+${count}\n`);
    }
    if (!lines.length) return;
    const file = path.join(directory, `${qq}-${zone}区.log`);
    if (!ready) ready = fs.mkdir(directory, { recursive: true }).catch(error => { ready = null; throw error; });
    const write = Promise.all([ready, pending.get(file)])
      .then(() => fs.appendFile(file, lines.join(''), 'utf8'))
      .catch(() => log('体力药水日志：写入失败'))
      .finally(() => { if (pending.get(file) === write) pending.delete(file); });
    pending.set(file, write);
    return write;
  };
}

module.exports = { createPotionGainLog };
