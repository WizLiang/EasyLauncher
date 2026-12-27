// Read one already-open Flash box. Never open a panel, send a command or simulate input.
import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.external.ExternalInterface;
import flash.geom.Point;
import flash.system.ApplicationDomain;
import flash.text.TextField;
import flash.text.TextFieldType;
import flash.utils.RegExp;

@:keep class EasyEscortWatch {
 static function __init__() {
  if (ExternalInterface.available) ExternalInterface.addCallback("easyEscortWatch",read);
 }

 static function lookup(name:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  return d.hasDefinition(name) ? d.getDefinition(name) : null;
 }

 static function read():String {
  try {
   var app=lookup("base.ApplicationData").singleton;
   var scene=app.globelInfo;
   if(scene.sceneId<=0 || (scene.sceneToId!=0 && scene.sceneToId!=scene.sceneId) ||
      app.selfInfo.isBattling || app.selfInfo.isInDungeon || app.selfInfo.isEscort || app.isFightLock) return "busy";
   var manager=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
   if(manager==null || manager.showingList==null) return "unavailable";
   return boxes(manager.showingList);
  } catch(_:Dynamic) {return "unavailable";}
 }

 static function boxes(list:Dynamic):String {
  var panel:DisplayObjectContainer=null;
  var k=0;
  var count=0;
  while(untyped __has_next__(list,k)){
   if(++count>64)return "limit";
   var box:Dynamic=untyped __foreach__(list,k);
   var view:DisplayObjectContainer=untyped __as__(box,DisplayObjectContainer);
   if(view==null || !box.isShow || view.stage==null || !view.visible || view.alpha<=0)continue;
   if(panel!=null && panel!=view)return "multiple";
   panel=view;
  }
  return panel==null ? "closed" : inspect(panel);
 }

 // Clip in the actual display hierarchy, including recycled entries outside the list's mask.
 static function visibleY(node:DisplayObject):Float {
  var stage=node.stage;
  if(stage==null)return -1;
  var r=node.getBounds(stage);
  if(r.width<=0 || r.height<=0)return -1;
  var mid=new Point(r.x+r.width/2,r.y+r.height/2);
  if(mid.x<0 || mid.y<0 || mid.x>=stage.stageWidth || mid.y>=stage.stageHeight)return -1;
  var cursor=node;
  var depth=0;
  while(cursor!=null && cursor!=stage){
   if(++depth>40 || !cursor.visible || cursor.alpha<=0)return -1;
   var clip=cursor.scrollRect;
   if(clip!=null && !clip.containsPoint(cursor.globalToLocal(mid)))return -1;
   var mask=cursor.mask;
   if(mask!=null && !mask.getBounds(stage).containsPoint(mid))return -1;
   cursor=cursor.parent;
  }
  return mid.y;
 }

 // Report only a position category. A visible skin, missing getter or ambiguous
 // range isn't enough evidence to say the user is at either end of the list.
 static function scrollState(bars:Array<Dynamic>):String {
  if(bars.length==0)return "unseen";
  if(bars.length!=1)return "multiple";
  var bar:Dynamic=bars[0];
  for(keys in [["minScrollPosition","scrollPosition","maxScrollPosition"],
               ["minScrollPosition","position","maxScrollPosition"],
               ["minimum","value","maximum"],["minValue","value","maxValue"],["min","value","max"]]){
   try {
    var values:Array<Float>=[];
    for(key in keys){
     if(!(untyped __in__(key,bar)))break;
     var n:Dynamic=untyped bar[key];
     if((untyped __typeof__(n))!="number" || !Math.isFinite(n))break;
     values.push(n);
    }
    if(values.length!=3)continue;
    var min=values[0],value=values[1],max=values[2];
    if(value<min || value>max)return "seen";
    if(min==max)return "fixed";
    return value==min ? "top" : value==max ? "bottom" : "middle";
   } catch(_:Dynamic) {}
  }
  return "seen";
 }

 static function inspect(panel:DisplayObjectContainer):String {
  var qualified:String=untyped __global__["flash.utils.getQualifiedClassName"](panel);
  var known=new RegExp("(task|guild|escort).*(rob|loot|plunder|intercept|hijack)","i").test(qualified);
  var role=new RegExp("^[0-9０-９]{1,6}区[-－—].{1,40}$");
  var quota=new RegExp("^[0-3]/3$");
  var labelCount=0;
  var title=false,header=false,accept=false,footer=false,route=false,attack=false;
  var barName=new RegExp("(^|::)(v|vertical|list)?scroll_?bar(ui|mc|view)?$","i");
  var bars:Array<Dynamic>=[];
  var refresh="unseen";
  var todo:Array<Dynamic>=[{node:panel,path:"",insideAttack:false}];
  var tags:Array<Dynamic>=[];
  var walked=0;
  while(todo.length>0){
   if(++walked>3000)return "limit";
   var next=todo.pop();
   var node:DisplayObject=next.node;
   if(!node.visible || node.alpha<=0)continue;
   var path:String=next.path;
   var field:TextField=untyped __as__(node,TextField);
   var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   var key=node.name==null ? "" : node.name.toLowerCase();
   var attackButton=key=="attackbtn" || key=="btnattack";
   if(group!=null){
    if(path.length>120 || todo.length+walked+group.numChildren>3000)return "limit";
    if(node!=panel && (barName.test(key) || barName.test(untyped __global__["flash.utils.getQualifiedClassName"](node))) &&
       node.height>node.width){
     // Nested parts of a scrollbar belong to one control. Never scan them as rows.
     if(visibleY(node)>=0)bars.push(node);
     continue;
    }
    var below=path+walked+"/";
    // A named control and its nested caption represent one marker, not two rows.
    for(i in 0...group.numChildren)todo.push({node:group.getChildAt(i),path:below,insideAttack:next.insideAttack || attackButton});
   }
   if(field!=null && (field.type==TextFieldType.INPUT || field.displayAsPassword || field.length>180))continue;
   var raw=field==null ? "" : field.text;
   var text:String=untyped raw.split(" ").join("").split("　").join("").split("：").join(":").split("\r").join("").split("\n").join("");
   if(text=="" && key.indexOf("instance")==0)continue;
   var y=visibleY(node);
   if(y<0)continue;
   var kind="",value="";
   if(text=="劫掠任务"){title=true;continue;}
   if(text.indexOf("今日剩余可劫掠次数")==0 || text.indexOf("剩余可劫掠次数")==0 ||
      text.indexOf("今日剩余劫掠次数")==0 || text.indexOf("剩余劫掠次数")==0){
    header=true;
    text=untyped text.split("劫掠次数").pop().split(":").join("");
   }
   if(text=="接受委托" || text.indexOf("你愿意接受委托吗")>=0 || key=="acceptbtn"){accept=true;continue;}
   if(key=="refreshbtn" || key=="btnrefresh" || key=="refreshlistbtn" || key=="btnrefreshlist"){
    footer=true;refresh="control";continue;
   }
   if(text=="刷新列表"){footer=true;if(refresh=="unseen")refresh="text";continue;}
   if(text=="取消委托"){footer=true;continue;}
   if(quota.test(text)){kind="quota";value=text;}
   else if(text.indexOf("押送物品至")==0 || text.indexOf("押送物资至")==0){kind="route";route=true;}
   else if(text=="目标" || text.indexOf("目标:")==0){kind="target";route=true;}
   else if(text=="传送攻击" || attackButton){
    if(next.insideAttack)continue;
    kind="attack";attack=true;
   }
   else if(role.test(raw) || (raw!="" && raw.length<=40 &&
      (key=="rolename" || key=="rolenametxt" || key=="playername" || key=="playernametxt" ||
       key=="nicknametxt" || key=="txtrolename" || key=="txtplayername"))){
    kind="role";value=raw;labelCount++;
   }
   else if(text=="点券" || text.indexOf("奖励:点券")==0 || key=="couponicon")kind="coupon";
   else if(text=="铜币" || text.indexOf("奖励:铜币")==0 || key=="coppericon")kind="copper";
   else if(text=="消耗" || text.indexOf("消耗:")==0)kind="cost";
   if(kind!=""){
    if(tags.length>=96)return "limit";
    tags.push({kind:kind,path:path,y:y,value:value});
   }
  }
  // An unrelated game box must never export its labels, even if it also has player names.
  if(!header && !title && !known && !(route && attack && footer))return "other";
  var state=accept ? "offer" : (route || attack || footer || labelCount>0 ? "list" : "panel");
  if(state!="list")tags=tags.filter(function(t:Dynamic):Bool return t.kind=="quota");
  var data:Dynamic={state:state,tags:tags};
  if(state=="list")data.paging={scroll:scrollState(bars),refresh:refresh};
  var result:String=lookup("JSON").stringify(data);
  return result.length>16384 ? "limit" : result;
 }
}
