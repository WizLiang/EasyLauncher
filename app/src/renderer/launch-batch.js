'use strict';
window.createLaunchBatch = function({lookup,open,loading,render,clock=window}){
  let job,requesting=false;
  function show(){
    const {index,items,opened,paused}=job;
    render({remaining:items.length-index,opened,skipped:index-opened,paused,pending:job.pending,failed:job.failed,blocked:job.blocked});
  }
  function schedule(ms){
    clock.clearTimeout(job.timer);
    job.timer=clock.setTimeout(step,ms);
  }
  function waiting(run){
    if(loading()<run.limit){run.since=null;return false;}
    const now=clock.Date.now();
    if(run.since==null)run.since=now;
    if(now-run.since>=30000){
      run.blocked=true;run.paused=true;show();
    }else schedule(400);
    return true;
  }
  async function step(){
    const run=job;
    if(!run || run.paused || run.busy)return;
    const wait=run.next-clock.Date.now();
    if(wait>0)return schedule(wait);
    if(waiting(run))return;
    run.busy=true;
    const item=run.items[run.index];
    let card;
    try{card=await lookup(item.id,run.group);}
    catch{
      if(job===run){run.busy=false;run.failed=true;run.paused=true;show();}
      return;
    }
    if(run!==job)return;
    run.busy=false;
    if(run.paused)return;
    if(waiting(run))return;
    let opened=false;
    if(card && !card.pending && card.qq===item.qq && card.zoneId===item.zoneId)opened=!!open(card);
    if(card?.pending && card.qq===item.qq && card.zoneId===item.zoneId)run.pending++;
    run.index++;
    if(opened){run.opened++;run.next=clock.Date.now()+run.interval;}
    show();
    if(run.index===run.items.length)job=null;
    else schedule(opened?run.interval:0);
  }
  return {
    async request(group,read){
      if(job || requesting)throw Error('还有启动批次未结束，请先完成或取消');
      const ticket={};requesting=ticket;
      try{
        const [items,interval,limit]=await read();
        if(requesting===ticket)this.start(items,group,interval,limit);
      }catch(error){if(requesting===ticket)throw error;}
      finally{if(requesting===ticket)requesting=false;}
    },
    start(items,group,interval,limit){
      if(job)throw Error('还有启动批次未结束，请先完成或取消');
      if(!items.length)throw Error('当前分组没有可启动的角色');
      job={items,group,interval,limit,pending:0,opened:0,index:0,next:0,paused:false};
      show();step();
    },
    pause(){if(job){job.paused=!job.paused;job.failed=false;job.blocked=false;job.since=null;show();if(!job.paused)step();}},
    cancel(){requesting=false;if(job)clock.clearTimeout(job.timer);job=null;render(null);}
  };
};
