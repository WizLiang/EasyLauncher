'use strict';
const fs = require('fs');
const { randomBytes } = require('crypto');
const path = require('path');
const { performance } = require('perf_hooks');
const { atomicWrite } = require('./settings');

const binding = 'easyLauncherRecordMouse';
const world = 'EasyLauncher operation recording';
const types = { down: 'mousePressed', up: 'mouseReleased', wheel: 'mouseWheel', move: 'mouseMoved' };
const limit = 30000;
const gameHosts = new Set(['game.huoying.qq.com', 'huoying.qq.com', 'minigame.qq.com']);

function isGameFrame(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && gameHosts.has(url.hostname);
  } catch (_) { return false; }
}

function installCapture(offset, viewport) {
  if (globalThis.stopEasyRecording) globalThis.stopEasyRecording();
  let dragging = false;
  let lastMove = 0;
  const names = { mousedown: 'down', mouseup: 'up', mousemove: 'move', wheel: 'wheel' };
  function capture(event) {
    if (!event.isTrusted || (event.type !== 'wheel' && event.type !== 'mousemove' && event.button !== 0)) return;
    if (event.type === 'mousedown') dragging = true;
    if (event.type === 'mouseup') {
      if (!dragging) return;
      dragging = false;
    }
    if (event.type === 'mousemove') {
      if (!dragging || !(event.buttons & 1) || performance.now() - lastMove < 24) return;
      lastMove = performance.now();
    }
    let x = event.clientX, y = event.clientY, frame = window;
    try {
      while (frame !== frame.top) {
        const owner = frame.frameElement;
        if (!owner) {
          x = offset.x + event.clientX;
          y = offset.y + event.clientY;
          break;
        }
        const bounds = owner.getBoundingClientRect();
        x += bounds.left + owner.clientLeft;
        y += bounds.top + owner.clientTop;
        frame = frame.parent;
      }
      globalThis.easyLauncherRecordMouse(JSON.stringify({
        kind: names[event.type],
        x: x / (frame === frame.top ? frame.innerWidth : viewport.width),
        y: y / (frame === frame.top ? frame.innerHeight : viewport.height),
        dx: event.type === 'wheel' ? event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1) : 0,
        dy: event.type === 'wheel' ? event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1) : 0
      }));
    } catch (_) {}
  }
  for (const type of Object.keys(names)) addEventListener(type, capture, { capture: true, passive: true });
  globalThis.stopEasyRecording = () => {
    for (const type of Object.keys(names)) removeEventListener(type, capture, true);
    delete globalThis.stopEasyRecording;
  };
}

function validAction(action) {
  return action && Object.prototype.hasOwnProperty.call(types, action.kind) &&
    [action.x, action.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1) &&
    [action.dx, action.dy].every(value => Number.isFinite(value) && Math.abs(value) < 100000);
}

module.exports = function createRecorder(root, isForeground, notify) {
  const file = path.join(root, 'operations.json');
  const jobs = new Map();
  const playbackResults = new WeakMap();
  let recording;
  let scripts;
  function library() {
    if (scripts) return scripts;
    scripts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    if (!Array.isArray(scripts)) throw new Error('录制文件格式无效');
    return scripts;
  }
  function save(next) {
    atomicWrite(file, JSON.stringify(next));
    scripts = next;
  }
  function state(guest) {
    const job = jobs.get(guest);
    return { mode: job?.mode || 'idle', count: job?.actions?.length || 0,
      playback: job?.mode === 'play' ? { loop: job.loop + 1, loops: job.loops, index: job.index, total: job.total } : null,
      playbackResult: guest && playbackResults.get(guest),
      scripts: library().map(({ id, name, actions }) => ({ id, name, count: actions.length })) };
  }
  function stop(guest) {
    const job = jobs.get(guest);
    if (!job) return;
    jobs.delete(guest);
    clearTimeout(job.timer);
    guest.removeListener('destroyed', job.end);
    guest.removeListener('did-start-navigation', job.navigate);
    guest.removeListener('render-process-gone', job.end);
    if (job.mode === 'record') {
      recording = null;
      if (!guest.isDestroyed()) {
        guest.debugger.removeListener('message', job.message);
        for (const contextId of job.contexts) {
          guest.debugger.sendCommand('Runtime.evaluate', { contextId, expression: 'globalThis.stopEasyRecording?.()' }).catch(() => {});
        }
        guest.debugger.sendCommand('Runtime.removeBinding', { name: binding }).catch(() => {});
      }
    } else if (job.held && !guest.isDestroyed()) {
      job.dispatch({ ...job.last, kind: 'up' }, false, true).catch(() => {});
    }
    notify(guest);
    return job.actions;
  }
  function attach(guest, job) {
    jobs.set(guest, job);
    job.end = () => stop(guest);
    job.navigate = (_event, _url, inPlace, isMainFrame) => {
      if (!inPlace && isMainFrame) job.end();
    };
    guest.once('destroyed', job.end);
    guest.once('render-process-gone', job.end);
    guest.on('did-start-navigation', job.navigate);
    notify(guest);
  }
  function foregroundChanged() {
    if (!recording) return;
    const job = jobs.get(recording);
    const active = isForeground(recording);
    if (job.active === active) return;
    const now = performance.now();
    if (job.active) {
      job.elapsed += now - job.since;
      if (job.held) {
        job.actions.push({ ...job.last, kind: 'up', t: Math.round(job.elapsed) });
        job.held = false;
      }
    }
    job.active = active;
    job.since = now;
  }
  async function record(guest) {
    if (recording || jobs.has(guest) || !isForeground(guest)) throw new Error('请先选中游戏标签，并停止当前录制或回放');
    const api = guest.debugger;
    const job = { mode: 'record', actions: [], contexts: new Set(), since: performance.now(), elapsed: 0, active: true };
    const command = (method, params) => api.sendCommand(method, params);
    job.message = (_event, method, params) => {
      if (method !== 'Runtime.bindingCalled' || params.name !== binding || !job.contexts.has(params.executionContextId)) return;
      foregroundChanged();
      if (!job.active || job.actions.length >= limit) return;
      let action;
      try { action = JSON.parse(params.payload); } catch (_) { return; }
      if (!validAction(action) || (action.kind === 'up' && !job.held)) return;
      if (action.kind === 'down') job.held = true;
      if (action.kind === 'up') job.held = false;
      job.last = action;
      job.actions.push({ ...action, t: Math.round(job.elapsed + performance.now() - job.since) });
    };
    recording = guest;
    playbackResults.delete(guest);
    attach(guest, job);
    api.on('message', job.message);
    try {
      const { frameTree } = await command('Page.getFrameTree');
      const viewport = await guest.executeJavaScript('({width: innerWidth, height: innerHeight})');
      const frames = [frameTree];
      for (const frame of frames) {
        frames.push(...(frame.childFrames || []));
        if (!isGameFrame(frame.frame.url)) continue;
        if (jobs.get(guest) !== job) return;
        let offset = { x: 0, y: 0 };
        if (frame !== frameTree) {
          try {
            const owner = await command('DOM.getFrameOwner', { frameId: frame.frame.id });
            const { model } = await command('DOM.getBoxModel', { backendNodeId: owner.backendNodeId });
            offset = { x: model.content[0], y: model.content[1] };
          } catch (_) { continue; }
        }
        if (jobs.get(guest) !== job) return;
        const { executionContextId } = await command('Page.createIsolatedWorld', { frameId: frame.frame.id, worldName: world });
        if (jobs.get(guest) !== job) return;
        job.contexts.add(executionContextId);
        await command('Runtime.addBinding', { name: binding, executionContextId });
        if (jobs.get(guest) !== job) return;
        const result = await command('Runtime.evaluate', { contextId: executionContextId,
          expression: '(' + installCapture.toString() + ')(' + JSON.stringify(offset) + ',' + JSON.stringify(viewport) + ')' });
        if (result.exceptionDetails) throw new Error('游戏画面无法开始录制');
      }
      if (!job.contexts.size) throw new Error('请先打开游戏画面');
    } catch (error) {
      if (jobs.get(guest) === job) stop(guest);
      throw error;
    }
  }
  async function play(guest, id, loops) {
    if (jobs.has(guest)) throw new Error('请先停止该标签的任务');
    const script = library().find(item => item.id === id);
    if (!script || !script.actions.length) throw new Error('请选择有动作的录制');
    const actions = script.actions;
    if (!actions.every((action, index) => validAction(action) && Number.isFinite(action.t) &&
      action.t >= (index ? actions[index - 1].t : 0))) throw new Error('录制内容无效');
    const job = { mode: 'play', index: 0, loop: 0, loops, total: actions.length, since: performance.now(), held: false };
    const api = guest.debugger;
    job.dispatch = async (action, held, release = false) => {
      const viewport = await guest.executeJavaScript('({width: innerWidth, height: innerHeight})');
      if (jobs.get(guest) !== job && (!release || jobs.has(guest))) return;
      // Electron 11 reports physical pixels in Page.getLayoutMetrics. CDP mouse input
      // here uses device-independent pixels, while the recording uses page CSS pixels.
      const zoom = guest.getZoomFactor();
      const params = { type: types[action.kind], x: action.x * viewport.width * zoom, y: action.y * viewport.height * zoom };
      if (action.kind === 'wheel') Object.assign(params, { deltaX: action.dx, deltaY: action.dy });
      else Object.assign(params, { button: action.kind === 'move' ? 'none' : 'left', buttons: held ? 1 : 0, clickCount: 1 });
      if (!release) {
        job.last = action;
        job.held = held;
      }
      await api.sendCommand('Input.dispatchMouseEvent', params);
    };
    function schedule() {
      if (jobs.get(guest) !== job) return;
      const action = actions[job.index];
      job.timer = setTimeout(async () => {
        try {
          const held = action.kind === 'down' || (job.held && action.kind !== 'up');
          await job.dispatch(action, held);
          if (jobs.get(guest) !== job) return;
          if (++job.index === actions.length) {
            if (++job.loop >= loops) {
              playbackResults.set(guest, '回放结束 · 已发送 ' + actions.length * loops + ' 项动作');
              return stop(guest);
            }
            job.index = 0;
            job.since = performance.now() + 800;
          }
          if (job.index === 0) notify(guest);
          schedule();
        } catch (error) {
          if (jobs.get(guest) !== job) return;
          playbackResults.set(guest, '回放中断 · ' + error.message);
          stop(guest);
        }
      }, Math.min(2147483647, Math.max(0, job.since + action.t - performance.now())));
    }
    playbackResults.delete(guest);
    attach(guest, job);
    schedule();
  }
  return {
    state, record, play, stop, foregroundChanged,
    finish(guest, name) {
      const job = jobs.get(guest);
      if (job?.mode !== 'record') return null;
      const actions = job.actions.slice();
      if (job.held) {
        const elapsed = job.elapsed + (job.active ? performance.now() - job.since : 0);
        actions.push({ ...job.last, kind: 'up', t: Math.round(elapsed) });
      }
      const id = actions.length ? randomBytes(16).toString('hex') : null;
      if (id) save([...library(), { id, name, actions }]);
      stop(guest);
      return id;
    },
    remove(id) { save(library().filter(script => script.id !== id)); },
    dispose() { for (const guest of jobs.keys()) stop(guest); scripts = null; }
  };
};
