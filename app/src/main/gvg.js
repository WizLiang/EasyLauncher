'use strict';
const {randomBytes} = require('crypto');

const {supportWindow,cheer}=require('./war-support');
const MAX_RETRIES=3;
const RETRY_MS=20000;
const CONFIRM_MS=10000;

function callGvg(action,id,mode) {
  const movies = [...document.querySelectorAll('object,embed')].filter(m=>typeof m.easyGvg==='function');
  return movies.length===1 ? movies[0].easyGvg(action,id,mode) : 'unavailable';
}

function windowAt(now,mode='war') {
  const day = Math.floor((now+28800000)/86400000);
  const start = day*86400000+11*3600000;
  const weekday=new Date(now+28800000).getUTCDay();
  // Cross-server opens at 19:00 Beijing time, ordinary war at 19:30.
  const warOpen=(weekday===3||weekday===6) && now>=start+30*60000;
  return {day,mode:warOpen?mode:'cross',active:(warOpen||mode!=='war')&&now>=start && now<start+14400000};
}

class Gvg {
  constructor(controller,mode,clock={now:Date.now,setTimeout,clearTimeout},history=new Map(),notify,bossBusy) {
    this.controller=controller;
    this.mode=mode;
    this.clock=clock;
    this.message='等待角色就绪';
    this.history=history;
    this.notify=notify;
    this.bossBusy=bossBusy;
    this.schedule(3000);
  }
  skipRound(key,day=this.day,pending=false) {
    const [kind,round]=key.split(':');
    // Stopping the listener cannot retract a Flash command already in flight.
    const previous=this.history.get(key);
    const unconfirmed=pending||!!(previous&&previous.day===day&&(previous.unconfirmed||(!previous.message&&previous.count>0)));
    const message=(kind==='cross'?'跨服忍战':'忍界大战')+'第 '+round+' 轮已手动停止';
    this.history.set(key,{kind,round,day,message,stopped:true,unconfirmed});
    this.attempt=null;
    this.lateEntry=null;
    this.message=message;
    return unconfirmed;
  }
  stop() {
    this.priority?.finish('忍战','cancelled');
    this.stopped=true;
    this.clock.clearTimeout(this.timer);
  }
  schedule(ms) {
    if(!this.stopped)this.timer=this.clock.setTimeout(()=>this.tick(),ms);
  }
  finish(entry,reason) {
    this.attempt=null;
    this.lateEntry=null;
    this.priority?.finish('忍战',reason==='inside'?'entered':reason==='full'?'idle':'unknown');
    const label=(entry.kind==='cross'?'跨服忍战':'忍界大战')+'第 '+entry.round+' 轮';
    if(reason==='full'&&entry.kind==='war'){
      if(this.fullAction==='retry'){
        // Capacity is confirmed, so this is not an ambiguous admission.
        entry.count=0;
        this.message=label+'人满，约 20 秒后重新检查空位';
        return;
      }
      if(this.fullAction==='inspire'&&(entry.support=supportWindow(entry.at))){
        this.message=entry.message=label+'人满，等待开战后助威';
        return;
      }
    }
    if(reason==='inside') {
      entry.message=label+'已进入';
    } else {
      entry.message=label+(reason==='full'?'人满，退出本轮自动进场，请手动鼓舞。':
        '进场失败，重试 '+MAX_RETRIES+' 次后仍未确认进场，已停止本轮尝试。请手动检查战场。');
      this.controller.log?.(entry.message);
      this.notify?.({message:entry.message});
    }
    this.message=entry.message;
  }
  async tick() {
    const c=this.controller, w=windowAt(this.clock.now(),this.mode);
    if(this.stopped)return;
    if(!w.active || !c.hasAuthenticatedPlayer() || c.readyContexts.size!==1) {
      this.request=null;
      this.message=w.active?'等待角色就绪':this.mode==='war'?'等待周三、周六北京时间 19:30':'等待北京时间 19:00';
      this.schedule(w.active?10000:30000);
      return;
    }
    if(this.bossBusy?.()){
      this.request=null;
      this.message='通灵兽或九尾活动进行中，暂停忍战';
      this.schedule(5000);
      return;
    }
    const [contextId]=c.readyContexts;
    const valid=()=>{
      const current=windowAt(this.clock.now(),this.mode);
      return !this.stopped && !this.bossBusy?.() && current.active && current.day===w.day && c.hasAuthenticatedPlayer() &&
        c.readyContexts.size===1 && c.readyContexts.has(contextId);
    };
    if(this.day!==w.day) {
      this.day=w.day;
      this.lateEntry=null;
      for(const [key,entry] of this.history)if(entry.day!==w.day)this.history.delete(key);
      this.attempt=null;
      this.request=null;
    }
    const now=this.clock.now();
    const poll=this.request?.contextId===contextId && this.request.mode===w.mode && now-this.request.at<9000;
    if(!poll && !this.attempt)this.request={contextId,mode:w.mode,at:now,id:randomBytes(12).toString('hex')};
    const call=async(action,mode,id)=>{
      const args=[action,id,mode].map(v=>JSON.stringify(v)).join(',');
      const response=await c.api.sendCommand('Runtime.evaluate',{
        contextId,returnByValue:true,expression:'('+callGvg.toString()+')('+args+')'
      });
      return response?.result?.value;
    };
    let delay=RETRY_MS;
    try {
      if(this.attempt) {
        const entry=this.attempt;
        this.request=null;
        const current=()=>this.history.get(entry.kind+':'+entry.round)===entry && !entry.message;
        if(entry.contextId!==contextId || !current()){this.attempt=null;return;}
        const result=await call('result',entry.kind,entry.id);
        if(!valid() || !current()){this.attempt=null;return;}
        if(result==='full')return this.finish(entry,'full');
        if(result==='inside:'+entry.kind)return this.finish(entry,'inside');
        const elapsed=this.clock.now()-entry.at;
        if(elapsed<CONFIRM_MS){delay=1000;return;}
        this.attempt=null;
        if(entry.count>MAX_RETRIES)return this.finish(entry,'failed');
        // The view may open after result polling has timed out.
        this.lateEntry=entry;
        this.message='未确认进场，等待重新检查资格';
        delay=Math.max(0,RETRY_MS-elapsed);
        return;
      }
      const {id}=this.request;
      const result=await call(poll?'poll':'query',w.mode,id);
      if(!valid()){this.request=null;return;}
      // Do not discard confirmation of an already dispatched entry.
      if(windowAt(this.clock.now(),this.mode).mode!==w.mode){
        this.request=null;delay=0;return;
      }
      if(result==='pending' && this.clock.now()-now<9000) {
        this.message='正在查询忍战资格';
        delay=1000;
        return;
      }
      this.request=null;
      if(result==='inside:cross'||result==='inside:war') {
        this.priority?.finish('忍战','entered');
        const kind=result.slice(7);
        for(const item of this.history.values()){
          if(item.kind===kind&&item.support&&!item.supportStarted){
            delete item.support;
            item.message='战场已打开，本轮不再助威';
          }
        }
        const late=this.lateEntry;
        if(late?.kind===kind && late.contextId===contextId && !late.message &&
           this.history.get(kind+':'+late.round)===late)return this.finish(late,'inside');
        this.message=kind==='cross'?'跨服战场已打开':'普通战场已打开';
        return;
      }
      const ready=/^ready:(\d+):([01])([01])$/.exec(result);
      if(!ready || !poll) {
        this.message=result==='busy'?'角色忙碌，暂停进入':result==='loading'?'等待忍战模块加载':'未确认忍战状态，稍后重试';
        return;
      }
      const [,round,war,cross]=ready;
      if(this.lateEntry?.round!==round)this.lateEntry=null;
      // A delayed entry for either battlefield must not race the other one.
      if(['war','cross'].some(kind=>this.history.get(kind+':'+round)?.unconfirmed)){
        this.priority?.finish('忍战','unknown');
        this.message='本轮已手动停止，进场结果未确认，请检查战场';
        return;
      }
      const order=this.priority?.order||['autoCross','autoWar'];
      const candidates=order.filter(k=>(k==='autoCross'&&w.mode!=='war'&&cross==='1')||
        (k==='autoWar'&&w.mode!=='cross'&&war==='1'));
      // A manual skip only covers the selected event. Never retry an ambiguous
      // dispatch or a confirmed admission through the other battlefield.
      const chosen=candidates.find(k=>!this.history.get((k==='autoCross'?'cross:':'war:')+round)?.stopped)||candidates[0];
      const kind=chosen==='autoCross'?'cross':chosen==='autoWar'?'war':null;
      const key=kind+':'+round;
      const full=this.history.get('war:'+round);
      if((!kind||kind==='war')&&w.mode!=='cross'&&full?.support&&!full.supportStarted&&
          full.contextId===contextId&&this.fullAction==='inspire'&&this.clock.now()>=full.support.opens){
        if(this.clock.now()<full.support.end){
          await cheer(this,full,valid);
          delay=3000;
          return;
        }
        full.message='本轮助威时间已过';
        delete full.support;
      }
      if(!kind){this.priority?.finish('忍战','idle');this.message='当前不可进入';return;}
      const entry=this.history.get(key) || {kind,round,day:w.day,count:0};
      if(entry.message){this.priority?.finish('忍战','idle');this.message=entry.message;return;}
      if(entry.at!==undefined && now-entry.at<RETRY_MS){
        this.priority?.finish('忍战','idle');
        delay=RETRY_MS-(now-entry.at);
        return;
      }
      if(this.priority&&!this.priority.claim('忍战',valid,chosen,key)){
        this.message='等待当前任务收尾，重新确认忍战资格';
        delay=3000;
        return;
      }
      if(entry.count>MAX_RETRIES)return this.finish(entry,'failed');
      // Reserve before dispatch so a lost response or another tab cannot cause an extra entry.
      const attempt={...entry,id,contextId,at:now,count:entry.count+1};
      this.lateEntry=null;
      this.history.set(key,attempt);
      this.attempt=attempt;
      const sent=await call('enter',kind,id);
      if(!valid() || this.history.get(key)!==attempt){this.attempt=null;return;}
      if(sent==='full')return this.finish(attempt,'full');
      if(sent==='inside:'+kind)return this.finish(attempt,'inside');
      if(['busy','blocked','expired','loading','closed'].includes(sent)){
        this.attempt=null;
        attempt.count--;
        this.priority?.finish('忍战','idle');
        this.message=sent==='loading'?'等待忍战模块加载':'等待重新检查资格';
        return;
      }
      this.message='第 '+round+' 轮'+(attempt.count===1?'已请求进场':'重试 '+(attempt.count-1)+'/'+MAX_RETRIES)+'，等待确认';
      delay=1000;
    } catch {
      this.request=null;
      if(this.attempt && this.clock.now()-this.attempt.at>=CONFIRM_MS){
        const entry=this.attempt;
        this.attempt=null;
        if(valid() && this.history.get(entry.kind+':'+entry.round)===entry && entry.count>MAX_RETRIES)
          return this.finish(entry,'failed');
      }
      this.message='忍战查询失败，稍后重试';
    } finally { this.schedule(delay); }
  }
}
module.exports={Gvg,windowAt};
