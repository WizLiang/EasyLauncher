'use strict';
window.createResourceMonitor = function({visible,sample,name,render}){
  let timer,pending=false,generation=0;
  async function poll(){
    if(pending || !visible())return;
    pending=true;
    const token=generation;
    try {
      const rows=await sample();
      if(token!==generation || !visible())return;
      render(rows.map(({ids,cpu,kb})=>{
        const title=ids.length?ids.map(id=>name(id)||'加载中').join(' / '):'插件合计';
        return title+' · CPU '+(cpu===null?'—':cpu.toFixed(1)+'%')+' · '+(kb===null?'—':Math.round(kb/1024)+' MiB');
      }).join('\n')||'暂无数据');
    } catch {
      if(token===generation && visible())render('暂时无法读取进程信息');
    } finally {
      pending=false;
      if(visible())timer=setTimeout(poll,2500);
    }
  }
  return function refresh(){
    generation++;
    clearTimeout(timer);
    if(visible())poll();
  };
};
