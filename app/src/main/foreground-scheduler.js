'use strict';
const os = require('os');
const RETRY_DELAYS = [500, 1000, 2000, 4000, 8000];

class ForegroundScheduler {
  constructor(app, speed, activeGuest, log, priority = os) {
    this.app=app;this.speed=speed;this.activeGuest=activeGuest;this.priority=priority;
    this.changed=new Map();this.selected=null;this.stopped=false;this.busy=false;
    this.pending=null;this.revision=0;this.retryIndex=0;
  }
  plugins() {
    try{return new Map(this.app.getAppMetrics().filter(m=>m.pid>0 && m.pid!==process.pid && /^(ppapi plugin|pepper plugin)$/i.test(m.type)).map(m=>[m.pid,m.creationTime]));}catch(_){return new Map();}
  }
  restoreExcept(alive, keep=null) {
    for(const [pid,state] of this.changed)if(pid!==keep){
      try {if(alive.has(pid) && alive.get(pid)===state.created && this.priority.getPriority(pid)===state.applied)this.priority.setPriority(pid,state.original);}catch(_){}
      this.changed.delete(pid);
    }
  }
  schedule() {
    if(this.stopped)return;
    this.revision++;
    this.retryIndex=0;
    this.scheduleUpdate(120);
  }
  scheduleUpdate(delay) {
    clearTimeout(this.pending);
    this.pending=setTimeout(()=>{
      this.pending=null;
      this.update();
    },delay);
    this.pending.unref();
  }
  async update() {
    if(this.stopped || this.busy)return;
    clearTimeout(this.pending);
    this.pending=null;
    this.busy=true;
    const revision=this.revision;
    try {
      const selected=this.activeGuest();
      if(!Number.isInteger(selected) && !this.changed.size){this.selected=selected;return;}
      const alive=this.plugins();
      if(selected!==this.selected){this.selected=selected;this.restoreExcept(alive);}
      if(!Number.isInteger(selected))return;
      let pid;
      if(alive.size) {
        try {pid=await this.speed.identify(selected, new Set(alive.keys()));}
        catch(_) { /* The plugin or its frame may still be loading. */ }
      }
      if(this.stopped || revision!==this.revision || selected!==this.activeGuest())return;
      if(!alive.has(pid)){
        this.restoreExcept(alive);
        if(this.retryIndex<RETRY_DELAYS.length)this.scheduleUpdate(RETRY_DELAYS[this.retryIndex++]);
        return;
      }
      this.restoreExcept(alive,pid);
      if(this.changed.has(pid) && this.changed.get(pid).created!==alive.get(pid))this.changed.delete(pid);
      const current=this.priority.getPriority(pid),desired=os.constants.priority.PRIORITY_ABOVE_NORMAL;
      // Never lower a priority the user explicitly raised. Never request HIGH or REALTIME.
      if(current<=desired)return;
      this.priority.setPriority(pid,desired);
      if(!this.changed.has(pid))this.changed.set(pid,{original:current,applied:desired,created:alive.get(pid)});
    }catch(_){
      // Scheduling is best effort; leave priorities unchanged without logging.
    }finally{
      this.busy=false;
      if(!this.stopped && revision!==this.revision && !this.pending)this.scheduleUpdate(120);
    }
  }
  stop() {
    this.stopped=true;clearTimeout(this.pending);this.pending=null;
    if(this.changed.size)this.restoreExcept(this.plugins());
  }
}
module.exports=ForegroundScheduler;
