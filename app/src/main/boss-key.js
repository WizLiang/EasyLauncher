'use strict';
class BossKey {
  constructor(shortcuts,windows,focused,beforeToggle=()=>{}) { this.shortcuts=shortcuts;this.windows=windows;this.focused=focused;this.beforeToggle=beforeToggle;this.binding='';this.hidden=new Map(); }
  bind(key) {
    if(key===this.binding)return;
    const accelerator=key.replace(/Arrow(Left|Right|Up|Down)/g,'$1');
    if(key&&!this.shortcuts.register(accelerator,()=>this.toggle()))throw new Error('老板键已被其他程序占用，请选择其他组合键');
    if(this.binding)this.shortcuts.unregister(this.binding.replace(/Arrow(Left|Right|Up|Down)/g,'$1'));
    this.binding=key;
  }
  toggle() {
    this.beforeToggle();
    if(this.hidden.size) {
      const previous=[...this.hidden.entries()];this.hidden.clear();let focus=null;
      for(const [win,state] of previous) {
        if(win.isDestroyed())continue;
        win.show();if(state.minimized)win.minimize();else if(state.focused)focus=win;
      }
      if(focus&&!focus.isDestroyed())focus.focus();
      return;
    }
    const focused=this.focused();
    for(const win of this.windows()) {
      if(win.isDestroyed()||!win.isVisible())continue;
      this.hidden.set(win,{minimized:win.isMinimized(),focused:win===focused});win.hide();
    }
  }
  destroy() { if(this.binding)this.shortcuts.unregister(this.binding.replace(/Arrow(Left|Right|Up|Down)/g,'$1'));this.binding='';this.hidden.clear(); }
}
module.exports=BossKey;
