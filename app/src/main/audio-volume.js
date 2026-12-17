'use strict';
const { spawn } = require('child_process');

class AudioVolume {
  constructor(executable, volume, log) {
    Object.assign(this, { executable, volume, log });
  }

  start() {
    if (!this.executable || this.child) return;
    const child = spawn(this.executable, [String(process.pid), String(this.volume)], {
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    this.child = child;
    child.stdin.on('error', () => { /* The worker may have exited during shutdown. */ });
    child.once('error', error => this.log('游戏音量服务无法启动：' + error.message));
    child.once('close', (code) => {
      if (this.child !== child) return;
      this.child = null;
      if (code !== null && code !== 0) this.log('游戏音量服务已退出：' + code);
    });
  }

  setVolume(volume) {
    if (this.volume === volume) return;
    this.volume = volume;
    if (this.child?.stdin.writable) this.child.stdin.write('SET ' + volume + '\n');
    else this.start();
  }

  stop() {
    const child = this.child;
    this.child = null;
    child?.stdin.end();
  }
}

module.exports = { AudioVolume };
