'use strict';
const { randomBytes } = require('crypto');
const { NinjaQuiz } = require('./ninja-quiz');

const COMPLETED = '押镖已完成，已返回木叶村';
const CLOSED = '押镖活动当前未开放';
const TIMEOUT = 60_000;
const PANEL_TIMEOUT = 15_000;
const TRAVEL_TIMEOUT = 10 * TIMEOUT;
const STALL_TIMEOUT = 12_000;
const BATTLE_LOAD_TIMEOUT = 5_000;
const REWARD_QUIET_TIME = 2_000;
const AVAILABLE = 0, RECEIVED = 1, REWARDABLE = 2, FAILED = 4;

function flashCall(action, payload, token) {
  for (const movie of document.querySelectorAll('object,embed')) {
    if (typeof movie.easyEscort !== 'function') continue;
    try { return JSON.parse(movie.easyEscort(action, JSON.stringify(payload), token)); } catch (_) { return { status: 'unknown' }; }
  }
  return { status: 'unsupported', notDispatched: true };
}

class Escort extends NinjaQuiz {
  constructor(...args) {
    super(...args);
    this.label = '押镖';
  }

  state() { return { ...super.state(), remaining: this.remaining }; }

  async call(action) {
    const payload = { formation: this.options?.formation, coins: this.options?.afterFree === 'coins',
      travelling: this.phase === 'travel', settlingReward: this.phase === 'reward', id: this.taskId };
    for (const contextId of this.contexts()) {
      if (this.contextId !== undefined && this.contextId !== contextId) continue;
      const result = await this.api.sendCommand('Runtime.evaluate', { contextId, returnByValue: true,
        expression: '(' + flashCall.toString() + ')(' + [action, payload, this.token].map(JSON.stringify).join(',') + ')' });
      const value = result.result?.value;
      if (result.exceptionDetails || !value) return { status: 'unknown' };
      if (value.notDispatched !== true) {
        this.contextId = contextId;
        return value;
      }
    }
    return { status: 'unsupported', notDispatched: true };
  }

  async start(options = { formation: 0, afterFree: 'stop' }) {
    if (!Number.isInteger(options.formation) || options.formation < 0 || options.formation > 8 ||
        !['stop', 'coins'].includes(options.afterFree)) throw Error('押镖配置无效');
    if (this.stopCount) throw Error('押镖正在停止，请稍后重试');
    if (this.active) return this.state();
    this.active = true;
    const epoch = ++this.epoch;
    this.token = randomBytes(12).toString('hex');
    this.contextId = undefined;
    this.options = options;
    this.phase = 'initial';
    this.taskId = 0;
    this.completed = 0;
    this.remaining = undefined;
    this.formationReady = options.formation === 0;
    this.summary = '正在查询押镖任务';
    this.deadline = this.clock.now() + TIMEOUT;
    try {
      const result = await this.call('start');
      if (!this.active || epoch !== this.epoch) return this.state();
      if (!['ok', 'pending'].includes(result.status)) {
        const error = Error(result.message || '押镖任务不可用，请刷新游戏');
        // No Flash callback handled the request. Transport failures remain ambiguous.
        error.notDispatched = result.notDispatched === true;
        throw error;
      }
      this.schedule();
      return this.state();
    } catch (error) {
      if (this.active && epoch === this.epoch) await this.stop('启动失败');
      throw error;
    }
  }

  async request(action, phase, summary, epoch, timeout = TIMEOUT) {
    this.phase = phase;
    if (phase === 'reward') this.rewardQuietSince = undefined;
    this.summary = summary;
    this.deadline = this.clock.now() + timeout;
    const result = await this.call(action);
    if (!this.active || epoch !== this.epoch) return;
    if (!['ok', 'pending'].includes(result.status)) {
      return this.stop(result.message || summary + '失败，已停止');
    }
    this.schedule();
  }

  finish(state, epoch) {
    if (state.village && state.walkable) return this.stop(COMPLETED);
    return this.request('home', 'home', '押镖已完成，正在返回木叶村', epoch);
  }

  navigate(task, epoch) {
    this.taskId = task.id;
    this.battleSeen = false;
    this.battleLoadingSince = undefined;
    this.position = '';
    this.stillSince = this.clock.now();
    return this.request('navigate', 'travel', '正在押送「' + task.name + '」', epoch, TRAVEL_TIMEOUT);
  }

  async tick() {
    if (!this.active) return;
    const epoch = this.epoch;
    try {
      const state = await this.call('state');
      if (!this.active || epoch !== this.epoch) return;
      if (state.status !== 'ok') return await this.stop(state.message || '押镖状态不可用，已停止');
      this.remaining = state.remaining;
      if (state.battle === 'other') return await this.stop('进入其他战斗，押镖已停止');
      if (state.battle === 'loading') {
        this.battleLoadingSince ??= this.clock.now();
        if (this.clock.now() - this.battleLoadingSince >= BATTLE_LOAD_TIMEOUT) {
          return await this.stop('无法识别战斗类型，押镖已停止');
        }
        return this.schedule();
      }
      this.battleLoadingSince = undefined;
      if (state.battle === 'escort') {
        if (!this.battleSeen) this.deadline = this.clock.now() + TRAVEL_TIMEOUT;
        this.battleSeen = true;
        this.summary = '押镖途中被劫，正在等待战斗结算';
      }
      if (this.clock.now() > this.deadline) return await this.stop(this.summary + '超时，已停止');
      if (state.battle === 'escort') return this.schedule();

      const current = state.tasks.find(task => task.id === this.taskId);
      const ongoing = state.tasks.find(task => task.state === RECEIVED || task.state === REWARDABLE);
      if (this.phase === 'home') {
        if (state.village && state.walkable) return await this.stop(COMPLETED);
        if (state.command === 'failed') return await this.stop('返回木叶村失败，已停止');
        return this.schedule();
      }
      if (this.phase === 'travel') {
        if (!current || (current.state !== RECEIVED && current.state !== REWARDABLE)) {
          if (this.battleSeen && state.walkable && (!current || current.state === FAILED)) {
            this.taskId = 0;
            return await this.request('list', 'afterBattle', '本趟押镖已结束，正在核对剩余次数', epoch);
          }
          if (this.battleSeen && !state.walkable) return this.schedule();
          return await this.stop('当前押镖任务已失败或不存在，已停止');
        }
        if (current.state === REWARDABLE) {
          return await this.request('reward', 'reward', '正在完成押镖并领取奖励', epoch);
        }
        if (this.battleSeen && state.walkable) {
          this.retried = false;
          return await this.navigate(current, epoch);
        }
        if (state.position !== this.position || !state.walkable) {
          this.position = state.position;
          this.stillSince = this.clock.now();
        }
        if (state.walkable && (state.command === 'failed' || this.clock.now() - this.stillSince >= STALL_TIMEOUT)) {
          if (this.retried) return await this.stop('押镖路线未继续推进，已停止');
          this.retried = true;
          return await this.navigate(current, epoch);
        }
        return this.schedule();
      }
      if (state.command === 'failed') return await this.stop(this.summary + '失败，已停止');
      if (state.command !== 'ok') return this.schedule();
      if (this.phase === 'enteringGuild' && (!state.inGuild || !state.walkable)) return this.schedule();
      if (this.phase === 'opening' && state.inGuild && !state.panelOpen) return this.schedule();
      if (this.phase === 'reward') {
        if (state.rewardDialogs) {
          this.rewardQuietSince = undefined;
          this.summary = '正在关闭押镖结算弹窗';
          return this.schedule();
        }
        this.rewardQuietSince ??= this.clock.now();
        if (this.clock.now() - this.rewardQuietSince < REWARD_QUIET_TIME) return this.schedule();
        this.completed++;
        this.taskId = 0;
        return await this.request('list', 'afterReward', '正在核对剩余押镖次数', epoch);
      }
      if (this.phase === 'afterReward' && ongoing?.state === REWARDABLE) {
        return await this.stop('游戏仍显示押镖奖励待领取，已停止以免重复提交');
      }
      if (this.phase === 'refresh' && state.refreshes >= this.refreshesBefore) return this.schedule();
      if (this.phase === 'formation') this.formationReady = true;
      if (this.phase === 'receive' && !ongoing) return this.schedule();
      if (!ongoing && !state.open) return this.completed ? await this.finish(state, epoch) : await this.stop(CLOSED);
      if (!ongoing && (state.remaining <= 0 || (state.free <= 0 && this.options.afterFree === 'stop'))) return await this.finish(state, epoch);
      if (!this.formationReady && (!ongoing || ongoing.state === RECEIVED)) {
        return await this.request('formation', 'formation', '正在切换押镖出战编队', epoch);
      }
      if (ongoing?.state === REWARDABLE) {
        this.taskId = ongoing.id;
        return await this.request('reward', 'reward', '正在领取已有押镖任务奖励', epoch);
      }
      if (ongoing) {
        this.retried = false;
        return await this.navigate(ongoing, epoch);
      }
      if (!state.inGuild) return await this.request('enterGuild', 'enteringGuild', '正在进入组织基地接镖', epoch);
      if (!state.panelOpen) return await this.request('openPanel', 'opening', '正在打开押镖面板', epoch, PANEL_TIMEOUT);

      const available = state.tasks.filter(task => task.state === AVAILABLE && task.level <= state.level);
      const freeSS = state.free > 0;
      const copper = grade => available.find(task => task.grade === grade && task.cost === 0 && task.money > 0);
      const preferred = freeSS ? available.find(task => task.grade === 5) : copper(4);
      if (!preferred && state.refreshes > 0) {
        this.refreshesBefore = state.refreshes;
        return await this.request('refresh', 'refresh', '正在免费刷新押镖任务', epoch);
      }
      const task = preferred || (!freeSS && copper(3));
      if (!task) return await this.stop(freeSS ? '免费刷新已用完，没有可接取的 SS 押镖' : '没有可接取的免费铜币押镖');
      this.taskId = task.id;
      return await this.request('receive', 'receive', '正在接取「' + task.name + '」', epoch);
    } catch (_) {
      if (this.active && epoch === this.epoch) await this.stop('押镖执行失败，已停止');
    }
  }

  async stop(reason) {
    if (!this.active) return this.state();
    return super.stop(reason);
  }
}

module.exports = { Escort, COMPLETED, CLOSED };
