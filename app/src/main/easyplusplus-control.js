'use strict';
const net = require('net');
const fs = require('fs');
const path = require('path');

function catalog(accounts) {
  const cards = accounts.all();
  return accounts.groups.flatMap(group => cards.filter(card => card.groupId === group.id).map(card => {
    const zone = card.zoneName || (card.zoneId ? card.zoneId + '区' : '未设置区服');
    const alias = (card.windowName || '').trim();
    const label = 'QQ ' + (card.qq || '未知') + ' · ' + zone + (alias && alias !== zone ? ' · ' + alias : '');
    return { id: card.id, group: group.name, label, zone, available: !!card.loginSaved };
  })).map((card, index) => ({ ...card, index: index + 1 }));
}
function publish(directory, cards) {
  const file = path.join(directory, 'easyplusplus-cards.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify({ cards }), 'utf8');
  fs.renameSync(file + '.tmp', file);
}
function listen(dispatch, log, pid = process.pid) {
  const server = net.createServer(socket => {
    socket.setTimeout(15000, () => socket.destroy());
    let input = '', used = false;
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('data', chunk => {
      if (used) return;
      input += chunk;
      if (input.length > 16384) { socket.destroy(); return; }
      if (!input.includes('\n')) return;
      used = true;
      Promise.resolve().then(() => dispatch(JSON.parse(input.slice(0, input.indexOf('\n')))))
        .then(result => socket.end(JSON.stringify({ success: true, result }) + '\n'))
        .catch(error => socket.end(JSON.stringify({ success: false, error: error.message }) + '\n'));
    });
  });
  server.on('error', error => log('Easy++ 控制接口不可用：' + error.message));
  server.listen('\\\\.\\pipe\\EasyLauncher.EasyPlusPlus.' + pid);
  server.unref();
  return server;
}
module.exports = { catalog, publish, listen };
