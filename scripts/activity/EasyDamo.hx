import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.events.Event;
import flash.events.MouseEvent;
import flash.system.ApplicationDomain;
import flash.geom.Point;

// Only watch the current game after a user start. No polling of the display tree.
@:keep class EasyDamo {
 static var game:DisplayObjectContainer;
 static var last:DisplayObject;
 static var deadline:Int;
 static var tutorial:Bool;
 static var started:Bool;
 static var tracked:DisplayObject;
 static var previousX:Float;
 static var step:Float;
 static var lead:Float;
 static var contacts:Array<Float>;
 static var pending:DisplayObject;
 static var launchX:Float;
 static var launchStep:Float;
 static var launchWidth:Float;
 static var misses:Int;
 static var lastStrike:Int;
 static var strikes:Int;
 static var nativeLoop:Bool;
 static var guideAt:Int;
 static var hint:flash.text.TextField;
 static var anchor:DisplayObject;

 static function __init__() {
  try {
   var domain=ApplicationDomain.currentDomain;
   var key="com.tencent.morefun.naruto.plugin.ui.layer.LayerManager";
   if(domain.hasDefinition(key)) {
    var layer:Dynamic=domain.getDefinition(key);
    var stage:flash.display.Stage=layer.singleton.stage;
    if(stage!=null) {
     stage.addEventListener(MouseEvent.MOUSE_OVER,preview,true);
     stage.addEventListener(MouseEvent.CLICK,click,true);
    }
   }
  } catch(_:Dynamic) {}
 }

 static function startButton(e:MouseEvent):DisplayObject {
  var node:DisplayObject=untyped __as__(e.target,DisplayObject);
  while(node!=null && node.name!="btn_start") node=node.parent;
  if(node==null || !node.visible || node.parent==null || game!=null) return null;
  var v=node.parent;
  if(v.getChildByName("mc_progressBar")==null || v.getChildByName("mc_frist")==null ||
     v.getChildByName("container_cylinder")==null || v.getChildByName("mc_mouse")==null) return null;
  return node;
 }

 static function hideHint(?e:Event) {
  if(anchor!=null) {
   anchor.removeEventListener(MouseEvent.ROLL_OUT,hideHint);
   anchor.removeEventListener(Event.REMOVED_FROM_STAGE,hideHint);
   anchor=null;
  }
  var old=hint;
  hint=null;
  if(old!=null && old.parent!=null) old.parent.removeChild(old);
 }

 static function preview(e:MouseEvent) {
  var node=startButton(e);
  if(node==null || node==anchor) return;
  try {
   hideHint();
   var panel=node.parent;
   var rect=node.getBounds(panel);
   hint=new flash.text.TextField();
   hint.mouseEnabled=false;
   hint.selectable=false;
   hint.autoSize=flash.text.TextFieldAutoSize.LEFT;
   hint.background=true;
   hint.backgroundColor=0x202633;
   hint.defaultTextFormat=new flash.text.TextFormat("_sans",14,0xffffff);
   hint.text="  点击一次「开始游戏」  \n  自动敲击期间请勿点击鼠标  ";
   hint.x=rect.x+(rect.width-hint.width)/2;
   hint.y=rect.y-hint.height-6;
   anchor=node;
   node.addEventListener(MouseEvent.ROLL_OUT,hideHint);
   node.addEventListener(Event.REMOVED_FROM_STAGE,hideHint);
   panel.addChild(hint);
  } catch(_:Dynamic) { hideHint(); }
 }

 static function click(e:MouseEvent) {
  var node=startButton(e);
  if(node==null) return;
  hideHint();
  var v=node.parent;
  game=v;
  guideAt=flash.Lib.getTimer()+400;
  lastStrike=-800;
  strikes=0;
  nativeLoop=false;
  deadline=flash.Lib.getTimer()+15000;
  tutorial=false;
  started=false;
  lead=2;
  contacts=[];
  misses=0;
  launchWidth=0;
  game.addEventListener(Event.REMOVED_FROM_STAGE,stop);
  game.addEventListener(Event.ENTER_FRAME,frame,false,-10);
 }

 static function stop(?e:Event) {
  if(game==null) return;
  if(pending!=null) pending.removeEventListener("HIT",landed);
  pending=null;
  tracked=null;
  game.removeEventListener(Event.ENTER_FRAME,frame);
  game.removeEventListener(Event.REMOVED_FROM_STAGE,stop);
  last=null;
  game=null;
 }

 // Observe the animation's actual contact, before the game removes the dot.
 // Measure travel in frames so the next shot follows changes in playback speed.
 static function landed(e:Event) {
  if(pending==null) return;
  pending.removeEventListener("HIT",landed);
  pending=null;
  if(last==null || last.parent==null || launchStep<=0) return;
  var frames=(last.x-launchX)/launchStep;
  lead=estimateLead(contacts,frames,lead);
 }

 // A view that supplies live activity state owns the strike for this round.
 // Never run the display-list predictor in parallel with a game-loop hit.
 public static function onActivityClose(view:DisplayObjectContainer) {
  if(game!=null && game==view) stop();
 }

 public static function onActivityFrame(view:DisplayObjectContainer,active:Bool,over:Bool,
     hits:Int,parts:Dynamic,progress:Dynamic,hit:Dynamic) {
  if(game==null || game!=view) return;
  if(over || hits>=6 || strikes>=6) return stop();
  if(view.stage==null) return stop();
  if(!active) return;
  if(parts==null || progress==null || hit==null) return;
  try {
   var now=flash.Lib.getTimer();
   if(now>deadline) return stop();
   if(parts.length>16) return;
   var parent:DisplayObject=view;
   while(parent!=null) {
    if(!parent.visible || parent.alpha<=0) return stop();
    parent=parent.parent;
   }
   var start=view.getChildByName("btn_start");
   var guide=view.getChildByName("mc_frist");
   var hammer=view.getChildByName("mc_mouse");
   if(start==null || guide==null || hammer==null) return;
   if(start.visible || guide.visible || !hammer.visible) return;
   nativeLoop=true;
   if(!started) {
    started=true;
    deadline=now+180000;
   }
   if(now-lastStrike<800) return;
   var bar:DisplayObjectContainer=untyped __as__(view.getChildByName("mc_progressBar"),DisplayObjectContainer);
   if(bar==null || !bar.visible) return;
   var dot=movingPoint(bar);
   var zone=bar.getChildByName("mc_perfect");
   if(dot==null || !dot.visible || dot==last || zone==null || !zone.visible || zone.width<=0) return;
   // The marker must reach the real target. Do not write to the game's progress.
   if(Math.abs(dot.x-zone.x)>zone.width/2) return;
   if(progress.isPerfect!=null && !progress.isPerfect()) return;
   var count:Int=parts.length;
   for(i in 0...count) {
    var part:Dynamic=parts[i];
    if(part==null || !(part.floor>=1 && part.floor<=6)) continue;
    var top:Point=part.topGlobal, bottom:Point=part.bottomGlobal;
    if(top==null || bottom==null || !(bottom.y>top.y)) continue;
    var point=new Point((top.x+bottom.x)/2,(top.y+bottom.y)/2);
    if(!view.hitTestPoint(point.x,point.y)) continue;
    last=dot;
    lastStrike=now;
    strikes++;
    hit(point);
    return;
   }
  } catch(_:Dynamic) { stop(); }
 }

 static function movingPoint(bar:DisplayObjectContainer):DisplayObject {
  if(bar.numChildren>64) return null;
  var dot:DisplayObject=null;
  for(i in 0...bar.numChildren) {
   var child=bar.getChildAt(i);
   var cls:String=untyped __global__["flash.utils.getQualifiedClassName"](child);
   if(cls=="plugin.operatingActivity.daMoTiaoZhan::MovePointUI" ||
      cls=="plugin.operatingActivity.yuanDanJi::MovePointUI") {
    if(dot!=null) return null;
    dot=child;
   }
  }
  return dot;
 }

 // Two cylinder radii in local Flash units, independent of stage zoom.
 static function inReach(offset:Float,x:Float,y:Float):Bool {
  return Math.abs(offset)<=2*57 && x>=120 && x<476 && y>=0 && y<340;
 }

 static function due(x:Float,center:Float,width:Float,speed:Float,frames:Float):Bool {
  var error=x+speed*frames-center;
  return speed>0 && error>=-speed/2 && Math.abs(error)<=width/2;
 }

 // One unusual contact should not shift the next strike by a whole frame.
 // Use the latest rounded contact until three measurements are available.
 static function estimateLead(samples:Array<Float>,frames:Float,current:Float):Float {
  if(!(frames>=0 && frames<=20)) return current;
  if(samples.length==3) samples.shift();
  samples.push(Math.round(frames));
  if(samples.length<3) return samples[samples.length-1];
  var a=samples[0], b=samples[1], c=samples[2];
  return a+b+c-Math.min(a,Math.min(b,c))-Math.max(a,Math.max(b,c));
 }

 static function frame(e:Event) {
  try {
   var v=game;
   if(v==null || v.stage==null || flash.Lib.getTimer()>deadline) return stop();
   var p:DisplayObject=v;
   while(p!=null) {
    if(!p.visible || p.alpha<=0) return stop();
    p=p.parent;
   }
   var guide=v.getChildByName("mc_frist");
   var start=v.getChildByName("btn_start");
   var hammer=v.getChildByName("mc_mouse");
   if(guide==null || start==null || hammer==null) return;
   if(!started && !tutorial && guide.visible) {
    if(flash.Lib.getTimer()<guideAt)return;
    tutorial=true;
    guide.dispatchEvent(new MouseEvent(MouseEvent.CLICK,false));
    return;
   }
   if(!hammer.visible || start.visible || guide.visible) {
    if(started) stop();
    return;
   }
   if(!started) {
    started=true;
    deadline=flash.Lib.getTimer()+180000;
   }
   if(nativeLoop) return;
   var bar:DisplayObjectContainer=untyped __as__(v.getChildByName("mc_progressBar"),DisplayObjectContainer);
   var stack:DisplayObjectContainer=untyped __as__(v.getChildByName("container_cylinder"),DisplayObjectContainer);
   if(bar==null || stack==null || !bar.visible || !stack.visible) return stop();
   var zone=bar.getChildByName("mc_perfect");
   if(zone==null || !zone.visible || zone.width<=0 || bar.numChildren>64) return stop();
   var dot=movingPoint(bar);
   if(strikes>=6)return stop();
   if(dot==null || dot==last || !dot.visible || flash.Lib.getTimer()-lastStrike<800)return;
   if(dot!=tracked) {
    if(pending!=null) return stop();
    if(launchWidth>0) {
     misses=zone.width<launchWidth ? 0 : misses+1;
     launchWidth=0;
     if(misses>=2) return stop();
    }
    tracked=dot;
    previousX=dot.x;
    step=0;
    return;
   }
   var delta=dot.x-previousX;
   previousX=dot.x;
   if(delta<=0) return;
   step=step>0 ? step*0.75+delta*0.25 : delta;
   if(!due(dot.x,zone.x,zone.width,step,lead)) return;
   // Aim inside the lowest remaining cylinder, in the panel's own coordinates.
   if(stack.numChildren>16) return stop();
   var target:Point=null;
   for(i in 0...stack.numChildren) {
    var c:DisplayObjectContainer=untyped __as__(stack.getChildAt(i),DisplayObjectContainer);
    // A non-perfect hit can displace the entire stack. A removed cylinder
    // travels 400 local units. Keep aiming inside the hammer's play area.
    if(c==null || !c.visible) continue;
    var top=c.getChildByName("topPoint"), bottom=c.getChildByName("bottomPoint");
    if(top==null || bottom==null || top.y>=bottom.y) continue;
    var center=v.globalToLocal(c.localToGlobal(new Point(0,(top.y+bottom.y)/2)));
    if(!inReach(c.x,center.x,center.y)) continue;
    if(target==null || center.y>target.y) target=center;
   }
   if(target==null) return;
   var screen=v.localToGlobal(target);
   if(!v.hitTestPoint(screen.x,screen.y)) return;
   var cursor:DisplayObjectContainer=untyped __as__(hammer,DisplayObjectContainer);
   if(cursor==null) return stop();
   pending=cursor.getChildByName("content");
   if(pending==null) return stop();
   launchX=dot.x;
   launchStep=step;
   launchWidth=zone.width;
   pending.addEventListener("HIT",landed,false,10);
   last=dot;
   lastStrike=flash.Lib.getTimer();
   strikes++;
   hammer.x=target.x;
   hammer.y=target.y;
   v.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true,false,target.x,target.y));
  } catch(_:Dynamic) { stop(); }
 }
}
