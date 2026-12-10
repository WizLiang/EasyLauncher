'use strict';
function renderDensity(zoom, selectedDensity = 'auto') {
  const rasterZoom = selectedDensity === 'auto' ? Math.max(1, Math.round(zoom * 8) / 8) : selectedDensity;
  return {rasterZoom,deviceScaleFactor:rasterZoom/zoom};
}
// Align raster density separately from continuous layout zoom. Never shrink the logical viewport.
class GameRenderScale {
  constructor(contents,log,adaptive=false,selectedDensity='auto') {
    this.contents=contents;this.api=contents.debugger;this.stopped=false;this.pending=null;this.dirty=false;
    this.zoom=contents.getZoomFactor();
    this.adaptive=adaptive;
    this.selectedDensity=selectedDensity;
    this.apply=()=>{
      if(this.stopped||contents.isDestroyed())return Promise.resolve();
      if(this.pending){this.dirty=true;return this.pending;}
      this.dirty=false;const density=renderDensity(this.zoom,this.selectedDensity),useSystemDpi=this.adaptive&&this.selectedDensity==='auto';
      this.pending=Promise.resolve().then(()=>useSystemDpi?this.api.sendCommand('Emulation.clearDeviceMetricsOverride'):this.api.sendCommand('Emulation.setDeviceMetricsOverride',{width:0,height:0,deviceScaleFactor:density.deviceScaleFactor,mobile:false,dontSetVisibleSize:true}))
        .catch(()=>{if(!this.stopped)log('游戏渲染密度设置失败，保留原始 DPI');}).finally(()=>{this.pending=null;if(this.dirty&&!this.stopped)this.apply();});
      return this.pending;
    };
    contents.on('did-finish-load',this.apply);contents.once('destroyed',()=>{this.stopped=true;contents.removeListener('did-finish-load',this.apply);});
    this.apply();
  }
  setZoom(zoom){if(Number.isFinite(zoom)&&zoom>=1&&zoom<=16&&zoom!==this.zoom){this.zoom=zoom;this.apply();}}
  setAdaptive(value){if(this.adaptive!==value){this.adaptive=value;this.apply();}}
  setDensity(value){if(this.selectedDensity!==value){this.selectedDensity=value;this.apply();}}
}
module.exports={GameRenderScale,renderDensity};
