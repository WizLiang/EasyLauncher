// Launcher-only adapter. Use the game's own controls and fixed, typed queries.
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
 static function controls(stage:flash.display.Stage,beast:Bool,battle:Bool,request:String=""):String {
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
  var matchedHeader=false;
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
   // Rules, offers and unrelated dialogs can mention rewards as well.
   if(beast && !battle && text.indexOf("奖励")>=0 &&
      text.indexOf("你们完成了与通灵兽的切磋")==0) {
    if(rewardText!=null) return "unknown";
    rewardText=node;
   }
   var key:String=node.name==null ? "" : node.name.toLowerCase();
   var cls:String=untyped __global__["flash.utils.getQualifiedClassName"](node);
   cls=cls.toLowerCase();
   if(beast && !battle && cls.indexOf("guildbeast")>=0 &&
      (cls.indexOf("rewardpanel")>=0 || cls.indexOf("resultpanel")>=0)) {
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
     key=="surebtn" || key=="btnsure" || key=="yesbtn" || (key=="yes" && battle) || text=="确认" || text=="确定" || text=="领取";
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
  var actionPanel:DisplayObjectContainer=null;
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
    if(target!=null){actionPanel=panel;break;}
    if(reward!=null && panel==reward) break;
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
    matchedHeader=true;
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
  // Portrait artwork may have a transparent center. Probe inside this
  // same control, checking the top mouse receiver at each point.
  var foxToggle=!beast && !battle;
  var isPortrait=view=="map1" || view=="map2";
  var beastRetreat=beast && battle && view=="fight";
  var beastPanel=beast && actionPanel!=null && (view=="confirm" || view=="reward");
  var dispatchable=isPortrait || beastRetreat;
  var centerOnly=foxRetreat || foxToggle;
  var blocked=false;
  var direct=false;
  var obstacle="layer";
  var sprite:flash.display.Sprite=untyped __as__(target,flash.display.Sprite);
  var eventType=target.hasEventListener("click") ? "click" : target.hasEventListener("mouseDown") ? "mouseDown" : "";
  var offsets=[0,0,-1,0,1,0,0,-1,0,1];
  var points="";
  var competing=false;
  var clearPanelCenter=false;
  if(beastPanel && eventType!=""){
   if(!available(target))return view+"-disabled";
   // A passive foreground layer may appear when the window loses focus.
   // It must not replace the real button as the native event recipient.
   var conflict=confirmConflict(stage,target,true,view);
   if(conflict!="" && conflict!="not-hit")return conflict;
   clearPanelCenter=conflict=="";
  }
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
    var hitArea=false;
    var hidden=false;
    var modal=false;
    var cursor:DisplayObject=leaf;
    while(cursor!=null && cursor!=stage) {
     if(dispatchable && sprite!=null && sprite.hitArea==cursor) hitArea=true;
     if(!cursor.visible || cursor.alpha<=0){hidden=true;break;}
     // The dialog that owns the button is not a competing modal.
     var owner:DisplayObjectContainer=untyped __as__(cursor,DisplayObjectContainer);
     var promptAncestor=beastPanel && owner!=null && owner.contains(actionPanel);
     if((centerOnly || dispatchable || beastPanel) && !promptAncestor && !inTarget && cursor!=target) {
      var layerType:String=untyped __global__["flash.utils.getQualifiedClassName"](cursor);
      var tag=layerType.toLowerCase()+" "+(cursor.name==null ? "" : cursor.name.toLowerCase());
      if(tag.indexOf("dialog")>=0 || tag.indexOf("modal")>=0 || tag.indexOf("alert")>=0 ||
         tag.indexOf("messagebox")>=0 || tag.indexOf("popupwindow")>=0) modal=true;
     }
     if(receiver==null || (owner!=null && !owner.mouseChildren)) {
      receiver=untyped __as__(cursor,flash.display.InteractiveObject);
      inTarget=false;
     }
     if(cursor==target) inTarget=true;
     cursor=cursor.parent;
    }
    if(hidden) continue;
    if(modal && !inTarget) return beastPanel ? view+"-dialog" :
     foxToggle ? "auto-dialog" : (foxRetreat || beastRetreat) ? "retreat-dialog" : "portrait-dialog";
    // A Sprite's assigned hitArea can be a separate mouse-disabled sibling.
    if(hitArea && eventType!="") { direct=true;break; }
    if(receiver==null || !receiver.mouseEnabled) continue;
    if(inTarget) {
     if(points!="") points+=";";
     points+=point.x+":"+point.y;
    } else {
     blocked=true;
     if(actionPanel!=null){
      var layer:DisplayObject=receiver;
      while(layer!=null && layer!=actionPanel){
       if(layer.hasEventListener("click") || layer.hasEventListener("mouseDown")) competing=true;
       layer=layer.parent;
      }
      if(layer!=actionPanel)competing=true;
     }
     // A verified header may draw the art and counter in different layers.
     // Dispatch to the portrait itself, never to the object over it.
     if(eventType=="") obstacle="listener";
     else if(receiver==hud) obstacle="label";
     else if(dispatchable) {
      var section=target.parent;
      while(section!=null && section!=stage && !section.contains(receiver)) section=section.parent;
      var other:DisplayObject=receiver;
      while(other!=null && other!=section && other!=stage &&
            !other.hasEventListener("click") && !other.hasEventListener("mouseDown")) other=other.parent;
      if(other!=null && other!=section) {
       // A broad scene layer can listen for map clicks behind a transparent
       // portrait. Never direct a physical click to that layer.
       var bounds=other.getBounds(stage);
       var background=bounds.width>=stage.stageWidth*.8 && bounds.height>=stage.stageHeight*.8;
       obstacle=background ? "scene" : (other==receiver ? "button" : "ancestor");
       if(matchedHeader && background && other!=receiver && !receiver.hasEventListener("click") &&
          !receiver.hasEventListener("mouseDown")) direct=true;
      } else if(other==section && section!=null && (matchedHeader || receiver!=section)) {
       // Named guild portraits can sit behind a passive layer separate
       // from the counter. The walk above excluded competing listeners.
       direct=true;
      } else obstacle=receiver==section ? "parent" : "layer";
     }
    }
    break;
   }
   if(isPortrait && points!="") break;
  }
  // The defeat warning is part of the battle HUD, not a clickable overlay.
  // A unique button in the verified prompt can receive its own event even
  // when the game routes hit testing to the panel instead of that button.
  var panelAction=(view=="confirm" && prompt!=null) || (view=="reward" && (reward!=null || clearPanelCenter));
  if(actionPanel!=null && competing && !clearPanelCenter)return beastPanel ? view+"-covered" : "covered";
  var retry=request=="retry-reward" && beastPanel && view=="reward" && !battle;
  if(eventType!="" && (points!="" || direct || panelAction) &&
     (request=="controls" || request=="press-"+view+"-"+eventType || retry)) {
   if(request=="controls")return "flash-"+eventType+"-"+view;
   if(beastPanel && view=="reward" && !sameReward(actionPanel,target,eventType,retry))return "reward-changed";
   target.dispatchEvent(new flash.events.MouseEvent(eventType,true,false,box.width/2,box.height/2,null,false,false,false,eventType=="mouseDown"));
   return "sent";
  }
  if(dispatchable && points=="" && direct) {
   return "direct-"+eventType+"-"+view+":"+stage.stageWidth+":"+stage.stageHeight+";"+(box.x+box.width/2)+":"+(box.y+box.height/2);
  }
  if(isPortrait && points=="") return blocked ? "portrait21-"+(matchedHeader?"layout":"named")+"-"+obstacle : "portrait-empty";
  if(points=="") return beastPanel ? view+"-covered" : "covered";
  return view+":"+stage.stageWidth+":"+stage.stageHeight+";"+points;
 }
 // Weak keys do not keep a dismissed panel (or the stage) alive between fights.
 static var rewardTargets:flash.utils.Dictionary;
 static var nativeReward:Bool;
 static function sameReward(panel:DisplayObject,button:DisplayObject,event:String,retry:Bool):Bool {
  if(panel==null)return false;
  if(retry)return rewardTargets!=null && untyped rewardTargets[panel]=="panel" &&
   (button==null ? nativeReward : !nativeReward && untyped rewardTargets[button]==event);
  rewardTargets=new flash.utils.Dictionary(true);
  untyped rewardTargets[panel]="panel";
  nativeReward=button==null;
  if(button!=null)untyped rewardTargets[button]=event;
  return true;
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
 static function beastScene(name:String):Bool {
  // The head reads 蛤蟆文太, but the map is 抓捕文太（木叶）.
  return name!=null && name.indexOf("抓捕")>=0 && (name.indexOf("万蛇")>=0 ||
   name.indexOf("蛞蝓")>=0 || name.indexOf("蛤蟆")>=0 || name.indexOf("文太")>=0 ||
   name.indexOf("巨蛇")>=0 || name.indexOf("通灵兽")>=0);
 }
 // Only the unique, visible leave button of the verified world-boss map.
 // No coordinates, generic confirmation buttons or paid controls.
 static function leaveFox(stage:flash.display.Stage,main:DisplayObject):String {
  if(stage==null || main==null)return "missing";
  var todo:Array<DisplayObject>=[main];
  var target:DisplayObject=null;
  var count=0;
  while(todo.length>0){
   if(++count>24000)return "missing";
   var node=todo.pop();
   if(node==null || !node.visible || node.alpha<=0)continue;
   var container:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(container!=null)for(i in 0...container.numChildren)todo.push(container.getChildAt(i));
   var field:TextField=untyped __as__(node,TextField);
   if(field==null || field.text!="离开" || field.type==flash.text.TextFieldType.INPUT)continue;
   var button:DisplayObject=node;
   for(i in 0...4){
    if(button==null || button==main || button==stage)break;
    if(button.hasEventListener("click") && available(button)){
     if(target!=null && target!=button)return "missing";
     target=button;
     break;
    }
    button=button.parent;
   }
  }
  if(target==null)return "missing";
  if(!topHit(stage,target))return "waiting";
  target.dispatchEvent(new flash.events.MouseEvent("click",true,false));
  return "sent";
 }
 static function topHit(stage:flash.display.Stage,target:DisplayObject):Bool {
  if(stage==null || target==null)return false;
  var box=target.getBounds(stage);
  var hits=stage.getObjectsUnderPoint(new flash.geom.Point(box.x+box.width/2,box.y+box.height/2));
  var top:DisplayObject=hits.length==0 ? null : hits[hits.length-1];
  while(top!=null && top!=target)top=top.parent;
  return top==target;
 }
 static function foxScene(name:String):Bool {
  return name=="九尾入侵" || name=="九尾入侵的木叶";
 }
 static function captureWindow(booked:Float,server:Float,left:Float,difficulty:Int):String {
  if(booked==0) return "closed";
  if(!(booked>0 && server>0)) return "unknown";
  if(server<=booked) return "planned";
  if(left<=0) return "ended";
  return left>0 && (difficulty==1 || difficulty==2) ? "open" : "unknown";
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
   if(panelScene!=id || (dest!=0 && dest!=id))panelScene=0;
   if(id<=0 || (dest!=0 && dest!=id)) return "moving";
   var name:String=scenes.getSceneInfo(id).name;
   var beast=kind=="beast";
   var inside=beast ? beastScene(name) || (name!=null && name.indexOf("抓捕")>=0 && verifiedBeastPanel(id,self.isBattling)) : foxScene(name);
   if(beast && (action.indexOf("return-state:")==0 || action.indexOf("home:")==0))
    return returnFromBeast(app,action,id,name,inside);
   // The official map can already be loaded during preparation while WBModel is stale.
   // Entry from outside still requires an open event. Actions inside verify the HUD.
   if(inside) {
   // Both activities mount the same BattleView. Resolve it again for every event.
   if(!beast && self.isBattling && (action=="controls" || action=="auto:"+id || action.indexOf("press-")==0))
    return beastControl(app,id,action,true);
   if(!beast && (action=="leave:"+id+":retreat" || action=="leave:"+id+":end")){
    if(self.isBattling || app.isFightLock)return "busy";
    var manager=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
    if(manager==null)return "missing";
    var stage:flash.display.Stage=manager.singleton.stage;
    var hud=controls(stage,false,false,"controls");
    if(hud!="fox0" && (action!="leave:"+id+":retreat" ||
       (hud!="flash-click-foxOff1" && hud!="flash-mouseDown-foxOff1" &&
        hud!="flash-click-foxOn1" && hud!="flash-mouseDown-foxOn1")))return "waiting";
    return leaveFox(stage,layerOf("MAIN_UI"));
   }
   if(beast && action=="retry-reward:"+id){
    if(self.isBattling || app.isFightLock || rewardTargets==null)return "unknown";
    if(nativeReward)return beastControl(app,id,action);
    var manager=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
    if(manager==null)return "missing";
    return controls(manager.singleton.stage,true,false,"retry-reward");
   }
   if(beast && action=="leave:"+id){
    if(self.isBattling)return "unknown";
    if(app.isFightLock)return "busy";
    var quota=beastControl(app,id,"inspect:"+id);
    if(quota=="missing" || quota=="no-count"){
     // The box scan succeeded but this skin only exposes the counter on stage.
     var manager=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
     if(manager==null)return "missing";
     quota=controls(manager.singleton.stage,true,false,"controls");
    }
    if(quota!="map0")return "unknown";
    var exit=lookup("guildBeast.command.RequestLeaveGuildBeastDungeonCommand");
    if(exit==null)return "missing";
    untyped __new__(exit).call();
    leftBeast=id;
    leftAt=flash.Lib.getTimer();
    landing=0;
    goingHome=false;
    return "sent";
   }
   if(beast && (action.indexOf("inspect:")==0 || action.indexOf("activate:")==0 || action.indexOf("auto:")==0))
    return beastControl(app,id,action);
    var press=action.split(":");
    if(action=="controls" || (press.length==2 && press[1]==""+id && press[0].indexOf("press-")==0)) {
     var layer=lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
     if(layer!=null) return controls(layer.singleton.stage,beast,self.isBattling,action.split(":")[0]);
     return "unknown";
    }
    return "inside:"+id;
   }
   if(action=="controls") return "unknown";
   if(self.isBattling || self.isInDungeon || self.isEscort || app.isFightLock) return "busy";
   var entry=lookup(beast?"guildBeast.command.RequestEnterGuildBeastDungeonCommand":"worldBoss.command.GoIntoWorldBossMapCommand");
   if(beast) {
    var status=captureStatus(app,action=="booking");
    if(status!="open")return status;
    if(action=="booking" || action=="booking-result")return entry==null ? "missing" : "booked";
   if(action.indexOf("formation:")==0){
    var index=action.charCodeAt(10)-49;
    if(action.length!=11 || index<0 || index>7)return "invalid";
    var desired=[0,1,2,5,6,7,3,4][index];
    var selected=app.getModel(lookup("def.ModelDef").NINJA_SELF).getFormation(0);
    if(selected.formationIndex==desired)return "ready";
    var switcher=lookup("ninja.command.RequestSwitchFormationCommand");
    var cmd:Dynamic=untyped __new__(switcher);
    cmd.reqIndex=desired;
    formationTarget=selected;
    formationCommand=cmd;
    cmd.addEventListener("finish",formationDone);
    cmd.addEventListener("faild",formationDone);
    cmd.call();
    return "sent";
   }
   if(action.indexOf("selected:")==0){
    var active=app.getModel(lookup("def.ModelDef").NINJA_SELF).getFormation(0);
    return active.formationIndex==[0,1,2,5,6,7,3,4][action.charCodeAt(9)-49]?"ready":"pending";
   }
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
   // As on the capture page, select the route from this booking only on entry.
   if(beast) app.guildBeastMMDungeonOpenFlag=booking.multi;
   var cmd:Dynamic=untyped __new__(entry);
   cmd.call();
   return "sent";
  } catch(e:Dynamic) { return action=="controls" ? "control-error" : "unknown"; }
 }
 // Only follow a confirmed dungeon exit to its first stable landing map.
 static var leftBeast:Int=0;
 static var leftAt:Int=0;
 static var landing:Int=0;
 static var goingHome:Bool=false;
 static function returnFromBeast(app:Dynamic,action:String,id:Int,name:String,inside:Bool):String {
  var elapsed=flash.Lib.getTimer()-leftAt;
  var travel=action=="home:"+leftBeast+":"+id;
  if(leftBeast<=0 || elapsed<0 || elapsed>45000 || (!travel && action!="return-state:"+leftBeast))
   return "unknown";
  var self=app.selfInfo;
  if(self.isBattling || self.isEscort || self.teamId>0)return "unknown";
  if(id==leftBeast || self.isInDungeon || app.isFightLock)return "waiting";
  if(inside || name==null || name=="" || name.indexOf("抓捕")>=0)return "unknown";
  if(!self.state.getFlagByName("ACTION_CAN_WALK") || !self.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") ||
     !self.state.getFlagByName("ACTION_CAN_TRANSPORT"))return "waiting";
  if(name.indexOf("木叶村")==0){leftBeast=0;return "village";}
  if(landing!=0 && landing!=id)return "unknown";
  var boxes=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager").showingList;
  if(boxes==null)return "unknown";
  var k=0;
  while(untyped __has_next__(boxes,k)){
   var box:Dynamic=untyped __foreach__(boxes,k);
   if(box!=null && box.isShow && box.stage!=null && box.visible)return "waiting";
  }
  if(!travel){landing=id;return "outside:"+id;}
  if(goingHome || landing!=id)return "unknown";
  var home=lookup("player.commands.RequestGohomeCommand");
  if(home==null)return "missing";
  goingHome=true;
  untyped __new__(home).call();
  return "sent";
 }
 // guildBeastOpenFlag enables the feature, not a particular guild's event.
 // Only "booking" may start the guild activity list's read-only query. A state
 // read, formation change or entry never starts a query or trusts an old reply.
 static var booking:Dynamic;
 static function clearBooking() {
  var old=booking;
  booking=null;
  if(old!=null && old.listener!=null)old.client.removeMessage(old.key,old.listener);
 }
 static function captureStatus(app:Dynamic,query:Bool):String {
  var guild=lookup("guild.GuildUtils");
  if(guild==null || !untyped __in__("guildBeastOpenFlag",app))return "unknown";
  if(!app.guildBeastOpenFlag || !guild.hasGuild()) {
   clearBooking();
   return "closed";
  }
  var self=app.selfInfo;
  var group=self.guild.guildId.toString();
  var now=flash.Lib.getTimer();
  if(booking!=null) {
   var age=now-booking.at;
   if(booking.player==self && booking.group==group && age>=0 && age<booking.ttl)
    return booking.status;
   clearBooking();
  }
  if(!query)return "unverified";
  var client=lookup("base.ProtocalUtil").instance;
  var key=lookup("def.ProtocolCmdDef").CMD_ZONE_GUILD_BEAST_CAPTURE_BOOKING;
  var requestClass=lookup("serverProto.guild.ProtoGuildBeastCaptureBookingRequest");
  var responseClass=lookup("serverProto.guild.ProtoGuildBeastCaptureBookingResponse");
  var type=lookup("serverProto.guild.ProtoGuildBeastCaptureBookingType").PROTO_GUILD_BEAST_CAPTURE_BOOKING_TYPE_QUERY;
  if(client==null || key==null || requestClass==null || responseClass==null || type==null)return "unknown";
  var request:Dynamic=untyped __new__(requestClass);
  request.type=type;
  var ticket:Dynamic={player:self,group:group,at:now,ttl:6500,status:"pending",client:client,key:key};
  booking=ticket;
  ticket.listener=function(reply:Dynamic) {
   if(booking!=ticket)return;
   ticket.listener=null;
   ticket.status="unknown";
   try {
    var elapsed=flash.Lib.getTimer()-now;
    if(elapsed<0 || elapsed>=ticket.ttl || app.selfInfo!=self || self.guild.guildId.toString()!=group ||
       reply==null || reply.error!=0 || reply.serverMessage==null)return;
    var data=reply.serverMessage;
    var status=captureWindow(data.captureBookingTimes,data.serverTime,data.captureEndSec,data.difficulty);
    if(status=="open") {
     if(untyped __typeof__(data.useMmDungeon)!="boolean")return;
     ticket.multi=data.useMmDungeon;
     ticket.ttl=Math.min(20000,1000.0*data.captureEndSec);
     if(elapsed>=ticket.ttl)return;
    }
    ticket.status=status;
   } catch(_:Dynamic) { ticket.status="unknown"; }
  };
  try {
   client.sendMessageAndRsp(key,request,responseClass,ticket.listener,null,true,2);
  } catch(_:Dynamic) {
   clearBooking();
   return "unknown";
  }
  return ticket.status;
 }
 static var formationTarget:Dynamic;
 static var formationCommand:Dynamic;
 static function formationDone(e:Dynamic){
  var cmd=e.currentTarget;
  cmd.removeEventListener("finish",formationDone);
  cmd.removeEventListener("faild",formationDone);
  if(cmd!=formationCommand)return;
  var selected=formationTarget;
  formationCommand=null;
  formationTarget=null;
  if(e.type!="finish" || (untyped __in__("ecode",cmd) && cmd.ecode!=0) ||
     (untyped __in__("errorCode",cmd) && cmd.errorCode!=0))return;
  var app=lookup("base.ApplicationData").singleton;
  if(app.getModel(lookup("def.ModelDef").NINJA_SELF).getFormation(0)==selected)
   selected.formationIndex=cmd.reqIndex;
 }
 static function childOf(group:Dynamic,qualified:String):Dynamic {
  if(group==null)return null;
  var count:Int=group.numChildren;
  if(count>1500)return null;
  var result:Dynamic=null;
  for(i in 0...count){
   var node:Dynamic=group.getChildAt(i);
   if(node.visible && untyped __global__["flash.utils.getQualifiedClassName"](node)==qualified){
    if(result!=null)return null;
    result=node;
   }
  }
  return result;
 }
 static function layerOf(key:String):Dynamic {
  var prefix="com.tencent.morefun.naruto.plugin.ui.layer.";
  var layers=lookup(prefix+"LayerManager");
  var defs=lookup(prefix+"def.LayerDef");
  // Dynamic indexing on a Flash class can throw even when its static
  // fields are present. Read only the two layers this adapter uses.
  if(layers==null || layers.singleton==null || defs==null)return null;
  var name:Dynamic=key=="MAIN_UI" ? defs.MAIN_UI : (key=="FIGHT_UI" ? defs.FIGHT_UI : null);
  return name==null ? null : layers.singleton.findLayerByName(name);
 }
 static function battleComponent(app:Dynamic,key:String):Dynamic {
  var name="com.tencent.morefun.naruto.plugin.battle."+key;
  var local=lookup(name);
  if(local!=null)return local;
  var plugin=app.getPluginInfo(lookup("def.PluginDef").BATTLE);
  return plugin!=null && plugin.domain!=null && plugin.domain.hasDefinition(name) ? plugin.domain.getDefinition(name) : null;
 }
 static function displayed(node:Dynamic):Bool {
  if(node==null || node.stage==null)return false;
  while(node!=null){
   if(!node.visible || node.alpha<=0)return false;
   node=node.parent;
  }
  return true;
 }
 static function available(node:Dynamic):Bool {
  if(!displayed(node) || !node.mouseEnabled ||
    (untyped __in__("disable",node) && node.disable) || (untyped __in__("enabled",node) && !node.enabled))return false;
  return true;
 }
 // Only an actual guild beast HUD can identify an unfamiliar map.
 // During a fight the HUD is detached, so retain that identity for this scene only.
 static var panelScene:Int;
 static function verifiedBeastPanel(id:Int,battling:Bool):Bool {
  if(battling)return id>0 && panelScene==id;
  panelScene=0;
  try {
   var info=childOf(layerOf("MAIN_UI"),"com.tencent.morefun.naruto.plugin.guildBeast.view.scene::GuildBeastSceneBeastInfo");
   if(info==null || info.stage==null || info.numChildren==0 || info.getBeastId()<=0)return false;
   var ui=info.getChildAt(0);
   var count:String=untyped ui.timeUI.remainderAttackNumTxt.text.split(" ").join("");
   if(count!="0/2" && count!="1/2" && count!="2/2")return false;
   panelScene=id;
   return true;
  }catch(_:Dynamic){return false;}
 }
 // Distinguish an independent button from passive artwork. This only
 // vetoes conflicting controls. Only the verified button receives the event.
 static function confirmConflict(stage:flash.display.Stage,button:DisplayObject,requireHit:Bool=false,view:String="confirm"):String {
  var box=button.getBounds(stage);
  if(!(box.width>0 && box.height>0))return view+"-disabled";
  var point=new flash.geom.Point(box.x+box.width/2,box.y+box.height/2);
  var hits=stage.getObjectsUnderPoint(point);
  while(hits.length>0){
   var leaf:DisplayObject=hits.pop();
   var receiver:flash.display.InteractiveObject=null;
   var cursor:DisplayObject=leaf;
   var hidden=false;
   while(cursor!=null && cursor!=stage){
    if(!cursor.visible || cursor.alpha<=0){hidden=true;break;}
    var group:DisplayObjectContainer=untyped __as__(cursor,DisplayObjectContainer);
    if(receiver==null || (group!=null && !group.mouseChildren))
     receiver=untyped __as__(cursor,flash.display.InteractiveObject);
    cursor=cursor.parent;
   }
   if(hidden || receiver==null || !receiver.mouseEnabled)continue;
   cursor=receiver;
   while(cursor!=null && cursor!=stage){
    if(cursor==button)return "";
    var ancestor:DisplayObjectContainer=untyped __as__(cursor,DisplayObjectContainer);
    if(ancestor!=null && ancestor.contains(button))break;
    if(cursor.hasEventListener("click") || cursor.hasEventListener("mouseDown") || cursor.hasEventListener("mouseUp")){
     var parent:DisplayObjectContainer=untyped __as__(button,DisplayObjectContainer);
     return view+(parent!=null && parent.contains(cursor) ? "-child" : "-covered");
    }
    cursor=cursor.parent;
   }
   // A passive sibling must not hide an interactive layer beneath it.
  }
  return requireHit ? "not-hit" : "";
 }
 // Only the active battle HUD's own yes button. Decorative effects
 // are not blockers, but never click through a separate game dialog.
 static function beastPrompt(ui:Dynamic,area:Dynamic,ask:Dynamic,button:Dynamic,boxes:Dynamic):String {
  if(button==null || !ui.contains(area) || !area.contains(ask) || !ask.contains(button))return "confirm-detached";
  if(!available(button))return "confirm-disabled";
  if(boxes==null)return "confirm-unknown";
  var k=0;
  while(untyped __has_next__(boxes,k)){
   var other:Dynamic=untyped __foreach__(boxes,k);
   if(other!=null && other!=ask && other.isShow && other.stage!=null && other.visible)
    return "confirm-dialog";
  }
  return confirmConflict(button.stage,button);
 }
 static function beastControl(app:Dynamic,id:Int,request:String,fox:Bool=false):String {
  var game="com.tencent.morefun.naruto.plugin.";
  var scene=game+"guildBeast.view.scene::";
  var battle=app.getModel(lookup("def.ModelDef").BATTLE);
  if(battle==null || battle.isWatch)return "unknown";
  var button:Dynamic=null;
  var view="";
  var hp="";
  var reward:Dynamic=null;
  if(!app.selfInfo.isBattling){
   var boxes=lookup(game+"ui.box.BoxManager").showingList;
   if(boxes==null)return "unknown";
   var otherBox=false;
   var k=0;
   while(untyped __has_next__(boxes,k)){
    var panel:Dynamic=untyped __foreach__(boxes,k);
    if(panel==null || !panel.isShow)continue;
    var type:String=untyped __global__["flash.utils.getQualifiedClassName"](panel);
    if(type==scene+"GuildBeastSceneRewardPanel"){
     if(reward!=null && reward!=panel)return "reward-ambiguous";
     reward=panel;
    }else if(panel.stage!=null && panel.visible)otherBox=true;
   }
   if(otherBox)return reward==null ? "portrait-dialog" : "reward-dialog";
   if(reward!=null){
    if(!displayed(reward) || untyped __typeof__(reward.close)!="function")
     return "reward-disabled";
    view="reward";
   }
   else{
    var info=childOf(layerOf("MAIN_UI"),scene+"GuildBeastSceneBeastInfo");
    if(info==null || info.numChildren==0 || !(untyped __in__("getBeastId",info)) || info.getBeastId()<=0)return "missing";
    var ui=info.getChildAt(0);
    if(ui==null || !(untyped __in__("timeUI",ui)) || ui.timeUI==null)return "missing";
    var timer:Dynamic=ui.timeUI;
    if(!(untyped __in__("remainderAttackNumTxt",timer)) || timer.remainderAttackNumTxt==null)return "no-count";
    var count:String=untyped timer.remainderAttackNumTxt.text.split(" ").join("");
    if(count=="0/2")return "map0";
    if(count!="1/2" && count!="2/2")return "no-count";
    view="map"+count.charAt(0);
    var clock:String=(untyped __in__("remainTimeTf",timer)) && timer.remainTimeTf!=null ? timer.remainTimeTf.text : null;
    if(clock==null || clock.indexOf(":")<0 || untyped clock.split(":").join("").split("0").join("")=="")
     return view=="map2" ? "no-timer:map2" : "no-timer";
    // A readable quota does not imply that this skin exposes a clickable
    // head. Keep this observation separate from permission to attack.
    try {
     button=ui.bossUI.head;
     if(request=="inspect:"+id && !available(button))return "hud:"+view+":";
    }catch(_:Dynamic){
     if(request=="inspect:"+id)return "hud:"+view+":";
     return "unknown";
    }
   }
  }else{
   var fight=childOf(layerOf("FIGHT_UI"),game+"battle.view::BattleView");
   var ui=childOf(fight,"ui.battle::BattleViewUI");
   if(ui==null || ui.giveUpArea==null)return "no-retreat";
   var area=ui.giveUpArea;
   // The battle model can be loading while the beast confirmation is
   // already displayed. The retreat request itself still requires it.
   var data:Dynamic=null;
   if(fox || !area.exitAskPanel.visible){
    data=battleComponent(app,"data.BattleData");
    if(data==null || data.singleton==null)return "loading";
   }
   if(area.exitAskPanel.visible){
    view="confirm";button=area.exitAskPanel.yes;
    if(!fox){
     var manager=lookup(game+"ui.box.BoxManager");
     var blocked=beastPrompt(ui,area,area.exitAskPanel,button,manager==null?null:manager.showingList);
     if(blocked!="")return blocked;
    }
   }else{
    if(data.singleton.fightState!=data.FIGHT_STATE_FIGHTING)return "loading";
    view="fight";
    button=childOf(area,game+"ui.base::BaseButton");
    if(!fox)hp=ui.theirs.mainPlayer.hptxt.txt.text;
   }
  }
  if(reward==null && !available(button))return view=="fight"?"no-retreat":"unknown";
  if(fox){
   if(view!="fight" && view!="confirm")return "unknown";
   if(!topHit(button.stage,button))return "covered";
   if(request=="controls")return "flash-click-"+view;
   if(request=="press-"+view+"-click:"+id){
    button.dispatchEvent(new flash.events.MouseEvent("click",true));
    return "sent";
   }
   if(request!="auto:"+id)return "unknown";
  }
  if(request=="inspect:"+id)return "native:"+view+":"+hp;
  if(request=="auto:"+id && view=="fight"){
   var types=battleComponent(app,"data.BattleTypeGroup");
   if(types==null)return "loading";
   if(fox && !types.isEnableAutoType(battle.type))return "unsupported";
   if(types.isEnableAutoType(battle.type) && !types.getAutoStatus(battle.type)){
    var auto=battleComponent(app,"command.RequestAutoFightCommand");
    if(auto==null && fox)return "missing";
    if(auto!=null)untyped __new__(auto).call();
   }
   if(fox)return "sent";
   if(types.isEnableSpeedType(battle.type) && !battleComponent(app,"data.BattleData").singleton.isSpeedUp){
    var speed=battleComponent(app,"command.SendSpeedMessageCommand");
    if(speed!=null)untyped __new__(speed,1).call();
   }
   return "sent";
  }
  var retry=request=="retry-reward:"+id && reward!=null;
  if(!retry && request!="activate:"+id+":"+view)return "unknown";
  if(reward!=null){
   if(!sameReward(reward,null,"native",retry))return "reward-changed";
   reward.close();
  }
  else button.dispatchEvent(new flash.events.MouseEvent("click",true));
  return "sent";
 }
}
