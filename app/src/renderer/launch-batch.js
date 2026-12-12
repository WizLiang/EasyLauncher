'use strict';
window.createLaunchBatch = function({lookup,open,loading,render,clock=window}){
  let job;
  function show(){
    const {index,items,opened,paused}=job;
    render({remaining:items.length-index,opened,skipped:index-opened,paused});
  }
  function schedule(ms){
    clock.clearTimeout(job.timer);
    job.timer=clock.setTimeout(step,ms);
  }
  async function step(){
    const run=job;
    if(!run || run.paused || run.busy)return;
    const wait=run.next-clock.Date.now();
    if(wait>0)return schedule(wait);
    if(loading()>=run.limit)return schedule(400);
    run.busy=true;
    const item=run.items[run.index];
    let card;
    try{card=await lookup(item.id,run.group);}catch{card=null;}
    if(run!==job)return;
    run.busy=false;
    if(run.paused)return;
    if(loading()>=run.limit)return schedule(400);
    let opened=false;
    if(card && !card.pending && card.qq===item.qq && card.zoneId===item.zoneId)opened=!!open(card);
    run.index++;
    if(opened){run.opened++;run.next=clock.Date.now()+run.interval;}
    show();
    if(run.index===run.items.length)job=null;
    else schedule(opened?run.interval:0);
  }
  return {
    start(items,group,interval,limit){
      if(job || !items.length)return;
      job={items,group,interval,limit,opened:0,index:0,next:0,paused:false};
      show();step();
    },
    pause(){if(job){job.paused=!job.paused;show();if(!job.paused)step();}},
    cancel(){if(job)clock.clearTimeout(job.timer);job=null;render(null);}
  };
};
