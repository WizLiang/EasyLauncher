'use strict';

const fs = require('fs').promises;
const path = require('path');

const CURRENCIES = {
  money: { label: '铜币' },
  dianquan: { label: '点券' }
};

const dayFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
});
const timeFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function currentDayKey(date = new Date()) {
  return dayFormatter.format(date);
}

function validIdentity(qq, zone) {
  return /^\d{1,20}$/.test(String(qq || '')) && /^\d{1,8}$/.test(String(zone || ''));
}

function identityFromKey(key) {
  const match = /^(\d{1,20})-(\d{1,8})(?:区)?$/.exec(String(key || ''));
  return match ? { qq: match[1], zone: match[2] } : null;
}

function toInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function normalizeChange(currency, oldValue, newValue, timestamp = Date.now()) {
  if (!CURRENCIES[currency]) return null;
  const before = toInteger(oldValue);
  const after = toInteger(newValue);
  if (before === null || after === null || before === after) return null;
  const at = Number.isFinite(Number(timestamp)) ? Number(timestamp) : Date.now();
  return {
    time: timeFormatter.format(new Date(at)),
    timestamp: at,
    currency,
    label: CURRENCIES[currency].label,
    oldValue: before,
    newValue: after,
    delta: after - before
  };
}

function createCurrencyGainLog(root, log = () => {}) {
  const directory = path.join(root, '货币变化日志');
  const pending = new Map();
  let revision = 0;

  async function openJournal(file) {
    try {
      return await fs.open(file, 'a+');
    } catch (error) {
      // The user may archive the directory while the launcher is running.
      // Retry the open only, never replay a potentially partial append.
      if (error.code !== 'ENOENT') throw error;
      await fs.mkdir(directory, { recursive: true });
      return fs.open(file, 'a+');
    }
  }

  async function writeLine(file, line) {
    const previous = pending.get(file) || Promise.resolve();
    const write = previous
      .catch(() => {})
      .then(async () => {
        const handle = await openJournal(file);
        try {
          const { size } = await handle.stat();
          const last = Buffer.alloc(1);
          if (size) await handle.read(last, 0, 1, size - 1);
          // Isolate an incomplete line left by an interrupted append.
          const prefix = size && last[0] !== 10 ? '\n' : '';
          try {
            await handle.appendFile(prefix + line, 'utf8');
          } catch (error) {
            await handle.truncate(size);
            throw error;
          }
        } finally {
          await handle.close();
        }
      });
    pending.set(file, write);
    write.catch(error => log('货币变化日志写入失败：' + (error?.code || '未知错误')))
      .finally(() => { if (pending.get(file) === write) pending.delete(file); });
    return write;
  }

  return {
    directory,
    get revision() { return revision; },
    async record(key, event = {}) {
      const identity = identityFromKey(key);
      if (!identity || !event || !CURRENCIES[event.currency]) return null;
      const record = normalizeChange(
        event.currency, event.oldValue, event.newValue, event.timestamp
      );
      if (!record) return null;
      Object.assign(record, identity);
      const date = currentDayKey(new Date(record.timestamp));
      const file = path.join(directory, `${identity.qq}-${identity.zone}-${date}.jsonl`);
      await writeLine(file, JSON.stringify(record) + '\n');
      revision++;
      return record;
    }
  };
}

function summarizeRecords(records) {
  const summary = {};
  for (const [currency, meta] of Object.entries(CURRENCIES)) {
    const items = records.filter(item => item.currency === currency);
    const gains = items.filter(item => item.delta > 0).reduce((sum, item) => sum + item.delta, 0);
    const spent = items.filter(item => item.delta < 0).reduce((sum, item) => sum + Math.abs(item.delta), 0);
    summary[currency] = {
      label: meta.label,
      count: items.length,
      gains,
      spent,
      net: gains - spent,
      opening: items.length ? items[0].oldValue : null,
      closing: items.length ? items[items.length - 1].newValue : null
    };
  }
  return summary;
}

function createCurrencyLogReader(root) {
  const directory = path.join(root, '货币变化日志');
  const filePattern = /^(\d{1,20})-(\d{1,8})-(\d{4}-\d{2}-\d{2})\.jsonl$/;

  async function fileNames() {
    try {
      return (await fs.readdir(directory)).filter(name => filePattern.test(name));
    } catch (_) {
      return [];
    }
  }

  return {
    directory,
    async identities(current = null) {
      const identities = new Map();
      if (validIdentity(current?.qq, current?.zone)) {
        identities.set(`${current.qq}-${current.zone}`, { qq: current.qq, zone: current.zone });
      }
      for (const name of await fileNames()) {
        const match = filePattern.exec(name);
        identities.set(`${match[1]}-${match[2]}`, { qq: match[1], zone: match[2] });
      }
      return [...identities.values()].sort((a, b) =>
        a.qq === b.qq ? Number(a.zone) - Number(b.zone) : a.qq.localeCompare(b.qq));
    },
    async dates(qq, zone) {
      if (!validIdentity(qq, zone)) return [];
      const prefix = `${qq}-${zone}-`;
      return (await fileNames())
        .filter(name => name.startsWith(prefix))
        .map(name => name.slice(prefix.length, -'.jsonl'.length))
        .sort()
        .reverse();
    },
    async readDay(qq, zone, date = currentDayKey(), limit = Infinity) {
      if (!validIdentity(qq, zone)) throw new Error('角色信息无效');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('日期格式无效');
      const file = path.join(directory, `${qq}-${zone}-${date}.jsonl`);
      let text = '';
      try {
        text = await fs.readFile(file, 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const records = text.split(/\r?\n/).filter(Boolean).flatMap(line => {
        try {
          const item = JSON.parse(line);
          return item && CURRENCIES[item.currency] &&
            Number.isSafeInteger(item.oldValue) && Number.isSafeInteger(item.newValue) &&
            item.oldValue !== item.newValue ? [item] : [];
        } catch (_) { return []; }
      }).sort((a, b) => a.timestamp - b.timestamp);
      const summary = summarizeRecords(records);
      return { file, records: records.slice(-limit), total: records.length, summary };
    }
  };
}

module.exports = {
  CURRENCIES,
  currentDayKey,
  normalizeChange,
  createCurrencyGainLog,
  createCurrencyLogReader,
  identityFromKey,
  validIdentity
};
