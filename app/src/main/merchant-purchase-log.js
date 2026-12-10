'use strict';
const fs = require('fs').promises;
const path = require('path');
const { gameLocation, normalizeUin } = require('./credentials');

const stores = new Map([['black-market', '黑市'], ['traveling-merchant', '行脚商人']]);
const potions = new Map([[10200008, '体力药水（大）'], [10200009, '体力药水'], [10200010, '体力药水（小）']]);
const timestamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

function createMerchantPurchaseLog(root, log) {
  const directory = path.join(root, '黑市行脚自动购买记录');
  const pending = new Map();
  let ready;
  return payload => {
    if (typeof payload !== 'string' || payload.length > 4096) return;
    let receipt;
    try { receipt = JSON.parse(payload); } catch (_) { return; }
    if (!receipt || typeof receipt.qq !== 'string' || typeof receipt.url !== 'string') return;
    const qq = normalizeUin(receipt.qq);
    const zone = gameLocation(receipt.url)?.zone;
    const store = stores.get(receipt.store);
    const potion = potions.get(receipt.itemId);
    if (!qq || !zone || !store || !potion || !positiveInteger(receipt.count) || !positiveInteger(receipt.coupons)) return;

    const file = path.join(directory, `${qq}-${zone}区.log`);
    const line = `${timestamp.format(new Date())}\t${store}\t${receipt.coupons} 点券\t${potion} ×${receipt.count}\n`;
    if (!ready) ready = fs.mkdir(directory, { recursive: true }).catch(error => { ready = null; throw error; });
    const write = Promise.all([ready, pending.get(file)])
      .then(() => fs.appendFile(file, line, 'utf8'))
      .catch(() => log('黑市行脚自动购买记录：写入失败'))
      .finally(() => { if (pending.get(file) === write) pending.delete(file); });
    pending.set(file, write);
    return write;
  };
}

module.exports = { createMerchantPurchaseLog };
