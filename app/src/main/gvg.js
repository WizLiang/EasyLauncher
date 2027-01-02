'use strict';
const {randomBytes} = require('crypto');

const MAX_RETRIES=3;
const RETRY_MS=20000;
const CONFIRM_MS=10000;
const MIX_CONFIRM_MS=60000;
const views=new Map([
  ['matching',{route:'mix',message:'忍界大战混战匹配中，等待游戏配对'}],
  ['inside:mix',{route:'mix',message:'忍界大战混战战场已打开'}],
  ['qualifying',{route:'cross',message:'跨服忍战资格赛面板已打开，请确认参战状态'}],
  ['inside:cross',{route:'cross',message:'跨服战场已打开'}],
  ['inside:war',{route:'war',message:'忍界大战普通战场已打开'}]
]);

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
    const message=(kind==='cross'?'跨服忍战':'忍界大战')+(round==='visible'?'当前场次':'第 '+round+' 轮')+'已手动停止';
    this.currentRound=round;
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
    if(!this.stopped)this.timer=this.clock.setTimeout(()=>{this.timer=null;return this.tick();},ms);
  }
  holdRound(){
    if(this.priority?.pass)this.priority.pass.uncertain=true;
    this.priority?.finish('忍战','unknown');
  }
  finish(entry,reason) {
    this.attempt=null;
    this.lateEntry=null;
    const entered=reason==='inside'||reason==='matching'||reason==='qualifying';
    if(entered||reason==='full')this.priority?.finish('忍战',entered?'entered':'idle');
    else this.holdRound();
    const label=(entry.kind==='cross'?'跨服忍战':'忍界大战')+'第 '+entry.round+' 轮'+(entry.route==='mix'?'混战':'');
    if(reason==='qualifying'){
      entry.message=label+'资格赛面板已打开，请确认参战状态';
    }else if(reason==='matching'){
      // Matching occupies the scene, but is not confirmation of entering the battlefield.
      entry.message=label+'已开始匹配，本轮不重复进场';
    } else if(reason==='inside') {
      entry.message=label+'已进入';
    } else {
      if(reason==='uncertain')entry.unconfirmed=true;
      entry.message=label+(reason==='full'?'人满，退出本轮自动进场，请手动鼓舞。目前鼓舞未开发。':
        reason==='uncertain'?'匹配结果待核对，本轮不重复进场，请检查战场。':
        '进场失败，重试 '+MAX_RETRIES+' 次后仍未确认进场，已停止本轮尝试。请手动检查战场。');
      const tab=this.controller.contents;
      const id=tab&&!tab.isDestroyed()?tab.id:null;
      this.controller.log?.(Number.isInteger(id)?'游戏标签 '+id+'：'+entry.message:entry.message);
      this.notify?.({message:entry.message});
    }
    this.message=entry.message;
  }
  admission(entry,result){
    if(result==='full')this.finish(entry,'full');
    else if(result==='inside:'+entry.route)this.finish(entry,'inside');
    else if(result==='matching'&&entry.route==='mix')this.finish(entry,'matching');
    else if(result==='qualifying'&&entry.route==='cross')this.finish(entry,'qualifying');
    else return false;
    return true;
  }
  observeView({route,message}){
    const cross=route==='cross',kind=cross?'cross':'war',key=cross?'autoCross':'autoWar';
    // Only the active admission links this view to a round. The last poll
    // can belong to the previous round when the player opens a match.
    const owner=this.priority?.owner;
    const slot=owner?.label==='忍战'&&owner.key===key?owner.slot:kind+':visible';
    this.currentRound=slot.split(':')[1];
    const previous=this.history.get(slot);
    if(!previous?.stopped&&!previous?.unconfirmed){
      this.history.set(slot,{...previous,kind,round:this.currentRound,day:this.day,route,message});
    }
    this.priority?.observeEntry?.('忍战',key,slot);
    this.message=message;
  }
  async tick() {
    this.answered=false;
    const check=this.checking={};
    try { return await this.checkActivity(); }
    finally {
      if(this.checking===check){
        this.checking=null;
        this.checkCount=(this.checkCount||0)+1;
      }
    }
  }
  async checkActivity() {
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
      this.currentRound=null;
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
        const result=await call('result',entry.route,entry.id);
        if(!valid() || !current()){this.attempt=null;return;}
        if(this.admission(entry,result))return;
        const elapsed=this.clock.now()-entry.at;
        if(elapsed<(entry.route==='mix'?MIX_CONFIRM_MS:CONFIRM_MS)){delay=1000;return;}
        if(entry.route==='mix')return this.finish(entry,'uncertain');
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
      const view=views.get(result);
      if(view){
        const late=this.lateEntry;
        if(late && result==='inside:'+late.route && late.contextId===contextId && !late.message &&
           this.history.get(late.kind+':'+late.round)===late)return this.finish(late,'inside');
        this.observeView(view);
        return;
      }
      const ready=/^ready:(\d+):(wait-)?(war|mix|cross|none)$/.exec(result);
      if(!ready || !poll) {
        this.message=result==='busy'?'角色忙碌，暂停进入':result==='loading'?'等待忍战模块加载':'未确认忍战状态，稍后重试';
        return;
      }
      this.answered=true;
      const [,round,waiting,route]=ready;
      this.currentRound=round;
      if(this.lateEntry?.round!==round)this.lateEntry=null;
      for(const field of ['war','cross']){
        const observed=this.history.get(field+':visible');
        if(!observed)continue;
        this.history.delete(field+':visible');
        const slot=field+':'+round;
        // A visible panel supersedes an unanswered dispatch, but never a
        // manual stop or a request already flagged for verification.
        const prior=this.history.get(slot);
        if(!prior?.message&&!prior?.unconfirmed)this.history.set(slot,{...observed,round});
      }
      // A delayed entry for either battlefield must not race the other one.
      const uncertain=['war','cross'].map(k=>this.history.get(k+':'+round)).find(e=>e?.unconfirmed);
      if(uncertain){
        this.holdRound();
        this.message=uncertain.stopped?'本轮已手动停止，进场结果未确认，请检查战场':uncertain.message;
        return;
      }
      const kind=route==='mix'?'war':route;
      const chosen=kind==='cross'?'autoCross':'autoWar';
      // An explicit registration may become eligible later, but it never
      // authorizes another route. A generic closed response pins nothing.
      const selected=this.history.get('route:'+round);
      if(!selected&&route!=='none')this.history.set('route:'+round,{day:w.day,route});
      if(waiting||route==='none'||(w.mode!=='both'&&w.mode!==kind)||
         (this.priority?.pass&&this.priority.pass.key!==chosen)){
        this.priority?.finish('忍战','idle');
        this.message='当前不可进入';
        return;
      }
      // Changing eligibility or switching the enabled mode must not re-route
      // this round after an entry, a manual stop or a lost dispatch.
      const other=this.history.get((kind==='cross'?'war:':'cross:')+round);
      const key=kind+':'+round;
      const entry=this.history.get(key) || {kind,round,day:w.day,count:0};
      const previous=other?.message||entry.message;
      if(previous){
        this.priority?.finish('忍战','idle');
        this.message=previous;
        return;
      }
      if(selected&&selected.route!==route){
        if(other?.count||entry.count)this.holdRound();
        else this.priority?.finish('忍战','idle');
        this.message='本轮忍战资格发生变化，不改进其他战场';
        return;
      }
      // A replacement listener cannot prove whether the previous show() arrived.
      if(other?.count||(entry.count>0&&(entry.route!==route||route==='mix'))){
        this.holdRound();
        this.message='忍界大战本轮进场结果待核对，不重复进场';
        return;
      }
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
      const attempt={...entry,route,id,contextId,at:now,count:entry.count+1};
      this.lateEntry=null;
      this.history.set(key,attempt);
      this.attempt=attempt;
      const sent=await call('enter',route,id);
      if(!valid() || this.history.get(key)!==attempt){this.attempt=null;return;}
      if(this.admission(attempt,sent))return;
      if(['busy','blocked','expired','loading','closed'].includes(sent)){
        this.attempt=null;
        attempt.count--;
        this.priority?.finish('忍战','idle');
        this.message=sent==='loading'?'等待忍战模块加载':'等待重新检查资格';
        return;
      }
      this.message=route==='mix'?'忍界大战第 '+round+' 轮混战已请求匹配，等待确认':
        '第 '+round+' 轮'+(attempt.count===1?'已请求进场':'重试 '+(attempt.count-1)+'/'+MAX_RETRIES)+'，等待确认';
      delay=1000;
    } catch {
      this.request=null;
      if(this.attempt?.route==='mix'){
        const entry=this.attempt;
        if(!valid()||this.history.get('war:'+entry.round)!==entry){this.attempt=null;return;}
        if(this.clock.now()-entry.at>=MIX_CONFIRM_MS)return this.finish(entry,'uncertain');
        delay=1000;
        this.message='忍界大战混战匹配结果待确认';
        return;
      }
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
