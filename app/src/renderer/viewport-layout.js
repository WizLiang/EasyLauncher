'use strict';
(function(root) {
  const widths = Object.freeze(['auto',1920,1600]);
  const toolbarHeight = 38;
  function target(width,height,renderWidth='auto') {
    const w=Math.max(1,Number(width)||1), h=Math.max(1,Number(height)||1);
    if(renderWidth==='auto'||!widths.includes(renderWidth))return {width:Math.round(w),height:Math.round(h),zoom:1,hostWidth:w,hostHeight:h,limit:null,adaptive:true};
    const limit=renderWidth;
    const raw=Math.max(w/limit,h/(limit*9/16));
    const zoom=Math.max(1,raw);
    return {width:Math.round(w/zoom),height:Math.round(h/zoom),zoom,hostWidth:w,hostHeight:h,limit};
  }
  function chrome(easyPlusPlusMode=false,fullscreen=false) {
    if(fullscreen)return {left:0,top:0,right:0,bottom:0};
    return easyPlusPlusMode?{left:1,top:69,right:1,bottom:1}:{left:0,top:toolbarHeight,right:0,bottom:0};
  }
  function windowBounds(bounds,edge,previous=bounds) {
    const vertical=edge==='top'||edge==='bottom';
    const width=Math.max(640,vertical?Math.round((bounds.height-toolbarHeight)*16/9):Math.round(bounds.width));
    const height=Math.round(width*9/16)+toolbarHeight;
    return {x:edge.includes('left')?previous.x+previous.width-width:bounds.x,
      y:edge.includes('top')?previous.y+previous.height-height:bounds.y,width,height};
  }
  const api={widths,target,windowBounds,chrome};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EasyViewport=api;
})(typeof window==='undefined'?globalThis:window);
