'use strict';
const https = require('https');
const { TextDecoder } = require('util');

const directoryUrl = 'https://commwebgame.game.qq.com/webgame_login/data/js/hyol_select.js?sGameKind=hyol';
const categories = new Map([['standard', '不删档'], ['public', '公测'], ['alliance', '联盟']]);
let cachedDirectory, expiresAt = 0, pending;

function parseDirectory(source) {
  const object = /\bJSON_server\s*=\s*(\{[\s\S]*?\})\s*;/.exec(source)?.[1];
  if (!object) throw Error('官方区服列表格式异常');
  // The official script uses bare numeric keys. Parse the data without executing the script.
  return JSON.parse(object.replace(/([{,]\s*)(\d{1,8})\s*:/g, '$1"$2":'));
}

function findZone(directory, category, number) {
  const prefix = category === 'standard' ? '(?:不删档)?' : categories.get(category);
  if (!categories.has(category) || typeof number !== 'string' || !/^[1-9]\d{0,7}$/.test(number)) throw Error('请选择大区并输入有效区号');
  const label = categories.get(category) + number + '区';
  const name = new RegExp('^' + prefix + '\\s*' + number + '\\s*区');
  const matches = Object.entries(directory).filter(([id, server]) =>
    /^\d{1,8}$/.test(id) && typeof server?.sServerName === 'string' && name.test(server.sServerName));
  if (matches.length !== 1) throw Error('官方区服列表中无法确认' + label + '，请核对区号');
  const [zoneId, server] = matches[0];
  if (String(server.sServerStatus) === '0') throw Error(label + '正在维护');
  return { zoneId, zoneName: server.sServerName };
}

function fetchDirectory() {
  if (cachedDirectory && Date.now() < expiresAt) return Promise.resolve(cachedDirectory);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const failure = () => reject(Error('无法读取官方区服列表，请稍后重试'));
    const request = https.get(directoryUrl, response => {
      if (response.statusCode !== 200) { response.resume(); failure(); return; }
      const chunks = [];
      let length = 0;
      response.on('data', chunk => {
        length += chunk.length;
        if (length > 1024 * 1024) { request.destroy(); failure(); return; }
        chunks.push(chunk);
      });
      response.on('error', failure);
      response.on('end', () => {
        try {
          const bytes = Buffer.concat(chunks);
          let source;
          try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
          catch (_) { source = new TextDecoder('gb18030').decode(bytes); }
          cachedDirectory = parseDirectory(source);
          expiresAt = Date.now() + 5 * 60 * 1000;
          resolve(cachedDirectory);
        } catch (error) { reject(error); }
      });
    });
    const timer = setTimeout(() => { request.destroy(); failure(); }, 10000);
    request.on('close', () => clearTimeout(timer));
    request.on('error', failure);
  }).finally(() => { pending = null; });
  return pending;
}

async function resolveAccountZone(target) {
  const category = target?.category;
  const number = typeof target?.number === 'string' ? target.number.trim() : '';
  if (!categories.has(category) || typeof number !== 'string' || !/^[1-9]\d{0,7}$/.test(number)) throw Error('请选择大区并输入有效区号');
  return findZone(await fetchDirectory(), category, number);
}

module.exports = { parseDirectory, findZone, resolveAccountZone };
