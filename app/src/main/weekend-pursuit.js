'use strict';
const { Wanted } = require('./wanted');

const CLOSED = '周末追击任务未开放，已跳过';
const COMPLETED = '周末追击任务次数已用完，已返回木叶村';
const ALREADY_HOME = '周末追击任务次数已用完，已在木叶村南';
const HOME_SCENE = 2015002;

function atHome(state) {
  return state.scene === HOME_SCENE && !state.busy && !state.moving && state.walkable;
}

class WeekendPursuit extends Wanted {
  constructor(...args) {
    super(...args);
    this.label = '周末追击任务';
  }

  call(action, data) {
    return super.call(action, { ...data, practice: true });
  }

  async tick() {
    if (!this.active) return;
    const epoch = this.epoch;
    try {
      const state = await this.call('state');
      if (!this.active || epoch !== this.epoch) return;
      if (state.activity === 'closed') return this.stop(CLOSED);
      if (this.phase === 'initial' && state.activity === 'error') {
        // Some servers return no usable activity info during the workweek.
        const day = new Date(this.clock.now() + 8 * 3600000).getUTCDay();
        if (day >= 1 && day <= 5) return this.stop(CLOSED);
      }
      if (this.clock.now() > this.deadline) {
        if (this.phase === 'travel') {
          this.log('追击定位超时（地图 ' + state.scene + '，坐标 ' + state.x + ',' + state.y +
            '，任务 ' + this.taskId + '，忍者 ' + (state.targetNpc || '未定位') +
            '，命令 ' + state.command + '，目标 ' + (state.targetStatus || '未定位') + '，可移动 ' + Boolean(state.walkable) +
            (state.roofBlocker ? '，' + state.roofBlocker : '') + '）');
        }
        return this.stop(this.summary + '超时，已停止');
      }
      if (state.status === 'loading' || state.activity === 'pending') return this.schedule();
      if (state.status !== 'ok' || state.activity === 'error') {
        return this.stop(state.message || '读取周末追击任务状态失败，已停止');
      }
      if (state.activity !== 'open' || !Number.isInteger(state.remaining) || state.remaining < 0 || !Array.isArray(state.tasks)) {
        return this.stop('周末追击任务数据无效，已停止');
      }
      const roofReady = this.phase === 'travel' && state.targetStatus === 'roof-ready' && state.walkable;
      if (state.failed || state.blockedReason || (state.command === 'failed' && !roofReady)) {
        return this.stop(state.failed || state.blockedReason || this.summary + '失败，已停止');
      }
      this.remaining = state.remaining;
      if (this.phase === 'finishHome') {
        return atHome(state) ? this.stop(COMPLETED) : this.schedule();
      }
      if (this.phase === 'travel' && state.engaged && !this.battleSeen) {
        this.battleSeen = true;
        this.deadline = this.clock.now() + 15 * 60000;
      }
      if (state.busy || (state.command === 'pending' && !roofReady) || (state.uiBusy && this.phase !== 'travel')) return this.schedule();

      const current = state.tasks.find(task => task.id === this.taskId);
      switch (this.phase) {
        case 'formation':
          this.formationReady = true;
          break;
        case 'receiving':
          if (!current || !['active', 'reward'].includes(current.state)) return this.schedule();
          break;
        case 'travel':
          if (current?.state === 'reward') break;
          if (!current || current.state === 'failed') return this.stop('当前追击任务已失效，已停止');
          if (roofReady) return await this.contactRoof(epoch);
          if (state.targetStatus === 'approach' && state.walkable) {
            return this.request('navigate', 'travel', '已找到目标，正在靠近并挑战', epoch);
          }
          if (['location', 'on-map'].includes(state.targetStatus)) {
            return this.searchOnMap(state, epoch);
          }
          if (state.command === 'waiting' && state.targetStatus === 'ready') return this.travel(epoch);
          return this.schedule();
        case 'rewarding':
          if (current?.state === 'reward') return this.schedule();
          if (current && !['available', 'other'].includes(current.state)) {
            return this.stop('无法确认追击奖励领取结果，已停止');
          }
          this.completed++;
          this.taskId = 0;
          return this.request('refresh', 'scan', '正在核对剩余追击次数', epoch);
      }

      const reward = state.tasks.find(task => task.state === 'reward');
      if (reward) {
        this.taskId = reward.id;
        return this.request('reward', 'rewarding', '正在领取追击任务奖励', epoch);
      }
      const active = state.tasks.find(task => task.state === 'active');
      if (!active && state.remaining === 0) {
        if (atHome(state)) return this.stop(ALREADY_HOME);
        if (state.scene === HOME_SCENE) return this.schedule();
        return this.request('home', 'finishHome', '正在返回木叶村', epoch);
      }
      if (state.tasks.some(task => task.state === 'failed')) return this.stop('有失败的追击任务，请手动处理后重试');
      if (!this.formationReady) return this.request('formation', 'formation', '正在切换追击编队', epoch);
      if (active) {
        this.taskId = active.id;
        return this.travel(epoch);
      }
      const available = state.tasks.find(task => task.state === 'available' && !task.cost && task.level <= state.level);
      if (!available) return this.stop('未找到可领取的追击任务，已停止');
      this.taskId = available.id;
      return this.request('receive', 'receiving', '正在接受追击任务', epoch);
    } catch (error) {
      if (this.active && epoch === this.epoch) return this.stop(error.message || '周末追击任务执行失败，已停止');
    }
  }

  travel(epoch) {
    this.battleSeen = false;
    this.mapSearch = 'initial';
    return this.request('navigate', 'travel', '正在寻找并挑战追击忍者', epoch, 5 * 60000);
  }

  async contactRoof(epoch) {
    const result = await this.call('contactPracticeRoof');
    if (!this.active || epoch !== this.epoch) return;
    if (result.status === 'waiting') return this.schedule();
    if (result.status !== 'ok') return this.stop(result.message || '楼顶鸣人交互失败，已停止');
    this.summary = '已到楼顶，正在等待鸣人挑战';
    this.deadline = this.clock.now() + 30000;
    this.schedule();
  }

  searchOnMap(state, epoch) {
    if (state.targetStatus === 'location' && ['initial', 'queried'].includes(this.mapSearch)) {
      if (!state.walkable) {
        if (this.mapSearch === 'initial') this.summary = '已到目标地图，正在等待角色可移动';
        return this.schedule();
      }
      this.mapSearch = 'walking';
      return this.request('walkPractice', 'travel', '正在前往追击忍者的配置位置', epoch);
    }
    if (this.mapSearch === 'initial' || this.mapSearch === 'walking') {
      this.mapSearch = this.mapSearch === 'initial' ? 'queried' : 'last-query';
      return this.request('searchPractice', 'travel', '已到目标地图，正在查询追击忍者', epoch, 15000);
    }
    this.schedule();
  }
}

module.exports = { WeekendPursuit, CLOSED, COMPLETED, ALREADY_HOME };
