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

 // Only return verified control points, never stage text or a callable object.
 static function controls(stage:flash.display.Stage,beast:Bool,battle:Bool):String {
  if(stage==null || stage.stageWidth<=0 || stage.stageHeight<=0) return "unknown";
  var todo:Array<DisplayObject>=[stage];
  var visited=0;
  var left=-1;
  var hud:DisplayObject=null;
  var autoLabel:DisplayObject=null;
  var digits:Array<TextField>=[];
  var titles:Array<DisplayObject>=[];
  var timers:Array<DisplayObject>=[];
  var clickable:Array<DisplayObject>=[];
  var prompt:DisplayObject=null;
  var reward:DisplayObjectContainer=null;
  var rewardText:DisplayObject=null;
  var enter:DisplayObject=null;
  var retreat:DisplayObject=null;
  var hands:DisplayObject=null;
  var health:DisplayObject=null;
  var buttons:Array<DisplayObject>=[];
  while(todo.length>0) {
   if(++visited>24000) return "stage-limit";
   var node=todo.pop();
   if(node==null || !node.visible || node.alpha<=0) continue;
   var parent:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(parent!=null) for(i in 0...parent.numChildren) todo.push(parent.getChildAt(i));
   var field:TextField=untyped __as__(node,TextField);
   var text:String=field==null ? "" : field.text;
   if(text.length>100) continue;
   text=untyped text.split(" ").join("");
   if(beast && !battle) {
    if(text.indexOf("剩余攻击次数")==0) {
     if(hud!=null) return "hud-multiple";
     hud=node;
     var suffix=text.substr("剩余攻击次数".length);
     if(suffix.charAt(0)=="：" || suffix.charAt(0)==":") suffix=suffix.substr(1);
     for(i in 0...3) if(suffix==i+"/2") left=i;
    }
    if(text=="0/2" || text=="1/2" || text=="2/2") digits.push(field);
    if(text.indexOf("副本剩余时间")==0) timers.push(node);
    if(text=="万蛇" || text=="蛞蝓" || text=="蛤蟆吉" || text=="蛤蟆文太" || text=="巨蛇") titles.push(node);
   }
   if(!beast && !battle && field!=null) {
    text=untyped text.split("　").join("").split("：").join(":");
    if(text=="自动战斗") {
     if(autoLabel!=null) return "hud-multiple";
     autoLabel=node;
    }
    if(text=="剩余次数" || text.indexOf("剩余次数:")==0) {
     if(hud!=null) return "hud-multiple";
     hud=node;
     for(i in 0...3) if(text=="剩余次数:"+i) left=i;
    }
    if(text=="0" || text=="1" || text=="2") digits.push(field);
   }
   if(battle && field!=null) {
    text=untyped text.split("\r").join("").split("\n").join("").split("　").join("");
    var labelText:String=untyped text.split("：").join(":");
    if(labelText=="手位:关" || labelText=="手位:开" || labelText=="手位") {
     if(hands!=null) return "hud-multiple";
     hands=node;
    }
    if(labelText=="血量:关" || labelText=="血量:开" || labelText=="血量") {
     if(health!=null) return "hud-multiple";
     health=node;
    }
   }
   var item:flash.display.InteractiveObject=untyped __as__(node,flash.display.InteractiveObject);
   if(item!=null && item.mouseEnabled && (node.hasEventListener("click") || node.hasEventListener("mouseDown")))
    clickable.push(node);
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
     key=="runawaybtn" || key=="btnrunaway" || key=="fleebtn" || key=="btnflee" ||
     key=="retreat" || key=="escape" || key=="runaway" || key=="quitbattlebtn" ||
     cls.indexOf("retreatbutton")>=0 || cls.indexOf("escapebutton")>=0 || text=="撤退";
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
   // Some HUD skins draw the retreat label as artwork. Require both stacked
   // switches and one enabled, square, clickable sibling below them.
   if(retreat==null && hands!=null && health!=null) {
    var a=hands.getBounds(stage), b=health.getBounds(stage);
    var gap=b.y+b.height/2-a.y-a.height/2;
    var mid=b.x+b.width/2;
    if(gap>0 && gap>=b.height*.8 && gap<=b.height*3 && Math.abs(mid-a.x-a.width/2)<gap*.4 &&
       mid>stage.stageWidth*.65 && b.y>stage.stageHeight*.55) {
     for(candidate in clickable) {
      if(untyped __in__("enabled",candidate) && untyped candidate.enabled==false) continue;
      var r=candidate.getBounds(stage);
      if(r.width<gap*1.15 || r.width>gap*3 || r.height<r.width*.62 || r.height>r.width*1.4) continue;
      var dx=r.x+r.width/2-mid, dy=r.y+r.height/2-b.y-b.height/2;
      if(Math.abs(dx)>gap*.55 || dy<gap*1.3 || dy>gap*3.5 || r.y<b.y+b.height) continue;
      var section=candidate.parent;
      while(section!=null && section!=stage && !(section.contains(hands) && section.contains(health))) section=section.parent;
      if(section==null || section==stage) continue;
      var sectionType:String=untyped __global__["flash.utils.getQualifiedClassName"](section);
      sectionType=sectionType.toLowerCase();
      if(section.width>gap*9 && sectionType.indexOf("battle")<0 && sectionType.indexOf("fight")<0) continue;
      if(retreat!=null && retreat!=candidate) return "hud-multiple";
      retreat=candidate;
     }
    }
   }
   if(retreat==null) return "no-retreat";
   view="fight";
   target=retreat;
  } else if(beast) {
   if(hud==null) return "no-label";
   var row=hud.getBounds(stage);
   var unit=row.height;
   if(unit<=0 || row.y<0 || row.y>stage.stageHeight*.4) return "no-label";
   // Some HUD skins put the red fraction in a separate text field on the same row.
   if(left<0) {
    for(digit in digits) {
     var number=digit.getBounds(stage);
     if(number.x<row.x || number.x>row.x+row.width+unit*2 ||
        Math.abs(number.y+number.height/2-row.y-unit/2)>unit*.6) continue;
     if(left>=0) return "hud-multiple";
     var value:String=untyped digit.text.split(" ").join("");
     left=value.charCodeAt(0)-48;
    }
   }
   if(left<0) return "no-count";
   var owner=hud.parent;
   while(owner!=null && owner!=stage) {
    var ownerType:String=untyped __global__["flash.utils.getQualifiedClassName"](owner);
    if(ownerType.toLowerCase().indexOf("guildbeast")>=0) break;
    owner=owner.parent;
   }
   if(owner==null || owner==stage || enter==null) {
    // Match the visible countdown and beast name in the same header. No fallback screen coordinates.
    var clock=false;
    for(timer in timers) {
     var time=timer.getBounds(stage);
     if(Math.abs(time.x-row.x)<unit*1.5 && time.y<row.y && row.y-time.y<unit*3) clock=true;
    }
    if(!clock) return "no-timer";
    if(left==0) return "map0";
    var title:DisplayObject=null;
    for(label in titles) {
     var name=label.getBounds(stage);
     if(name.x>=row.x || row.x-name.x>unit*14 || name.y>row.y || row.y-name.y>unit*5) continue;
     if(title!=null) return "hud-multiple";
     title=label;
    }
    if(title==null) return "no-title";
    var caption=title.getBounds(stage);
    var portrait:DisplayObject=null;
    for(candidate in clickable) {
     if(untyped __in__("enabled",candidate) && untyped candidate.enabled==false) continue;
     var rect=candidate.getBounds(stage);
     if(rect.width<unit*1.8 || rect.width>unit*7 || rect.height<rect.width*.7 || rect.height>rect.width*1.4) continue;
     var cx=rect.x+rect.width/2,cy=rect.y+rect.height/2;
     if(cx>=caption.x+caption.width/2 || cx<caption.x-unit*7 ||
        Math.abs(cy-row.y)>unit*1.6 || rect.x+rect.width>caption.x+caption.width/2+unit*.25) continue;
     if(portrait!=null) {
      var prior=portrait.getBounds(stage);
      if(Math.abs(prior.x+prior.width/2-cx)>unit*.3 || Math.abs(prior.y+prior.height/2-cy)>unit*.3)
       return "hud-multiple";
      if(prior.width<=rect.width) continue;
     }
     portrait=candidate;
    }
    if(portrait==null || (enter!=null && portrait!=enter)) return "no-portrait";
    enter=portrait;
   }
   if(left==0) return "map0";
   view="map"+left;
   target=enter;
  } else {
   if(hud==null) return "no-fox-count";
   var row=hud.getBounds(stage);
   var unit=row.height;
   if(unit<=0 || row.y<0 || row.y>stage.stageHeight*.6) return "no-fox-count";
   if(left<0) {
    for(digit in digits) {
     var number=digit.getBounds(stage);
     if(number.x<row.x || number.x>row.x+row.width+unit*2 ||
        Math.abs(number.y+number.height/2-row.y-unit/2)>unit*.6) continue;
     if(left>=0) return "hud-multiple";
     var value:String=untyped digit.text.split(" ").join("");
     left=value.charCodeAt(0)-48;
    }
   }
   if(left<0) return "no-fox-count";
   if(left==0) return "fox0";
   if(autoLabel==null) return "no-auto";
   var label=autoLabel.getBounds(stage);
   if(label.x>=row.x || row.x-label.x>unit*10 ||
      Math.abs(label.y+label.height/2-row.y-unit/2)>unit*.65) return "no-auto";
   // Some skins include the caption in the checkbox, others use a separate square.
   // Match only an enabled switch in the same HUD row. Never guess a frame number.
   for(candidate in clickable) {
    if(untyped __in__("enabled",candidate) && untyped candidate.enabled==false) continue;
    var rect=candidate.getBounds(stage);
    var center=rect.y+rect.height/2;
    if(rect.width<unit*.5 || rect.width>unit*8 || rect.height<unit*.5 || rect.height>unit*3 ||
       Math.abs(center-label.y-label.height/2)>unit*.65 ||
       rect.x>=label.x || label.x-rect.x>unit*3 || rect.x+rect.width>row.x+unit*.5) continue;
    var section=candidate.parent;
    while(section!=null && section!=stage && !(section.contains(autoLabel) && section.contains(hud))) section=section.parent;
    if(section==null || section==stage) continue;
    var selection=checked(candidate);
    if(selection<0) continue;
    if(target!=null) return "hud-multiple";
    target=candidate;
    view=(selection==1 ? "foxOn" : "foxOff")+left;
   }
   if(target==null) return "auto-unknown";
  }
  if(target==null) return view=="confirm" ? "no-confirm" : "unknown";
  var box=target.getBounds(stage);
  if(box.width<4 || box.height<4 || box.width>stage.stageWidth*.4 || box.height>stage.stageHeight*.4) return "unknown";
  var point=new flash.geom.Point(box.x+box.width/2,box.y+box.height/2);
  var foxRetreat=!beast && battle && view=="fight";
  // Portrait and fox artwork use only the verified center. Ignore passive
  // decoration, but never click through a different interactive receiver.
  var foxToggle=!beast && !battle;
  var centerOnly=view=="map1" || view=="map2" || foxRetreat || foxToggle;
  var offsets=[0,0,-1,0,1,0,0,-1,0,1];
  var points="";
  for(i in 0...(centerOnly ? 1 : 5)) {
   point.x=box.x+box.width*(.5+offsets[i*2]*.23);
   if(foxToggle) point.x=box.x+Math.min(box.width,box.height)/2;
   point.y=box.y+box.height*(.5+offsets[i*2+1]*.23);
   if(point.x<=0 || point.y<=0 || point.x>=stage.stageWidth || point.y>=stage.stageHeight) continue;
   var hits=stage.getObjectsUnderPoint(point);
   while(hits.length>0) {
    var leaf:DisplayObject=hits.pop();
    var receiver:flash.display.InteractiveObject=null;
    var inTarget=false;
    var hidden=false;
    var modal=false;
    var cursor:DisplayObject=leaf;
    while(cursor!=null && cursor!=stage) {
     if(!cursor.visible || cursor.alpha<=0){hidden=true;break;}
     if(centerOnly && !inTarget && cursor!=target) {
      var layerType:String=untyped __global__["flash.utils.getQualifiedClassName"](cursor);
      var tag=layerType.toLowerCase()+" "+(cursor.name==null ? "" : cursor.name.toLowerCase());
      if(tag.indexOf("dialog")>=0 || tag.indexOf("modal")>=0 || tag.indexOf("alert")>=0 ||
         tag.indexOf("messagebox")>=0 || tag.indexOf("popupwindow")>=0) modal=true;
     }
     var container:DisplayObjectContainer=untyped __as__(cursor,DisplayObjectContainer);
     if(receiver==null || (container!=null && !container.mouseChildren)) {
      receiver=untyped __as__(cursor,flash.display.InteractiveObject);
      inTarget=false;
     }
     if(cursor==target) inTarget=true;
     cursor=cursor.parent;
    }
    if(hidden) continue;
    if(modal && !inTarget) return foxToggle ? "auto-dialog" : foxRetreat ? "retreat-dialog" : "portrait-dialog";
    if(receiver==null || !receiver.mouseEnabled) continue;
    if(inTarget) {
     if(points!="") points+=";";
     points+=point.x+":"+point.y;
    }
    break;
   }
  }
  if(points=="") return "covered";
  return view+":"+stage.stageWidth+":"+stage.stageHeight+";"+points;
 }
 static function checked(button:DisplayObject):Int {
  var found=-1;
  for(key in ["selected","checked","isSelected","isChecked"]) {
   if(!untyped __in__(key,button)) continue;
   var value:Dynamic=untyped button[key];
   if(untyped __typeof__(value)!="boolean") continue;
   var state=value ? 1 : 0;
   if(found>=0 && found!=state) return -1;
   found=state;
  }
  return found;
 }
 static function foxScene(name:String):Bool {
  return name=="九尾入侵" || name=="九尾入侵的木叶";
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
    name.indexOf("蛤蟆")>=0 || name.indexOf("巨蛇")>=0 || name.indexOf("通灵兽")>=0)) : foxScene(name);
   // The official map can already be loaded during preparation while WBModel is stale.
   // Entry from outside still requires an open event. Actions inside verify the HUD.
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
  } catch(e:Dynamic) { return action=="controls" ? "control-error" : "unknown"; }
 }
}
