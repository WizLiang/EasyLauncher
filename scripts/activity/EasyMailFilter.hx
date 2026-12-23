#if flash
import flash.system.ApplicationDomain;
#end
@:keep class EasyMailFilter {
 #if flash
 static var dispatching:Bool;
 static var moonOnly:Bool;

 static function busy():Bool {
  var assist:Dynamic=ApplicationDomain.currentDomain.getDefinition("EasyMailAssist");
  return assist.busy();
 }

 // Reuse the original queue and its lock, timeout and disposal logic.
 static function claim(button:Dynamic,moon:Bool):Void {
  if(dispatching || !button.enabled || busy())return;
  moonOnly=moon;
  dispatching=true;
  try {
   button.dispatchEvent(new flash.events.MouseEvent("click",false));
  }catch(_:Dynamic){}
  dispatching=false;
  if(!busy()){
   var tip:Dynamic=ApplicationDomain.currentDomain.getDefinition("com.tencent.morefun.naruto.util.GameTip");
   tip.show("没有可提取的附件或邮箱正忙");
  }
 }

 public static function setup(parent:Dynamic,button:Dynamic):Void {
  button.visible=false;
  var kind:Dynamic=untyped button.constructor;
  var right:Float=button.x+button.width;
  button.x=right-182;
  var day:Dynamic=untyped __new__(kind);
  var moon:Dynamic=untyped __new__(kind);
  day.setSize(88,button.height);
  moon.setSize(88,button.height);
  day.label="跳过日印";
  moon.label="跳过月印";
  day.x=button.x;
  moon.x=right-88;
  day.y=moon.y=button.y;
  day.addEventListener("click",function(_){claim(button,false);});
  moon.addEventListener("click",function(_){claim(button,true);});
  button.addEventListener("removed",function(e:Dynamic){
   if(e.target!=button)return;
   if(day.parent==parent)parent.removeChild(day);
   if(moon.parent==parent)parent.removeChild(moon);
   day.dispose();
   moon.dispose();
  });
  parent.addChild(day);
  parent.addChild(moon);
 }

 public static function skip(mail:Dynamic):Bool {
  // When idle, hasEligible must allow either type to enable the shared queue.
  var filtering=dispatching || busy();
  return check(mail,function(id:Int):String {
   var bag:Dynamic=ApplicationDomain.currentDomain.getDefinition("bag.utils.BagUtils");
   return bag.createItemData(id).name;
  },filtering && !moonOnly,filtering && moonOnly);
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
