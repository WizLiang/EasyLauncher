// Launcher-only adapter. No network, URLs, timers or arbitrary method names.
import flash.external.ExternalInterface;
import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.text.TextField;
import flash.system.ApplicationDomain;

@:keep class EasyBoss {
 static function __init__() {
  if (ExternalInterface.available) ExternalInterface.addCallback("easyBossActivity", run);
 }

 static function lookup(name:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  return d.hasDefinition(name) ? d.getDefinition(name) : null;
 }

 // Only return a verified control centre, never stage text or a callable object.
 static function controls(stage:flash.display.Stage,beast:Bool,battle:Bool):String {
  if(stage==null || stage.stageWidth<=0 || stage.stageHeight<=0) return "unknown";
  var todo:Array<DisplayObject>=[stage];
  var visited=0;
  var left=-1;
  var hud:DisplayObject=null;
  var prompt:DisplayObject=null;
  var reward:DisplayObjectContainer=null;
  var rewardText:DisplayObject=null;
  var enter:DisplayObject=null;
  var retreat:DisplayObject=null;
  var buttons:Array<DisplayObject>=[];
  while(todo.length>0) {
   if(++visited>12000) return "unknown";
   var node=todo.pop();
   if(node==null || !node.visible || node.alpha<=0) continue;
   var parent:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(parent!=null) for(i in 0...parent.numChildren) todo.push(parent.getChildAt(i));
   var field:TextField=untyped __as__(node,TextField);
   var text:String=field==null ? "" : field.text;
   if(text.length>100) continue;
   text=untyped text.split(" ").join("");
   if(beast && !battle && text.indexOf("剩余攻击次数")>=0) {
    for(i in 0...3) if(text.indexOf(i+"/2")>=0) {
     if(left!=-1 && (left!=i || hud!=node)) return "unknown";
     hud=node;
     left=i;
    }
   }
   if(battle && text.indexOf("撤退")>=0 && text.length>2 &&
      (text.indexOf("是否")>=0 || text.indexOf("确定")>=0 || text.indexOf("确认")>=0 || text.indexOf("？")>=0)) {
    if(prompt!=null) return "unknown";
    prompt=node;
   }
   if(beast && !battle && text.indexOf("奖励")>=0 &&
      (text.indexOf("通灵兽")>=0 || text.indexOf("抓捕")>=0)) {
    if(rewardText!=null) return "unknown";
    rewardText=node;
   }
   var key:String=node.name==null ? "" : node.name.toLowerCase();
   var cls:String=untyped __global__["flash.utils.getQualifiedClassName"](node);
   cls=cls.toLowerCase();
   if(beast && !battle && cls.indexOf("guildbeast")>=0 &&
      (cls.indexOf("reward")>=0 || cls.indexOf("result")>=0)) {
    var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
    if(group!=null && group.numChildren>0) {
     if(reward!=null && !reward.contains(node)) return "unknown";
     if(reward==null) reward=group;
    }
   }
   var head=key=="head" || key=="headbtn" || key=="btnhead" || key=="headmc" ||
     key=="bosshead" || key=="beasthead" || key=="iconbtn" || key=="btnattack" ||
     key=="attackbtn" || cls.indexOf("guildbeasthead")>=0;
   var leave=key=="retreatbtn" || key=="btnretreat" || key=="escapebtn" || key=="btnescape" ||
     key=="runawaybtn" || key=="btnrunaway" || key=="fleebtn" || text=="撤退";
   var ok=key=="okbtn" || key=="btnok" || key=="confirmbtn" || key=="btnconfirm" ||
     key=="surebtn" || key=="btnsure" || key=="yesbtn" || text=="确认" || text=="确定" || text=="领取";
   if(!head && !leave && !ok) continue;
   var button:DisplayObject=null;
   var guild=false, fight=false;
   var p:DisplayObject=node;
   while(p!=null && p!=stage) {
    var type:String=untyped __global__["flash.utils.getQualifiedClassName"](p);
    type=type.toLowerCase();
    if(type.indexOf("guildbeast")>=0) guild=true;
    if(type.indexOf("battle")>=0 || type.indexOf("fight")>=0) fight=true;
    var active:flash.display.InteractiveObject=untyped __as__(p,flash.display.InteractiveObject);
    if(active!=null && active.mouseEnabled && button==null &&
       (p.hasEventListener("click") || p.hasEventListener("mouseDown") || type.indexOf("button")>=0))
     button=p;
    p=p.parent;
   }
   if(button==null) continue;
   if(untyped __in__("enabled",button) && untyped button.enabled==false) continue;
   if(ok && buttons.indexOf(button)<0) buttons.push(button);
   if(head && guild && beast && !battle) {
    if(enter!=null && enter!=button) return "unknown";
    enter=button;
   }
   if(leave && fight && battle) {
    if(retreat!=null && retreat!=button) return "unknown";
    retreat=button;
   }
  }
  var target:DisplayObject=null;
  var view="";
  var dialog=battle ? prompt : (reward!=null ? reward : rewardText);
  if(dialog!=null) {
   view=battle ? "confirm" : "reward";
   var panel:DisplayObjectContainer=untyped __as__(dialog,DisplayObjectContainer);
   if(panel==null || panel.numChildren==0) panel=dialog.parent;
   for(i in 0...5) {
    if(panel==null || panel==stage || panel.width>=stage.stageWidth*.95) break;
    for(b in buttons) if(panel.contains(b)) {
     if(target!=null && target!=b) return "unknown";
     target=b;
    }
    if(target!=null || (reward!=null && panel==reward)) break;
    panel=panel.parent;
   }
  } else if(battle) {
   view="fight";
   target=retreat;
  } else if(beast && left>=0) {
   var owner=hud.parent;
   while(owner!=null && owner!=stage) {
    var ownerType:String=untyped __global__["flash.utils.getQualifiedClassName"](owner);
    if(ownerType.toLowerCase().indexOf("guildbeast")>=0) break;
    owner=owner.parent;
   }
   if(owner==null || owner==stage) return "unknown";
   if(left==0) return "map0";
   view="map"+left;
   target=enter;
  }
  if(target==null) return "unknown";
  var box=target.getBounds(stage);
  if(box.width<4 || box.height<4 || box.width>stage.stageWidth*.4 || box.height>stage.stageHeight*.4) return "unknown";
  var point=new flash.geom.Point(box.x+box.width/2,box.y+box.height/2);
  if(point.x<0 || point.y<0 || point.x>=stage.stageWidth || point.y>=stage.stageHeight) return "unknown";
  var hits=stage.getObjectsUnderPoint(point);
  var top:DisplayObject=hits.pop();
  while(top!=null && top!=target) top=top.parent;
  if(top!=target) return "unknown";
  return view+":"+point.x+":"+point.y+":"+stage.stageWidth+":"+stage.stageHeight;
 }
 static function run(kind:String,action:String):String {
  if(kind!="beast" && kind!="fox") return "invalid";
  try {
   var appClass=lookup("base.ApplicationData");
   var scenes=lookup("world.SceneConfig");
   if(appClass==null || scenes==null) return "loading";
   var app:Dynamic=appClass.singleton;
   var self:Dynamic=app.selfInfo;
   var id:Int=app.globelInfo.sceneId;
   var dest:Int=app.globelInfo.sceneToId;
   if(id<=0 || (dest!=0 && dest!=id)) return "moving";
   var name:String=scenes.getSceneInfo(id).name;
   var beast=kind=="beast";
   var inside=beast ? (name.indexOf("抓捕")>=0 && (name.indexOf("万蛇")>=0 || name.indexOf("蛞蝓")>=0 ||
    name.indexOf("蛤蟆")>=0 || name.indexOf("巨蛇")>=0 || name.indexOf("通灵兽")>=0)) : name=="九尾入侵";
   if(inside && !beast) {
    var wb=lookup("worldBoss.model.WBModel");
    if(wb==null) return "missing";
    var phase:Int=wb.getInstance().state;
    if(phase!=1 && phase!=2) return "closed";
   }
   if(inside) {
    if(action=="controls") {
     var layer=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
     if(layer!=null) return controls(layer.singleton.stage,beast,self.isBattling);
     return "unknown";
    }
    return "inside:"+id;
   }
   if(action=="controls") return "unknown";
   if(self.isBattling || self.isInDungeon || self.isEscort || app.isFightLock) return "busy";
   var entry=lookup(beast?"guildBeast.command.RequestEnterGuildBeastDungeonCommand":"worldBoss.command.GoIntoWorldBossMapCommand");
   if(beast) {
    if(!untyped __in__("guildBeastOpenFlag",app)) return "unknown";
    if(!app.guildBeastOpenFlag) return "closed";
   } else {
    var model=lookup("worldBoss.model.WBModel");
    if(model==null) return "missing";
    var state:Int=model.getInstance().state;
    if(state!=1 && state!=2) {
     if(action=="query") {
      var query=lookup("worldBoss.command.GetWorldBossStatusCommand");
      if(query!=null) { var q:Dynamic=untyped __new__(query); q.call(); }
     }
     return "closed";
    }
   }
   if(entry==null) return "missing";
   if(action=="state" || action=="query") return "open";
   if(action!="enter" || !self.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") ||
      !self.state.getFlagByName("ACTION_CAN_TRANSPORT")) return "busy";
   var cmd:Dynamic=untyped __new__(entry);
   cmd.call();
   return "sent";
  } catch(e:Dynamic) { return "unknown"; }
 }
}
