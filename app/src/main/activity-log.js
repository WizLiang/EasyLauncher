'use strict';

// Flash and IPC exceptions can include URLs or local paths. Never persist raw exceptions.
function activityLog(queue, log, id, label, message) {
  const normalized = typeof message === 'string' && message.length <= 180 ?
    message.replace(/\bFlash\b/g, '组件').replace(/\b\d{1,2}:\d{2}\b/g, '时间').replace(/\b[012]\/2\b/g, '进度') : '';
  const safe = /^[\u4e00-\u9fff0-9 ，。、：；！？（）「」×%#…-]+$/u.test(normalized)
    && !/\d{5,}/.test(normalized);
  const line = label + '：' + (safe ? message : '状态异常，请核对游戏画面');
  queue.add(line);
  log('游戏标签 ' + id + '：' + line);
}

module.exports = { activityLog };
