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
 static var buttonEvent:String;
 static inline var MAX_NODES=16000;
 static function exitScene(expected:String):String {
  if(expected!="trust" && expected!="home" && expected!="spring" &&
     expected!="stop" && expected!="exit" && expected!="leave") return "blocked";
  button=null;
  buttonEvent="click";
  if(readScene(expected=="spring")!=expected) return "blocked";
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
   return press(button);
  } catch(e:Dynamic) { return "blocked"; }
 }

 static function press(target:DisplayObject):String {
  if(target==null || target.stage==null)return "missing";
  target.dispatchEvent(new flash.events.MouseEvent(buttonEvent,true,false,0,0,null,false,false,false,buttonEvent=="mouseDown"));
  return "sent";
 }

 static function springView(node:DisplayObject):Bool {
  var name:String=untyped __global__["flash.utils.getQualifiedClassName"](node).toLowerCase();
  return name.indexOf("hotspring")>=0 || name.indexOf("spa::")>=0 || name.indexOf("spaview")>=0;
 }

 static function closeName(value:String):Bool {
  if(value==null) return false;
  var name=value.toLowerCase();
  if(name.indexOf("close")<0)return false;
  name=name.split("::").pop().split("_").join("");
  return name=="close" || name=="btnclose" || name=="closebtn" || name=="closebutton" ||
         name=="buttonclose" || name=="closebuttonui" || name=="commonclosebuttonui";
 }

 // Bounds alone cannot tell whether an overlapping window is behind the button.
 static function behind(window:DisplayObject,target:DisplayObject):Bool {
  while(window.parent!=null && !window.parent.contains(target))window=window.parent;
  var common=window.parent;
  if(common==null)return false;
  while(target.parent!=null && target.parent!=common)target=target.parent;
  return target.parent==common && common.getChildIndex(window)<common.getChildIndex(target);
 }

 static function controlType(node:DisplayObject):String {
  var type:String=untyped __global__["flash.utils.getQualifiedClassName"](node);
  return type.split("::").pop();
 }

 // SpringBathView reports enabled=false even while its own close button
 // accepts clicks. Only ignore that flag on this specific outer window.
 static function bathClose(panel:DisplayObjectContainer,button:DisplayObject):Bool {
  return button!=null && button.parent!=null && button.parent.parent==panel &&
   controlType(panel)=="SpringBathView" && controlType(button.parent)=="UIbg" &&
   controlType(button)=="ButtonClose" && button.hasEventListener("click");
 }

 // The skin and its close button can be siblings. Bind the hint to the actual
 // open window, never to the stage or a different window's close button.
 static function springClose(hint:DisplayObject,legacy:DisplayObjectContainer,boxes:Dynamic):DisplayObject {
  var panel:DisplayObjectContainer=null;
  var others:Array<DisplayObjectContainer>=[];
  if(boxes!=null){
   var k=0;
   while(untyped __has_next__(boxes,k)){
    var box:Dynamic=untyped __foreach__(boxes,k);
    var view:DisplayObjectContainer=untyped __as__(box,DisplayObjectContainer);
    if(view==null || !box.isShow || view.stage==null || !view.visible || view.alpha<=0)continue;
    if(!view.contains(hint)){others.push(view);continue;}
    if(panel!=null && panel!=view)return null;
    panel=view;
   }
  }
  if(panel==null){
   var p=hint.parent;
   while(p!=null && p!=hint.stage){
    if(springView(p))panel=p;
    p=p.parent;
   }
   if(panel==null)panel=legacy;
  }
  if(panel==null || panel==hint.stage || !panel.mouseChildren)return null;
  var todo:Array<DisplayObject>=[panel],candidates:Array<DisplayObject>=[];
  var keys=["closeButton","btnClose","closeBtn","buttonClose","btn_Close"];
  var visited=0;
  while(todo.length>0 && visited++<MAX_NODES){
   var node=todo.pop();
   if(!node.visible || node.alpha<=0)continue;
   if(closeName(node.name) || closeName(untyped __global__["flash.utils.getQualifiedClassName"](node)))
    candidates.push(node);
   var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(group==null)continue;
   // Exported Flash controls often have an autogenerated instance name.
   for(key in keys){
    if(!(untyped __in__(key,group)))continue;
    var ref:DisplayObject=untyped __as__(group[key],DisplayObject);
    if(ref!=null && panel.contains(ref))candidates.push(ref);
   }
   for(i in 0...group.numChildren)todo.push(group.getChildAt(i));
  }
  if(todo.length>0)return null;
  var target:DisplayObject=null;
  for(candidate in candidates){
   if(candidate==panel)continue;
   var receiver:flash.display.InteractiveObject=untyped __as__(candidate,flash.display.InteractiveObject);
   if(receiver!=null && !receiver.mouseEnabled)receiver=null;
   var cursor=candidate;
   var event:String=null;
   while(cursor!=null){
    if(!cursor.visible || cursor.alpha<=0 ||
       (untyped __in__("enabled",cursor) && (untyped cursor.enabled)==false &&
        !(cursor==panel && bathClose(panel,receiver)))){event=null;break;}
    // A skin may be a Shape or ignore mouse input. Its first interactive
    // parent must itself be a button. Never fall back to a general panel.
    if(cursor!=candidate && cursor!=panel){
     var wrapper:DisplayObjectContainer=cast cursor;
     if(!wrapper.mouseChildren || (receiver==null && wrapper.mouseEnabled)){
      var type:String=untyped __global__["flash.utils.getQualifiedClassName"](wrapper);
      if(!wrapper.mouseEnabled || (type.split("::").pop()!="BaseButton" && !closeName(type) && !closeName(wrapper.name)))break;
      receiver=wrapper;
      event=null;
     }
    }
    if(event==null){
     if(cursor.hasEventListener("click"))event="click";
     else if(cursor.hasEventListener("mouseDown"))event="mouseDown";
    }
    if(cursor==panel)break;
    cursor=cursor.parent;
   }
   if(cursor!=panel || event==null || receiver==null)continue;
   // Dispatch on the button, even if the panel handles the bubbling event.
   if(target!=null && target!=receiver)return null;
   target=receiver;
   buttonEvent=event;
  }
  if(target!=null)for(other in others)if(other.hitTestObject(target) && !behind(other,target))return null;
  return target;
 }

 // Only return a view classification. Never pass chat, names or input text to JS.
 static function inspect(root:DisplayObject,home:Bool,resolveSpring:Bool,boxes:Dynamic):String {
  var todo:Array<DisplayObject>=[root];
  var visited=0;
  var trust=false,leave=false,exit=false,stop=false;
  var ok:DisplayObject=null,spring:DisplayObject=null,quit:DisplayObject=null;
  var legacy:DisplayObjectContainer=null;
  var multipleViews=false;
  var multipleOk=false;
  var stage=root.stage;
  while(todo.length>0 && visited++<MAX_NODES) {
   var node=todo.pop();
   if(node==null || (node!=root && (!node.visible || node.alpha<=0))) continue;
   if(resolveSpring && home && closeName(node.name)) {
    var ancestor=node.parent;
    while(ancestor!=null && ancestor!=stage) {
     if(springView(ancestor)){
      if(legacy!=null && legacy!=ancestor)multipleViews=true;
      legacy=ancestor;break;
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
     if((text.indexOf("离开温泉")>=0 || text.indexOf("退出温泉")>=0) && text.indexOf("是否")>=0) leave=true;
     if(text=="确定" && x<0.5) { if(ok!=null) multipleOk=true; ok=node; }
     if(text.indexOf("是否要离开家园")>=0) exit=true;
     if(text=="是否退出托管？" || text=="是否要退出托管？") stop=true;
    }
    if(x<0.22 && text=="退出托管") quit=node;
    if(x<0.22 && (text=="托管中" || text=="退出托管" || text.indexOf("前没有可以一键")>=0)) trust=true;
    if(home && (text.indexOf("今日帮忙搓澡次数")>=0 || (spring==null && text.indexOf("加速恢复体力时间")>=0)))spring=node;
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
  if(home && spring!=null) {
   if(resolveSpring && ok==null) {
    var windows:Dynamic=null;
    if(boxes!=null && (untyped __in__("showingList",boxes)))windows=boxes.showingList;
    button=springClose(spring,multipleViews?null:legacy,windows);
   }
   return "spring";
  }
  return home?"home":"ready";
 }

 static function run():String {return readScene(false);}
 static function readScene(resolveSpring:Bool):String {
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
   if(boxes==null || names==null)return "unknown";
   if(boxes.isShowingByName("MixGvgEnterView") || boxes.isShowingByName("MixGvgMainView") ||
     boxes.isShowingByName("CrossgvgQualifiersView") || boxes.isShowingByName("GVGMainView") ||
     (untyped __in__("MIX_GVG_VIEW",names) && boxes.isShowingByName(names.MIX_GVG_VIEW))) return "busy";
   if(untyped __in__("GVG_VIEW",names) && boxes.isShowingByName(names.GVG_VIEW)) return "busy";
   var layer=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
   var state=inspect(layer.singleton.stage,name.indexOf("家园")==0,resolveSpring,boxes);
   if(state=="blocked" || state=="stop" || state=="leave" || state=="exit") return state;
   if(state!="trust" && hosting(app)) {button=null;return "trust";}
   if(state!="ready")return state;
   if(!self.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") || !self.state.getFlagByName("ACTION_CAN_TRANSPORT"))return "busy";
   return name.indexOf("木叶村")==0?"village":"ready";
  } catch(e:Dynamic) { return "unknown"; }
 }
}
