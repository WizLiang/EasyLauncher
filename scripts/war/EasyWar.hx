// Ordinary war only. Return fixed statuses, never input contents or game text.
import flash.external.ExternalInterface;
import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.display.InteractiveObject;
import flash.text.TextField;
import flash.system.ApplicationDomain;

@:keep class EasyWar {
 static function __init__() {
  if (ExternalInterface.available) ExternalInterface.addCallback("easyWarScreen", run);
 }
 static function lookup(name:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  return d.hasDefinition(name) ? d.getDefinition(name) : null;
 }
 static function button(node:DisplayObject):InteractiveObject {
  var p=node;
  while(p!=null) {
   var b:InteractiveObject=untyped __as__(p,InteractiveObject);
   if(b!=null && b.mouseEnabled && b.hasEventListener("click")) {
    var type:String=untyped __global__["flash.utils.getQualifiedClassName"](p);
    if(type.toLowerCase().indexOf("button")>=0 || p==node && node.name!=null && node.name.toLowerCase().indexOf("btn")>=0)
     return b;
    return null;
   }
   p=p.parent;
  }
  return null;
 }
 static var checkedButton:InteractiveObject;
 static var checkedInput:DisplayObject;
 static var checkedAt:Int;
 static function inspect(root:DisplayObject,action:String,inside:Bool):String {
  var todo:Array<DisplayObject>=[root];
  var visited=0, defaults=0;
  var qualified=false;
  var input:DisplayObject=null;
  var target:InteractiveObject=null;
  while(todo.length>0 && visited++<16000) {
   var node=todo.pop();
   if(node==null || !node.visible || node.alpha<=0) continue;
   var field:TextField=untyped __as__(node,TextField);
   var text=field==null?"":field.text;
   if(text.length<100) {
    if(text.indexOf("乱斗")>=0 || text.indexOf("准备中")>=0 || text.indexOf("准备时间")>=0 ||
       text.indexOf("后开始比赛")>=0 || text=="退出战场") return "blocked";
    if(text.indexOf("组织已获得")>=0 && text.indexOf("参战资格")>=0) qualified=true;
    if(field!=null && field.type==flash.text.TextFieldType.INPUT &&
       text.split("，").join(",").split("！").join("!")=="加油,胜利是属于我们的!") {
     defaults++; input=node;
    }
   }
   var name=node.name==null?"":node.name.toLowerCase();
   var match=switch(action) {
    case "open": text=="加油助威" || name=="supportbtn" || name=="btnsupport";
    case "drum": text=="鼓舞" || text=="擂鼓" || name=="drumbtn" || name=="btndrum" || name=="inspirebtn";
    case "check","send": text=="确定" || text=="确认" || name=="confirmbtn" || name=="btnconfirm";
    default: false;
   };
   if(match) {
    var b=button(node);
    if(b!=null && target!=null && b!=target)return "blocked";
    if(b!=null)target=b;
   }
   var parent:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(parent!=null) for(i in 0...parent.numChildren) todo.push(parent.getChildAt(i));
  }
  if(todo.length>0)return "blocked";
  if(action=="page")return qualified?"ready":"outside";
  if(action=="open" && inside)return "blocked";
  if(action=="open" && !qualified)return "wait";
  if(action!="open" && !inside)return "wait";
  if(target==null)return "wait";
  var cursor:DisplayObject=target;
  while(cursor!=null && cursor!=root) {
   if(untyped __in__("enabled",cursor) && (untyped cursor.enabled)==false)return "blocked";
   cursor=cursor.parent;
  }
  if(action=="check" || action=="send") {
   if(defaults!=1)return "blocked";
   // Do not confirm another dialog. Both controls must belong to the same panel.
   var panel=target.parent;
   var depth=0;
   while(panel!=null && panel!=root && depth++<4 && !panel.contains(input))panel=panel.parent;
   if(panel==null || panel==root || !panel.contains(input))return "blocked";
   if(action=="check") {
    checkedButton=target;
    checkedInput=input;
    checkedAt=flash.Lib.getTimer();
    return "default";
   }
   if(checkedButton!=target || checkedInput!=input || flash.Lib.getTimer()-checkedAt>3000)return "blocked";
  }
  target.dispatchEvent(new flash.events.MouseEvent("click",true,false));
  return "clicked";
 }
 static function run(action:String):String {
  try {
   if(action!="send") { checkedButton=null; checkedInput=null; }
   var app:Dynamic=lookup("base.ApplicationData").singleton;
   var self:Dynamic=app.selfInfo;
   var id:Int=app.globelInfo.sceneId;
   var dest:Int=app.globelInfo.sceneToId;
   if(id<=0 || (dest!=0 && dest!=id) || self.isBattling || self.isInDungeon ||
      self.isEscort || self.teamId>0 || app.isFightLock) return "blocked";
   var boxes=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
   var names=lookup("def.BoxDef");
   if(boxes.isShowingByName("MixGvgMainView") ||
     (untyped __in__("MIX_GVG_VIEW",names) && boxes.isShowingByName(names.MIX_GVG_VIEW))) return "blocked";
   var inside:Bool=boxes.isShowingByName(names.GVG_VIEW);
   if(inside && (action=="page" || action=="open"))return "blocked";
   var layer=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
   var state=inspect(layer.singleton.stage,action,inside);
   if(action=="send") { checkedButton=null; checkedInput=null; }
   if(action=="page" && state=="outside") {
    var name:String=lookup("world.SceneConfig").getSceneInfo(id).name;
    if(name!="木叶村" && name!="组织基地")return "blocked";
    var link=lookup("task.commands.HrefEventCommand");
    var cmd:Dynamic=untyped __new__(link,"gotoGuild,26900605");
    cmd.call();
    return "opening";
   }
   return state;
  } catch(e:Dynamic) { return "unknown"; }
 }
}
