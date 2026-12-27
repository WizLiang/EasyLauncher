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
     var n:Dynamic=prop(bar,key);
     if(!finite(n))break;
     values.push(n);
    }
    if(values.length!=3)continue;
    var min=values[0],value=values[1],max=values[2];
    if(value<min || value>max)return "seen";
    if(min==max)return "fixed";
    return value==min ? "top" : value==max ? "bottom" : "middle";
   } catch(_:Dynamic) {}
  }
  var percent:Dynamic=prop(bar,"scrollPercent");
  if(finite(percent) && className(bar).indexOf("naruto.component.controls::ScrollBar_")==0)
   return position(percent,1);
  // The legacy scroller reports value as a percentage, not a row number.
  if(className(bar)=="com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar"){
   var lines:Dynamic=prop(bar,"lineCount"),value:Dynamic=prop(bar,"value");
   if(finite(lines) && lines>0 && finite(value))return position(value,100);
  }
  return "seen";
 }

 static function prop(item:Dynamic,key:String):Dynamic {
  if(item!=null)try {
   if(untyped __in__(key,item))return untyped item[key];
  } catch(_:Dynamic) {}
  return null;
 }

 static function finite(n:Dynamic):Bool {
  return (untyped __typeof__(n))=="number" && Math.isFinite(n);
 }

 static function className(node:Dynamic):String {
  return untyped __global__["flash.utils.getQualifiedClassName"](node);
 }

 static function position(value:Float,max:Float):String {
  if(value<0 || value>max)return "seen";
  return value==0 ? "top" : value==max ? "bottom" : "middle";
 }

 // Bind an on-screen renderer by reference. Never use a player name, a price,
 // or a position on the screen to find an entry in the provider.
 static function boundSlot(list:Array<Dynamic>,entry:Dynamic):Int {
  try {
   if(list==null || entry==null || (untyped __typeof__(entry))!="object")return -1;
   var index=list.indexOf(entry);
   return index>=0 && index==list.lastIndexOf(entry) ? index : -1;
  } catch(_:Dynamic) {return -1;}
 }

 // A currency ID must belong to a reward icon. Attack costs and currency icons
 // outside a reward group never qualify, even when the amount looks familiar.
 static function rewardId(icon:Dynamic):String {
  try {
   var bag=lookup("bag.utils.BagUtils");
   var money:Dynamic=prop(bag,"MONEY_ID"),coupon:Dynamic=prop(bag,"DIANQUAN_ID"),gold:Dynamic=prop(bag,"YUANBAO_ID");
   if(!finite(money) || !finite(coupon) || !finite(gold) || money<=0 || coupon<=0 ||
       money==coupon || money==gold || coupon==gold)return "";
   var id:Dynamic=prop(icon,"itemId");
   var nested:Dynamic=prop(prop(icon,"itemData"),"itemId");
   if(id!=null && nested!=null && id!=nested)return "";
   if(id==null)id=nested;
   if(finite(id))return id==money ? "copper" : id==coupon ? "coupon" : "";
  } catch(_:Dynamic) {}
  return "";
 }

 // Inspect only explicit reward fields on a bound visible entry. An absent
 // fee, the quality of the escort and the displayed amount say nothing about
 // the reward currency. A cost or an unrelated item must not qualify.
 static function boundRewards(entry:Dynamic):Array<String> {
  var found:Array<String>=[];
  for(key in ["rewards","rewardList","rewardItems","reward","rewardItem","awardList","awardItems","award"]){
   var obj:Dynamic=prop(entry,key);
   if(obj==null)continue;
   var items:Array<Dynamic>=(untyped __is__(obj,Array)) ? obj : [obj];
   if(items.length>12)return [];
   for(it in items){
    var kind=rewardId(it);
    if(kind!="" && found.indexOf(kind)<0)found.push(kind);
   }
  }
  return found;
 }

 // A text field can be drawn inside several skins. Walk only the short parent
 // chain belonging to this caption. Never infer a button from the whole row.
 static function buttonState(node:DisplayObject,panel:DisplayObjectContainer,named:Bool,buttonName:RegExp):String {
  var owner:Dynamic=named ? node : node.parent;
  var state="text";
  for(i in 0...4){
   if(owner==null || owner==panel)break;
   var typed=(i==0 && named) || buttonName.test(className(owner));
   var hand=prop(owner,"buttonMode")==true;
   var listens=false;
   if(typed || hand)try {listens=owner.hasEventListener("click");}catch(_:Dynamic) {}
   if(typed || (hand && listens && owner.width<=node.width*4 && owner.height<=node.height*4)){
    if(prop(owner,"enabled")==false || prop(owner,"mouseEnabled")==false)return "disabled";
    if(listens)return "listener";
    state="button";
   }
   owner=owner.parent;
  }
  return state;
 }

 static function inspect(panel:DisplayObjectContainer):String {
  var qualified=className(panel);
  var known=new RegExp("(task|guild|escort).*(rob|loot|plunder|intercept|hijack)","i").test(qualified);
  var role=new RegExp("^[0-9０-９]{1,6}区[-－—].{1,40}$");
  var quota=new RegExp("^[0-3]/3$");
  var labelCount=0;
  var title=false,header=false,accept=false,footer=false,route=false,attack=false;
  var barName=new RegExp("(^|::)(mc_?)?(v|vertical|list|easylayout)?scroll_?bar(_?[1-3])?(_?skin|clip|ui|mc|view)?$","i");
  var buttonName=new RegExp("(^|::)(basebutton|movieclipbutton|labelbutton|button(normal|little)?(blue|yellow)?|buttoncomponent)$","i");
  var prizeName=new RegExp("^(mc_?)?(reward|award|prize)_?(s|item|items|box|panel|view|mc|icon|list|container|group|money|coupon|copper|dianquan)?_?[0-9]?$","i");
  var costName=new RegExp("^(mc_?)?(cost|consume|pay|price|fee|need)_?(s|item|items|box|panel|view|mc|icon|list|container|group|money|coupon|dianquan)?_?[0-9]?$","i");
  var nativePanel=new RegExp("(^|::)EscortTaskRobPanel$").test(qualified);
  var nativeLayout=new RegExp("(^|::)EasyLayout$");
  var nativeRow=new RegExp("(^|::)(EscortTaskRob\\w*|ItemRender(er)?)$");
  var provider:Array<Dynamic>=null;
  var listPath="";
  var layouts=0;
  var bars:Array<Dynamic>=[];
  var refresh="unseen";
  var todo:Array<Dynamic>=[{node:panel,path:"",insideAttack:false,scroller:null,track:null,cost:false,reward:false,slot:-1}];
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
   var type=className(node);
   var attackButton=group!=null && (key=="attackbtn" || key=="btnattack");
   var slot:Int=next.slot;
   var costArea=next.cost || costName.test(key);
   var rewardArea=!costArea && (next.reward || prizeName.test(key));
   if(group!=null){
    if(path.length>120 || todo.length+walked+group.numChildren>3000)return "limit";
    var source:Dynamic=next.scroller,track:Dynamic=next.track;
    var isList=nativePanel && nativeLayout.test(type) && prop(group.parent,"list")==group;
    if(isList){
     layouts++;
     var dataItems:Dynamic=prop(group,"dataProvider");
     if(layouts==1 && (untyped __is__(dataItems,Array)) && dataItems.length>0 && dataItems.length<=1000){
      provider=dataItems;
      listPath=path+walked+"/";
     }
    }
    if(provider!=null && layouts==1 && slot<0 && path.indexOf(listPath)==0 && nativeRow.test(type)){
     var entry:Dynamic=prop(group,"data");
     slot=boundSlot(provider,entry);
     if(slot>=0 && !costArea){
      var yRow=visibleY(group);
      if(yRow>=0)for(prize in boundRewards(entry)){
       if(tags.length>=96)return "limit";
       tags.push({kind:prize,path:path+walked+"/",y:yRow,value:"",slot:slot});
      }
     }
    }
    if(isList || type=="com.tencent.morefun.naruto.plugin.ui.components.layouts::EasyLayout"){
     source=prop(group,"scroller");
     track=prop(source,"bar");
    }
    var owns=source!=null && (node==source || node==track);
    if(node!=panel && (owns || barName.test(key) || barName.test(type)) && node.height>node.width){
     // Nested parts of a scrollbar belong to one control. Never scan them as rows.
     if(visibleY(node)>=0)bars.push(owns ? source : node);
     continue;
    }
    var below=path+walked+"/";
    // A named control and its nested caption represent one marker, not two rows.
    for(i in 0...group.numChildren)todo.push({node:group.getChildAt(i),path:below,insideAttack:next.insideAttack || attackButton,
     scroller:source,track:track,cost:costArea,reward:rewardArea,slot:slot});
   }
   if(field!=null && (field.type==TextFieldType.INPUT || field.displayAsPassword || field.length>180))continue;
   var raw=field==null ? "" : field.text;
   var text:String=untyped raw.split(" ").join("").split("　").join("").split("：").join(":").split("\r").join("").split("\n").join("");
   var rewardHint="";
   if(rewardArea){
    if(key=="dianquanicon" || key=="rewarddianquan" || key=="rewardcoupon" || type.split("::").pop()=="DianQuanIcon")rewardHint="coupon";
    else if(key=="moneyicon" || key=="rewardmoney" || key=="rewardcopper")rewardHint="copper";
    else if(type=="com.tencent.morefun.naruto.plugin.exui.item::ItemIcon")rewardHint=rewardId(node);
   }
   if(text=="" && key.indexOf("instance")==0 && rewardHint=="")continue;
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
   if(text=="刷新列表"){
    footer=true;
    if(buttonState(node,panel,false,buttonName)!="text")refresh="control";
    else if(refresh=="unseen")refresh="text";
    continue;
   }
   if(text=="取消委托"){footer=true;continue;}
   if(quota.test(text)){kind="quota";value=text;}
   else if(text.indexOf("押送物品至")==0 || text.indexOf("押送物资至")==0){kind="route";route=true;}
   else if(text=="目标" || text.indexOf("目标:")==0){kind="target";route=true;}
   else if(text=="传送攻击" || attackButton){
    if(next.insideAttack)continue;
    kind="attack";attack=true;value=buttonState(node,panel,attackButton,buttonName);
   }
   else if(role.test(raw) || (raw!="" && raw.length<=40 &&
      (key=="rolename" || key=="rolenametxt" || key=="playername" || key=="playernametxt" ||
       key=="nicknametxt" || key=="txtrolename" || key=="txtplayername"))){
    kind="role";value=raw;labelCount++;
   }
   else if(rewardHint!="")kind=rewardHint;
   else if(!costArea && (text=="点券" || text.indexOf("奖励:点券")==0 || key=="couponicon"))kind="coupon";
   else if(!costArea && (text=="铜币" || text.indexOf("奖励:铜币")==0 || key=="coppericon"))kind="copper";
   else if(text=="免费" || text=="本次免费" || text=="免费劫掠" || text=="消耗:免费")kind="free";
   else if(text=="消耗" || text.indexOf("消耗:")==0)kind="cost";
   if(kind!=""){
    if(tags.length>=96)return "limit";
    var tag:Dynamic={kind:kind,path:path,y:y,value:value};
    if(slot>=0)tag.slot=slot;
    tags.push(tag);
   }
  }
  // An unrelated game box must never export its labels, even if it also has player names.
  if(!header && !title && !known && !(route && attack && footer))return "other";
  var state=accept ? "offer" : (route || attack || footer || labelCount>0 ? "list" : "panel");
  if(state!="list")tags=tags.filter(function(t:Dynamic):Bool return t.kind=="quota");
  var data:Dynamic={state:state,tags:tags};
  if(state=="list"){
   data.paging={scroll:scrollState(bars),refresh:refresh};
   if(layouts==1 && provider!=null && provider.length>0 && provider.length<=1000){
    var within=true;
    for(t in tags)if((t.kind=="route" || t.kind=="attack" || t.kind=="role") && t.path.indexOf(listPath)!=0)within=false;
    if(within)data.paging.total=provider.length;
   }
  }
  var result:String=lookup("JSON").stringify(data);
  return result.length>16384 ? "limit" : result;
 }
}
