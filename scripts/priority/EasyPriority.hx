// Launcher-only adapter. No network, URLs, timers or arbitrary method names.
import flash.external.ExternalInterface;
import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.text.TextField;
import flash.system.ApplicationDomain;

@:keep class EasyPriority {
 static function __init__() {
  if (ExternalInterface.available) ExternalInterface.addCallback("easyPriorityScene", run);
 }

 static function lookup(name:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  return d.hasDefinition(name) ? d.getDefinition(name) : null;
 }

 // Only return a view classification. Never pass chat, names or input text to JS.
 static function inspect(root:DisplayObject,home:Bool):String {
  var todo:Array<DisplayObject>=[root];
  var visited=0;
  var spring=false,trust=false,leave=false,exit=false,stop=false;
  while(todo.length>0 && visited++<16000) {
   var node=todo.pop();
   if(node==null || !node.visible || node.alpha<=0) continue;
   var field=untyped __as__(node,TextField);
   if(field!=null && field.text.length>0 && field.text.length<100) {
    var obj:Dynamic=field; var box:Dynamic=obj.getBounds(root); var display:Dynamic=root;
    var x:Float=(box.x+box.width/2)/display.stage.stageWidth;
    var y:Float=(box.y+box.height/2)/display.stage.stageHeight;
    var text:String=field.text;
    if(x>0.2 && x<0.8 && y>0.25 && y<0.7) {
     if(text.indexOf("是否要离开温泉")>=0) leave=true;
     if(text.indexOf("是否要离开家园")>=0) exit=true;
     if(text=="是否退出托管？" || text=="是否要退出托管？") stop=true;
    }
    if(x<0.22 && (text=="托管中" || text=="退出托管" || text.indexOf("前没有可以一键")>=0)) trust=true;
    if(home && (text.indexOf("加速恢复体力时间")>=0 || text.indexOf("今日帮忙搓澡次数")>=0)) spring=true;
   }
   var parent:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(parent!=null) for(i in 0...parent.numChildren) todo.push(parent.getChildAt(i));
  }
  if(todo.length>0) return "blocked";
  if(stop) return "stop";
  if(trust) return "trust";
  if(home) return leave?"leave":exit?"exit":spring?"spring":"home";
  return "ready";
 }

 static function run():String {
  try {
   var app:Dynamic=lookup("base.ApplicationData").singleton;
   var self:Dynamic=app.selfInfo;
   var id:Int=app.globelInfo.sceneId;
   var dest:Int=app.globelInfo.sceneToId;
   if(id<=0 || (dest!=0 && dest!=id) || self.isBattling || self.isInDungeon ||
      self.isEscort || self.teamId>0 || app.isFightLock) return "busy";
   var name:String=lookup("world.SceneConfig").getSceneInfo(id).name;
   var boxes=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
   var names=lookup("def.BoxDef");
   if(boxes.isShowingByName("MixGvgMainView") ||
     (untyped __in__("MIX_GVG_VIEW",names) && boxes.isShowingByName(names.MIX_GVG_VIEW))) return "busy";
   if(boxes.isShowingByName(names.GVG_VIEW)) return "busy";
   var layer=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
   var state=inspect(layer.singleton.stage,name=="家园");
   if(state!="ready")return state;
   if(!self.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") || !self.state.getFlagByName("ACTION_CAN_TRANSPORT"))return "busy";
   return name=="木叶村"?"village":"ready";
  } catch(e:Dynamic) { return "unknown"; }
 }
}
