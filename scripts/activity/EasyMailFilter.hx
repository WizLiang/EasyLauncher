#if flash
import flash.display.Sprite;
import flash.display.DisplayObject;
import flash.events.Event;
import flash.events.MouseEvent;
import flash.events.KeyboardEvent;
import flash.events.FocusEvent;
import flash.system.ApplicationDomain;
import flash.text.TextField;
import flash.text.TextFormat;
import flash.utils.Dictionary;
#end

@:keep class EasyMailFilter {
 static inline var DAY = 1;
 static inline var MOON = 2;

 // A selection is local to the open panel. Never interpret zero as "claim all".
 public static function selected(mails:Array<Dynamic>,mask:Int,lookup:Int->String):Array<Int> {
  var ids:Array<Int>=[];
  if(mails==null || mask<DAY || mask>(DAY|MOON))return ids;
  for(mail in mails){
   try {
    if(mail==null || !(mail.id>0))continue;
    var id:Int=mail.id;
    if(id!=mail.id || id<=0 || ids.indexOf(id)>=0)continue;
    if(!check(mail,lookup,(mask&DAY)!=0,(mask&MOON)!=0))ids.push(id);
   }catch(_:Dynamic){}
  }
  return ids;
 }

 public static function same(a:Array<Int>,b:Array<Int>):Bool {
  if(a==null || b==null || a.length!=b.length)return false;
  for(i in 0...a.length)if(a[i]!=b[i])return false;
  return true;
 }

 #if flash
 static var panels:Dictionary;
 static var dispatching:Bool;
 static var confirmed:Array<Int>;
 static var activeMask:Int;

 static function busy():Bool {
  var assist:Dynamic=ApplicationDomain.currentDomain.getDefinition("EasyMailAssist");
  return assist.busy();
 }

 static function itemName(id:Int):String {
  var bag:Dynamic=ApplicationDomain.currentDomain.getDefinition("bag.utils.BagUtils");
  return bag.createItemData(id).name;
 }

 static function panelState(parent:Dynamic):Dynamic {
  // Dictionary implements ArrayAccess. Keep the key explicitly Dynamic so
  // the compiler does not coerce a DisplayObject to the integer zero.
  if(panels==null)panels=new Dictionary(true);
  var state:Dynamic=untyped panels[parent];
  if(state==null){
   state={mails:null,extract:null,close:null,trigger:null};
   untyped panels[parent]=state;
  }
  return state;
 }

 // The original helper calls sync before fitting the button and after list changes.
 public static function update(mails:Array<Dynamic>,extract:Dynamic):Void {
  try {
   if(extract==null || extract.parent==null)return;
   var state=panelState(extract.parent);
   state.extract=extract;
   state.mails=mails;
   if(state.trigger!=null)state.trigger.enabled=mails!=null;
  }catch(_:Dynamic){}
 }

 // Keep one immutable filter for the whole native queue, including asynchronous
 // callbacks. A new mail arriving during extraction is not part of this click.
 static function claim(button:Dynamic,mask:Int,ids:Array<Int>):Void {
  if(dispatching || !button.enabled || busy() || mask<1 || mask>3 || ids.length==0)return;
  activeMask=mask;
  confirmed=ids;
  dispatching=true;
  try {
   button.dispatchEvent(new MouseEvent(MouseEvent.CLICK,false));
  }catch(_:Dynamic){}
  dispatching=false;
  if(!busy()){
   confirmed=null;
   var tip:Dynamic=ApplicationDomain.currentDomain.getDefinition("com.tencent.morefun.naruto.util.GameTip");
   tip.show("没有可提取的附件或邮箱正忙");
  }
 }

 public static function skip(mail:Dynamic):Bool {
  try {
   // Native hasEligible also runs while idle to enable its shared button.
   if(!dispatching && !busy()){
    confirmed=null;
    return check(mail,itemName,false,false);
   }
   if(confirmed==null || mail==null || confirmed.indexOf(mail.id)<0)return true;
   return check(mail,itemName,(activeMask&DAY)!=0,(activeMask&MOON)!=0);
  }catch(_:Dynamic){return true;}
 }

 static function label(parent:Sprite,text:String,y:Int,size:Int,color:Int):TextField {
  var f=new TextField();
  var fmt=new TextFormat("Microsoft YaHei",size,color,true);
  fmt.align=flash.text.TextFormatAlign.CENTER;
  f.defaultTextFormat=fmt;
  f.width=204; f.height=25; f.y=y;
  f.text=text;
  f.selectable=false; f.mouseEnabled=false;
  parent.addChild(f);
  return f;
 }

 static function row(panel:Sprite,name:String,y:Int):Sprite {
  var r=new Sprite();
  r.name=name;
  r.buttonMode=true; r.mouseChildren=false; r.tabEnabled=true;
  r.y=y; r.x=8;
  label(r,name,7,14,0xffefd2);
  panel.addChild(r);
  return r;
 }

 static function paint(r:Sprite,checked:Bool):Void {
  var g=r.graphics;
  g.clear();
  g.beginFill(checked?0x254b69:0x153046);
  g.drawRoundRect(0,0,204,36,6,6);
  g.endFill();
  g.lineStyle(1.5,checked?0x7dd1ff:0x9baec0);
  g.beginFill(checked?0x65c5ff:0x0c1a28);
  g.drawRoundRect(16,11,14,14,3,3);
  g.endFill();
  if(checked){
   g.lineStyle(2.5,0x123249);
   g.moveTo(19,18); g.lineTo(22,21); g.lineTo(27,14);
  }
 }

 static function show(button:Dynamic,trigger:DisplayObject,state:Dynamic):Void {
  var stage=trigger.stage;
  if(stage==null || state.close!=null || busy() || dispatching)return;
  var anchor=trigger.getBounds(stage);
  var width=220, height=155;
  var scale=Math.min(anchor.width/trigger.width,Math.min((stage.stageWidth-8)/width,(stage.stageHeight-8)/height));
  if(!(scale>0))return;
  // Catch outside clicks until mouse-up, including clicks over native 提取全部.
  var screen=new Sprite();
  screen.name="EasyMailMenu";
  screen.graphics.beginFill(0,0);
  screen.graphics.drawRect(0,0,stage.stageWidth,stage.stageHeight);
  screen.graphics.endFill();
  var panel=new Sprite();
  panel.scaleX=panel.scaleY=scale;
  panel.x=Math.max(4,Math.min(stage.stageWidth-width*scale-4,anchor.right-width*scale));
  panel.y=Math.max(4,Math.min(stage.stageHeight-height*scale-4,anchor.top-(height+6)*scale));
  panel.graphics.lineStyle(2,0xb7985f);
  panel.graphics.beginFill(0x102336,0.99);
  panel.graphics.drawRoundRect(0,0,width,height,12,12);
  panel.graphics.endFill();
  screen.addChild(panel);
  var hint=label(panel,"含所选印记的邮件将整封保留",7,12,0xeacb8e);
  hint.x=8;
  var day=row(panel,"跳过日印",30), moon=row(panel,"跳过月印",68);
  var take=row(panel,"确认领取",111);
  var rows=[day,moon,take];
  var outline=new Sprite();
  outline.mouseEnabled=false;
  outline.graphics.lineStyle(2,0xffcf77);
  outline.graphics.drawRoundRect(-1,-1,206,38,7,7);
  panel.addChild(outline);
  for(r in rows)r.addEventListener(FocusEvent.FOCUS_IN,function(e:FocusEvent){
   var target:Sprite=cast e.currentTarget;
   outline.x=target.x; outline.y=target.y;
  });
  var caption:TextField=cast take.getChildAt(0);
  var mask=0;
  var preview:Array<Int>=[];
  function render(changed:Bool){
   preview=selected(state.mails,mask,itemName);
   paint(day,(mask&DAY)!=0); paint(moon,(mask&MOON)!=0);
   hint.text=changed?"邮件已更新，请重新确认":"含所选印记的邮件将整封保留";
   var enabled=preview.length>0 && button.enabled && !busy();
   take.mouseEnabled=take.tabEnabled=take.buttonMode=enabled;
   if(!enabled && stage.focus==take)stage.focus=day;
   take.alpha=enabled?1:0.52;
   take.graphics.clear();
   take.graphics.beginFill(enabled?0x1b759f:0x41617a);
   take.graphics.drawRoundRect(0,0,204,36,7,7);
   take.graphics.endFill();
   caption.text=mask==0?"确认领取":"确认领取（"+preview.length+" 封）";
  }
  var key:KeyboardEvent->Void=null;
  function dismiss(_:Event){
   if(state.close!=dismiss)return;
   state.close=null;
   var restore=stage.focus!=null && panel.contains(stage.focus);
   if(screen.parent!=null)screen.parent.removeChild(screen);
   stage.removeEventListener(KeyboardEvent.KEY_DOWN,key,true);
   stage.removeEventListener(KeyboardEvent.KEY_DOWN,key);
   stage.removeEventListener(Event.RESIZE,dismiss);
   stage.removeEventListener(Event.DEACTIVATE,dismiss);
   if(restore && trigger.stage==stage)stage.focus=cast trigger;
  }
  key=function(e:KeyboardEvent){
   var code=e.keyCode;
   var count=take.mouseEnabled?3:2;
   var current=rows.indexOf(cast stage.focus);
   if(code!=27 && code!=32 && code!=13 && code!=9 && (code<37 || code>40))return;
   e.preventDefault();
   e.stopImmediatePropagation();
   if(code==27){dismiss(e);return;}
   if(code==13 || code==32){
    if(current>=0 && current<count)rows[current].dispatchEvent(new MouseEvent(MouseEvent.CLICK,false));
    return;
   }
   var back=code==37 || code==38 || (code==9 && e.shiftKey);
   stage.focus=rows[current<0?0:(current+count+(back?-1:1))%count];
  };
  day.addEventListener(MouseEvent.CLICK,function(_){mask^=DAY;render(false);});
  moon.addEventListener(MouseEvent.CLICK,function(_){mask^=MOON;render(false);});
  take.addEventListener(MouseEvent.CLICK,function(e:MouseEvent){
   e.stopPropagation();
   if(state.close!=dismiss || trigger.stage!=stage || !take.mouseEnabled || dispatching || busy())return;
   var ids=selected(state.mails,mask,itemName);
   if(!button.enabled || !same(ids,preview)){render(true);return;}
   dismiss(e);
   claim(button,mask,ids);
  });
  screen.addEventListener(MouseEvent.CLICK,function(e:MouseEvent){
   e.stopPropagation();
   if(e.target==screen)dismiss(e);
  });
  render(false);
  stage.addChild(screen);
  state.close=dismiss;
  stage.addEventListener(KeyboardEvent.KEY_DOWN,key,true,10);
  // With no focused child the Stage itself is the keyboard event target.
  stage.addEventListener(KeyboardEvent.KEY_DOWN,key,false,10);
  stage.addEventListener(Event.RESIZE,dismiss);
  stage.addEventListener(Event.DEACTIVATE,dismiss);
  stage.focus=day;
 }

 public static function setup(parent:Dynamic,legacy:Dynamic):Void {
  // fitNote receives the legacy day-only assistant, never 提取全部.
  // Do not fall back to a button that might collect the user's moon seals.
  if(parent==null || legacy==null)return;
  try {
   var state=panelState(parent);
   if(state.extract==legacy)return;
   legacy.visible=false;
   if(state.trigger!=null)return;
   var kind:Dynamic=untyped legacy.constructor;
   var trigger:Dynamic=untyped __new__(kind);
   trigger.setSize(120,legacy.height);
   trigger.label="筛选领取";
   trigger.enabled=state.mails!=null;
   trigger.tabEnabled=true;
   trigger.focusRect=true;
   legacy.x=legacy.x+legacy.width-trigger.width;
   trigger.x=legacy.x;
   trigger.y=legacy.y;
   trigger.addEventListener(MouseEvent.CLICK,function(e:MouseEvent){
    e.stopPropagation();
    if(trigger.enabled)show(legacy,trigger,state);
   });
   trigger.addEventListener(KeyboardEvent.KEY_DOWN,function(e:KeyboardEvent){
    if(e.keyCode!=13 && e.keyCode!=32)return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if(trigger.enabled)show(legacy,trigger,state);
   });
   function hide(e:Event){if(state.close!=null)state.close(e);}
   trigger.addEventListener(Event.REMOVED_FROM_STAGE,hide);
   legacy.addEventListener(Event.REMOVED,function(e:Event){
    if(e.target!=legacy)return;
    hide(e);
    if((untyped panels[parent])==state)untyped __delete__(panels,parent);
    state.trigger=null;
    if(trigger.parent==parent)parent.removeChild(trigger);
    trigger.dispose();
   });
   parent.addChild(trigger);
   state.trigger=trigger;
  }catch(_:Dynamic){}
 }
 #end
 public static function check(mail:Dynamic,lookup:Int->String,day:Bool,moon:Bool):Bool {
  try {
   if(mail==null || mail.extractItemTime!=0 || mail.itemList==null)return true;
   var count:Int=mail.itemList.length;
   for(i in 0...count){
    var id:Int=mail.itemList[i].id;
    if(id<=0)return true;
    if(id==13102001){
     if(day)return true;
     continue;
    }
    var name:String=lookup(id);
    if(name==null || name.length==0 || (moon && name.indexOf("月之印")>=0) || (day && name.indexOf("日之印")>=0))return true;
   }
   return count<=0;
  }catch(_:Dynamic){return true;}
 }
}
