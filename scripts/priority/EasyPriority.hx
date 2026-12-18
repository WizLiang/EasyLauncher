// Launcher-only adapter. No network, URLs, timers or arbitrary method names.
import flash.external.ExternalInterface;
import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.text.TextField;
import flash.system.ApplicationDomain;

@:keep class EasyPriority {
 static function __init__() {
  if (!ExternalInterface.available) return;
  ExternalInterface.addCallback("easyPriorityScene", run);
  ExternalInterface.addCallback("easyPriorityExit", exitScene);
  ExternalInterface.addCallback("easyEscortCheck", escortCheck);
 }

 static function lookup(name:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  return d.hasDefinition(name) ? d.getDefinition(name) : null;
 }

 // Only query the task list. No movement, accepting or claiming during eligibility checks.
 static var request:Dynamic;
 static var requestedAt:Int;
 static var result:String;
 static var player:Dynamic;
 static function escortCheck(query:Bool):String {
  try {
   var app:Dynamic=lookup("base.ApplicationData").singleton;
   var self:Dynamic=app.selfInfo;
   if(self==null || self.isBattling || self.isInDungeon || app.isFightLock) return "busy";
   var now=flash.Lib.getTimer();
   if(query) {
    if(player==self && request!=null && now-requestedAt<8000) return "pending";
    var cls=lookup("task.commands.RequestTaskListCommand");
    if(cls==null) return "unknown";
    var cmd:Dynamic=untyped __new__(cls);
    request=cmd; player=self; requestedAt=now; result="pending";
    var done:Dynamic=null;
    done=function(e:flash.events.Event) {
     cmd.removeEventListener("finish",done);
     cmd.removeEventListener("faild",done);
     if(request!=cmd) return;
     request=null;
     result=e.type=="finish" && !(untyped __in__("ecode",cmd) && cmd.ecode!=0) &&
      !(untyped __in__("errorCode",cmd) && cmd.errorCode!=0) ? "ok" : "unknown";
    };
    cmd.addEventListener("finish",done);
    cmd.addEventListener("faild",done);
    cmd.call();
   }
   if(player!=self || now-requestedAt>9000) return "unknown";
   if(result!="ok") return result;
   var models=lookup("def.ModelDef");
   var tasks:Dynamic=app.getModel(models.TASK);
   var items:Dynamic=tasks.getTaskInfosByType(lookup("task.defs.TaskTypeDef").ESCORT);
   if(self.isEscort) return "ongoing";
   if(items==null) return "unknown";
   for(i in 0...Std.int(items.length)) {
    var row:Dynamic=items[i];
    if(row!=null && (row.state==1 || row.state==2)) return "ongoing";
   }
   var hub:Dynamic=app.getModel(models.ACTIVITY_HUB);
   if(hub==null) return "unknown";
   if(!hub.isDoingByActivityId(lookup("hud.data.ActivityHubIdDef").ESCORT_TASK)) return "closed";
   var remaining:Int=tasks.escortRemainderNum;
   var free:Int=tasks.escortFreeAcceptRemainderNum;
   if(remaining<0 || remaining>3 || free<0) return "unknown";
   if(remaining==0) return "empty";
   if(!lookup("guild.GuildUtils").hasGuild()) return "guild";
   return (free==0?"coins:":"free:")+remaining;
  } catch(e:Dynamic) { return "unknown"; }
 }

 static function hosting(app:Dynamic):Bool {
  try {
   var ai:Dynamic=app.getModel(lookup("def.PluginDef").AI);
   return ai!=null && ai.isTrusteeshipping;
  } catch(e:Dynamic) { return false; }
 }

 static var button:DisplayObject;
 static function exitScene(expected:String):String {
  if(expected!="trust" && expected!="home" && expected!="spring" &&
     expected!="stop" && expected!="exit" && expected!="leave") return "blocked";
  button=null;
  if(run()!=expected) return "blocked";
  try {
   var app:Dynamic=lookup("base.ApplicationData").singleton;
   if(expected=="trust" && hosting(app)) {
    var key="com.tencent.morefun.naruto.plugin.ai.commands.StopAICommand";
    var stop=lookup(key);
    if(stop==null) {
     var info:Dynamic=app.getPluginInfo(lookup("def.PluginDef").AI);
     if(info!=null && info.domain.hasDefinition(key))stop=info.domain.getDefinition(key);
    }
    var types=lookup("ai.def.AITypeDef");
    if(stop!=null && types!=null) {
     var cmd:Dynamic=untyped __new__(stop,types.TRUSTEESHIP);
     cmd.call();
     return "sent";
    }
   }
   if(expected=="home") {
    var home=lookup("player.commands.RequestGohomeCommand");
    if(home!=null) {
     var cmd:Dynamic=untyped __new__(home);
     cmd.call();
     return "sent";
    }
   }
   if(button!=null && button.stage!=null) {
    button.dispatchEvent(new flash.events.MouseEvent(flash.events.MouseEvent.CLICK,true));
    return "sent";
   }
   return "missing";
  } catch(e:Dynamic) { return "blocked"; }
 }

 // Only return a view classification. Never pass chat, names or input text to JS.
 static function inspect(root:DisplayObject,home:Bool):String {
  var todo:Array<DisplayObject>=[root];
  var visited=0;
  var spring=false,trust=false,leave=false,exit=false,stop=false;
  var ok:DisplayObject=null,close:DisplayObject=null,quit:DisplayObject=null;
  var multipleOk=false;
  var stage=root.stage;
  while(todo.length>0 && visited++<16000) {
   var node=todo.pop();
   if(node==null || (node!=root && (!node.visible || node.alpha<=0))) continue;
   if(home && node.name!=null && (node.name.toLowerCase().indexOf("close")>=0)) {
    var ancestor=node.parent;
    while(ancestor!=null && ancestor!=stage) {
     var name:String=untyped __global__["flash.utils.getQualifiedClassName"](ancestor).toLowerCase();
     if(name.indexOf("hotspring")>=0 || name.indexOf("spa::")>=0 || name.indexOf("spaview")>=0){
      close=node;break;
     }
     ancestor=ancestor.parent;
    }
   }
   var field=untyped __as__(node,TextField);
   if(field!=null && field.text.length>0 && field.text.length<100) {
    var obj:Dynamic=field; var box:Dynamic=obj.getBounds(root); var display:Dynamic=root;
    var x:Float=(box.x+box.width/2)/display.stage.stageWidth;
    var y:Float=(box.y+box.height/2)/display.stage.stageHeight;
    var text:String=field.text;
    if(x>0.2 && x<0.8 && y>0.25 && y<0.7) {
     if(text.indexOf("离开温泉")>=0 && text.indexOf("是否")>=0) leave=true;
     if(text=="确定" && x<0.5) { if(ok!=null) multipleOk=true; ok=node; }
     if(text.indexOf("是否要离开家园")>=0) exit=true;
     if(text=="是否退出托管？" || text=="是否要退出托管？") stop=true;
    }
    if(x<0.22 && text=="退出托管") quit=node;
    if(x<0.22 && (text=="托管中" || text=="退出托管" || text.indexOf("前没有可以一键")>=0)) trust=true;
    if(home && (text.indexOf("加速恢复体力时间")>=0 || text.indexOf("今日帮忙搓澡次数")>=0)) spring=true;
   }
   var parent:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(parent!=null) for(i in 0...parent.numChildren) todo.push(parent.getChildAt(i));
  }
  button=null;
  if(todo.length>0) return "blocked";
  // A confirmation can cover the hosting controls. Pair the target with exactly one prompt.
  if(stop||leave||exit) {
   if(multipleOk || ok==null || (stop && (leave||exit)) || (leave && exit) ||
      (!home && (leave||exit))) return "blocked";
   button=ok;
   return stop?"stop":leave?"leave":"exit";
  }
  if(trust) {button=quit;return "trust";}
  if(home && spring) {button=close;return "spring";}
  return home?"home":"ready";
 }

 static function run():String {
  try {
   var app:Dynamic=lookup("base.ApplicationData").singleton;
   var self:Dynamic=app.selfInfo;
   var id:Int=app.globelInfo.sceneId;
   var dest:Int=app.globelInfo.sceneToId;
   if(id<=0 || (dest!=0 && dest!=id) || self.isBattling || self.isInDungeon ||
      self.teamId>0 || app.isFightLock) return "busy";
   if(self.isEscort) return "escort";
   var name:String=lookup("world.SceneConfig").getSceneInfo(id).name;
   var boxes=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
   var names=lookup("def.BoxDef");
   if(boxes.isShowingByName("MixGvgMainView") ||
     (untyped __in__("MIX_GVG_VIEW",names) && boxes.isShowingByName(names.MIX_GVG_VIEW))) return "busy";
   if(boxes.isShowingByName(names.GVG_VIEW)) return "busy";
   var layer=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
   var state=inspect(layer.singleton.stage,name.indexOf("家园")==0);
   if(state=="blocked" || state=="stop" || state=="leave" || state=="exit") return state;
   if(state!="trust" && hosting(app)) {button=null;return "trust";}
   if(state!="ready")return state;
   if(!self.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") || !self.state.getFlagByName("ACTION_CAN_TRANSPORT"))return "busy";
   return name.indexOf("木叶村")==0?"village":"ready";
  } catch(e:Dynamic) { return "unknown"; }
 }
}
