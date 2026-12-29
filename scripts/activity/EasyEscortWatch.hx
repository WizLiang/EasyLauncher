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

 public static function read():String {
  try {
   var app=lookup("base.ApplicationData").singleton;
   var scene=app.globelInfo;
   if(scene.sceneId<=0 || (scene.sceneToId!=0 && scene.sceneToId!=scene.sceneId) ||
      app.selfInfo.isBattling || app.selfInfo.isInDungeon || app.selfInfo.isEscort || app.isFightLock) return "busy";
   var manager=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
   if(manager==null || manager.showingList==null) return "unavailable";
   return boxes(manager.showingList);
  } catch(_:Dynamic) {return "sceneError";}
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
  if(panel==null)return "closed";
  try {return inspect(panel);}catch(_:Dynamic){return "panelError";}
 }

 // Clip in the actual display hierarchy, including recycled entries outside the list's mask.
 public static function visibleY(node:DisplayObject):Float {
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

 // Same already-loaded TASK model as the escort eligibility reader. Never
 // request a task list or use the player's own escort payouts/free accepts.
 static function taskModel():Dynamic {
  try {
   var app=lookup("base.ApplicationData").singleton;
   var defs=lookup("def.ModelDef");
   if(app!=null && defs!=null)return app.getModel(defs.TASK);
  }catch(_:Dynamic){}
  return null;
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
  try {
   if(item!=null && (untyped __in__(key,item)))return untyped item[key];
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

 static function scrollSkin():RegExp {
  return new RegExp("(^|::)(mc_?)?(v|vertical|list|easylayout)?scroll_?bar(_?[1-3])?(_?skin|clip|ui|mc|view)?$","i");
 }

 // Some skins expose a decorative list placeholder. The rows are rendered
 // in a separate EasyLayout, sometimes beside the UI rather than inside it.
 // Both readers must agree on one visible panel, owner and outer row list.
 public static function resolveList(panel:DisplayObjectContainer):Dynamic {
  if(className(panel).split("::").pop()!="EscortTaskRobPanel")return {state:"panel"};
  var ui:DisplayObjectContainer=null;
  var list:DisplayObjectContainer=null;
  var barName=scrollSkin();
  var todo:Array<Dynamic>=[panel];
  var visited=0;
  while(todo.length>0){
   var node:DisplayObject=todo.pop();
   if(++visited>3000)return {state:"limit"};
   if(!node.visible || node.alpha<=0)continue;
   var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(group==null)continue;
   var kind=className(group).split("::").pop();
   if(kind=="EscortTaskRobPanelUI"){
    if(ui!=null)return {state:"multiple"};
    ui=group;
   }
   if(kind=="EasyLayout"){
    if(list!=null)return {state:"multiple"};
    list=group;
    continue;
   }
   // The list finder must not descend into scrollbar internals that the
   // display reader deliberately treats as an opaque skin.
   if(node!=panel && (barName.test(kind) || (node.name!=null && barName.test(node.name))) &&
      node.height>node.width)continue;
   if(visited+todo.length+group.numChildren>3000)return {state:"limit"};
   for(i in 0...group.numChildren)todo.push(group.getChildAt(i));
  }
  if(list==null)return {state:"missing"};
  var declared=prop(ui==null ? panel : ui,"list");
  if(declared==list)return {state:"bound",list:list,ui:ui};
  if(ui==null || (declared!=null && className(declared).split("::").pop()=="EasyLayout"))
   return {state:"unlinked"};
  // Accept a wrapper or a separate native grid, never another live list.
  // Readable rows and a provider are checked separately before navigation.
  var p=list.parent;
  while(p!=null && p!=panel){
   if(p==declared)return {state:"wrapped",list:list,ui:ui};
   p=p.parent;
  }
  var row=prop(list,"row"),column=prop(list,"column");
  if(prop(list,"itemRenderClass")!=null || prop(list,"itemRenderTemplate")!=null ||
     (finite(row) && finite(column) && row>0 && column==1))
   return {state:"grid",list:list,ui:ui};
  return {state:"unlinked"};
 }

 // Keep the original entry references. An arbitrary object with a length
 // property is not evidence that the game supplied the entire list.
 static function sequence(value:Dynamic,limit:Int):Array<Dynamic> {
  if(value==null)return null;
  if(untyped __is__(value,Array))return value.length<=limit ? value : null;
  try {
   if(className(value).indexOf("__AS3__.vec::Vector.<")!=0)return null;
   var count:Int=value.length;
   if(count<0 || count>limit)return null;
   var entries:Array<Dynamic>=[];
   for(i in 0...count)entries.push(value[i]);
   return entries;
  }catch(_:Dynamic){return null;}
 }

 static function entriesOf(source:Dynamic,?resolved:Dynamic):Array<Dynamic> {
  if(source==null)return null;
  if(className(source).split("::").pop()=="ArrayCollection")
   source=prop(source,"source");
  // sequence() copies Vectors. Retain the backing object for this scan
  // only so an empty copy does not look like a refresh acknowledgement.
  if(resolved!=null)resolved.providerSource=source;
  return sequence(source,1000);
 }

 // A native provider always wins. On skins without a readable provider,
 // consider only an existing robbery list, never getTaskInfosByType(ESCORT).
 // No alternate list, even an empty one, can navigate without a one-to-one
 // binding to the displayed roles in scan(). Never export the data objects.
 public static function listData(layout:Dynamic,panel:Dynamic,resolved:Dynamic):Array<Dynamic> {
  var source=prop(layout,"dataProvider");
  if(source!=null){
   resolved.origin="layout";
   return entriesOf(source,resolved);
  }
  var selected:Array<Dynamic>=null;
  var origin="";
  var panelData=prop(panel,"data");
  var tasks=taskModel();
  for(owner in [panel,panelData,tasks]){
   if(owner==null)continue;
   for(key in ["escortRobList","escortRobTaskList","escortTaskRobList","robTaskList","robList"]){
    if(owner==tasks && (key=="robTaskList" || key=="robList"))continue;
    var candidate=entriesOf(prop(owner,key));
    if(candidate==null || candidate.length==0)continue;
    if(selected!=null){
     if(selected.length!=candidate.length)return null;
     for(i in 0...candidate.length)if(candidate[i]!=selected[i])return null;
    }else{
     selected=candidate;
     origin=owner==tasks ? "task" : "panel";
    }
   }
  }
  if(selected!=null)resolved.origin=origin;
  return selected;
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

 // Check a public display-name field against three currently rendered slots.
 // Only counters leave Flash. Do not query identities or enumerate object fields.
 static function playerPart(entry:Dynamic,field:String):Dynamic {
  return field=="" ? entry : prop(entry,field);
 }

 static function displayName(info:Dynamic,field:String):String {
  var name:Dynamic=prop(info,field);
  if((untyped __typeof__(name))!="string" || name.length<1 || name.length>48)return "";
  return name;
 }

 static function serverNumber(info:Dynamic):Int {
  var zone:Dynamic=prop(info,"svrId");
  if(zone==null)zone=prop(info,"svrid");
  if(zone==null)zone=prop(info,"areaId");
  if(zone==null)zone=prop(prop(info,"key"),"svrId");
  if(zone==null)zone=prop(prop(info,"playerKey"),"svrId");
  if(zone==null)zone=prop(prop(info,"roleKey"),"svrId");
  if(zone==null)zone=prop(info,"zoneId");
  if(zone==null)zone=prop(info,"serverId");
  if(finite(zone) && zone>=1 && zone<=999999 && zone%1==0)return zone;
  return 0;
 }

 static function profileNames(entries:Array<Dynamic>,tags:Array<Dynamic>,result:Dynamic):Void {
  if(entries.length<4 || entries.length>32)return;
  var sample:Array<Dynamic>=[],slots:Array<Int>=[];
  for(t in tags)if(t.kind=="role"){
   if(t.slot==null || t.slot<0 || t.slot>=entries.length || slots.indexOf(t.slot)>=0)return;
   slots.push(t.slot);
   var raw:String=t.value;
   var pos=raw.indexOf("区-");
   if(pos<0)pos=raw.indexOf("区－");
   if(pos<0)pos=raw.indexOf("区—");
   sample.push({label:raw,shortName:pos>0 ? raw.substring(pos+2) : raw,slot:t.slot});
  }
  if(sample.length!=3)return;
  result.nameRows=0;
  result.zoneRows=0;
  for(part in ["","playerInfo","player","roleInfo","escortPlayer","escortPlayerInfo","ownerInfo","owner","baseInfo",
    "role","roleBaseInfo","playerBaseInfo","escortInfo","escort","robInfo","userInfo","target","targetInfo",
    "escorter","escorterInfo","escortRole","escortRoleInfo","targetPlayerInfo","playerData","roleData","playerBase"]){
   var first=playerPart(entries[slots[0]],part);
   if(first==null)continue;
   for(field in ["name","playerName","roleName","nickName","nickname","escortName","escorterName","escortPlayerName",
                 "escortRoleName","roleNickName","playerNickName","userName","targetName","targetPlayerName",
                 "ownerName","displayName","rolename","playername"]){
    var name=displayName(first,field);
    if(name=="")continue;
    var embedded=name==sample[0].label && name!=sample[0].shortName;
    var aligned=true,server=true;
    for(row in sample){
     var info=playerPart(entries[row.slot],part);
     var actual=displayName(info,field);
     if(actual!=(embedded ? row.label : row.shortName)){aligned=false;break;}
     if(!embedded){
      var id=serverNumber(info);
      if(id==0 || id+"区-"+actual!=row.label)server=false;
     }
    }
    if(!aligned)continue;
    var names=0,zones=0;
    var full=new RegExp("^[0-9]{1,6}区-.+$");
    for(entry in entries){
     var info=playerPart(entry,part);
     var value=displayName(info,field);
     if(value=="" || (embedded && !full.test(value)))continue;
     names++;
     if(server && (embedded || serverNumber(info)>0))zones++;
    }
    result.nameRows=names;
    result.zoneRows=zones;
    return;
   }
  }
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
 static function positiveAmount(obj:Dynamic,key:String):Bool {
  var amount:Dynamic=prop(obj,key);
  return (untyped __typeof__(amount))=="number" && amount>0 && amount<=2147483647;
 }

 static function boundRewards(entry:Dynamic):Array<String> {
  var found:Array<String>=[];
  for(key in ["rewards","rewardList","rewardItems","reward","rewardItem","rewardInfo","rewardData",
              "awardList","awardItems","award","robReward","robRewards","robRewardList"]){
   var obj:Dynamic=prop(entry,key);
   if(obj==null || (untyped __typeof__(obj))!="object")continue;
   var items=sequence(obj,12);
   if(items==null){
    if((untyped __is__(obj,Array)) || className(obj).indexOf("__AS3__.vec::Vector.<")==0)return [];
    items=[obj];
   }
   for(it in items){
    var kind=rewardId(it);
    if(kind!="" && found.indexOf(kind)<0)found.push(kind);
   }
  }
  return found;
 }

 static function boundCurrency(entry:Dynamic):Array<String> {
  var found:Array<String>=[];
  // These are explicit robbery rewards, not the cargo owner's task payout.
  // Never infer a currency from grade, an unlabelled quantity or a fee.
  // Keep the receiver dynamic, including on AS3 hosts with no Haxe runtime.
  var task=prop(entry,"taskInfo");
  addRobMoney(found,entry);
  addRobMoney(found,task);
  addRobMoney(found,prop(entry,"cfg"));
  addRobMoney(found,prop(task,"cfg"));
  return found;
 }

 static function addRobMoney(found:Array<String>,source:Dynamic):Void {
  if(source==null || (untyped __typeof__(source))!="object")return;
  var reward=prop(source,"robReward");
  if((positiveAmount(source,"robRewardDianQuan") || positiveAmount(source,"robRewardDianquan") ||
      positiveAmount(source,"robRewardCoupon") || positiveAmount(reward,"dianQuan") ||
      positiveAmount(reward,"dianquan") || positiveAmount(reward,"coupon")) &&
      found.indexOf("coupon")<0)found.push("coupon");
  if((positiveAmount(source,"robRewardMoney") || positiveAmount(reward,"money") ||
      positiveAmount(source,"robRewardTongBi") || positiveAmount(reward,"tongBi") ||
      positiveAmount(source,"robRewardCopper") || positiveAmount(reward,"copper")) &&
      found.indexOf("copper")<0)found.push("copper");
 }

 // Per-player fee flags only. The default cost in a task config does not
 // describe a player's remaining free attempt. No fee field means unknown.
 public static function boundFee(entry:Dynamic):String {
  var free:Dynamic=prop(entry,"isFreeRob");
  var charge:Dynamic=prop(entry,"needRobCost");
  var hasFree=(untyped __typeof__(free))=="boolean";
  var hasCharge=(untyped __typeof__(charge))=="boolean";
  if(hasFree && hasCharge && free==charge)return "";
  if(hasFree && free==true){
   // A present but malformed flag (including numeric 0) cannot prove
   // that the fee is waived. Never rely on ActionScript loose equality.
   if(!hasCharge && (untyped __in__("needRobCost",entry)))return "";
   return "free";
  }
  if(hasCharge && charge==true)return "cost";
  return "";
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

 // Keep the text-only read independent of the optional layout and reward
 // getters. Only a fixed stage name can leave this catch, never an exception.
 static function inspect(panel:DisplayObjectContainer):String {
  var status:Dynamic={stage:"layout"};
  try {
   var resolved=resolveList(panel);
   status.stage="display";
   return scan(panel,resolved,status);
  } catch(_:Dynamic) {
   try {
    return scan(panel,{state:"fallback",list:null}, {stage:"display",fault:status.stage});
   }catch(_:Dynamic){return "panelError";}
  }
 }

 static function scan(panel:DisplayObjectContainer,resolved:Dynamic,status:Dynamic):String {
  var basic=status.fault!=null;
  var qualified=className(panel);
  var known=new RegExp("(task|guild|escort).*(rob|loot|plunder|intercept|hijack)","i").test(qualified);
  var role=new RegExp("^[0-9０-９]{1,6}区[-－—].{1,40}$");
  var quota=new RegExp("^[0-3]/3$");
  var prizeText=new RegExp("^奖励:(点券|铜币)([×xX*]?[0-9]+)?$");
  var labelCount=0;
  var title=false,header=false,accept=false,footer=false,route=false,attack=false;
  var barName=scrollSkin();
  var buttonName=new RegExp("(^|::)(basebutton|movieclipbutton|labelbutton|button(normal|little)?(blue|yellow)?|buttoncomponent)$","i");
  // Real skins may name the label, its icon or the surrounding container.
  // Keep the entire name anchored, and give any enclosing price priority.
  var head="^((mc|img|icon|txt|tf|num|label)_?)?(rob_?)?";
  var tail="_?(s|item|items|money|coin|coupon|copper|tongbi|tongqian|dianquan|yuanbao)?_?(box|panel|view|mc|icon|list|container|group|txt|tf|num|image|img|info|label|ui)?_?[0-9]?$";
  var prizeName=new RegExp(head+"(reward|award|prize)"+tail,"i");
  var costName=new RegExp(head+"(cost|consume|pay|price|fee|need|expend|spend|charge)"+tail,"i");
  var couponName=new RegExp(head+"((reward|award|prize)_?)?(dianquan|coupon)_?(icon|img|image|tf|num|txt|label|mc)?_?[0-9]?$","i");
  var cashName=new RegExp(head+"((reward|award|prize)_?)?(money|copper|tongbi|tongqian)_?(icon|img|image|tf|num|txt|label|mc)?_?[0-9]?$","i");
  var layoutState:String=resolved.state;
  if(layoutState=="limit")return "limit";
  var bound=0,renderers=0;
  var rowSignals=0,issues=0,icons=0,skin=0;
  var provider:Array<Dynamic>=null;
  var listPath="";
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
    var isList=!basic && group==resolved.list;
    if(isList){
     listPath=path+walked+"/";
     status.stage="provider";
     provider=listData(group,panel,resolved);
     if(provider==null)layoutState=prop(group,"dataProvider")==null ? "absent" : "unsupported";
    }
    if(listPath!="" && slot<0 && path.indexOf(listPath)==0){
     status.stage="binding";
     var entry:Dynamic=prop(group,"data");
     if(entry!=null){
      renderers++;
      if(prop(entry,"rewardList")!=null || prop(entry,"reward")!=null || prop(entry,"robReward")!=null)rowSignals|=1;
      if(prop(entry,"cfg")!=null || prop(entry,"taskInfo")!=null)rowSignals|=2;
     }
     slot=boundSlot(provider,entry);
     if(slot<0 && entry==null){
      // Some renderers expose a task or robbery entry directly.
      for(key in ["itemData","robInfo","taskInfo"]){
       var alternate=prop(group,key);
       if(alternate==null)continue;
       var index=boundSlot(provider,alternate);
       if(index<0)continue;
       if(slot>=0 && slot!=index){slot=-1;break;}
       entry=alternate;
       slot=index;
      }
     }
     if(slot>=0 && !costArea){
      var yRow=visibleY(group);
      if(yRow>=0){
       bound++;
       status.stage="reward";
       // These three optional reads can fail independently on a different skin.
       // Do not discard the provider, row binding or actions on a bad getter.
       var markers:Array<String>=[];
       try {markers=boundRewards(entry);}catch(_:Dynamic){issues|=1;}
       try {
        for(currency in boundCurrency(entry)){
         if(markers.indexOf(currency)<0)markers.push(currency);
        }
       }catch(_:Dynamic){issues|=2;}
       try {
        var fee=boundFee(entry);
        if(fee!="")markers.push(fee);
       }catch(_:Dynamic){issues|=4;}
       for(prize in markers){
        if(tags.length>=96)return "limit";
        tags.push({kind:prize,path:path+walked+"/",y:yRow,value:"",slot:slot});
       }
      }
     }
    }
    status.stage="scroll";
    if(!basic && (isList || type=="com.tencent.morefun.naruto.plugin.ui.components.layouts::EasyLayout")){
     source=prop(group,"scroller");
     track=prop(source,"bar");
    }
    var owns=source!=null && (node==source || node==track);
    if(node!=panel && (owns || barName.test(key) || barName.test(type)) && node.height>node.width){
     // Nested parts of a scrollbar belong to one control. Never scan them as rows.
     if(visibleY(node)>=0)bars.push(owns ? source : node);
     continue;
    }
    status.stage="display";
    var below=path+walked+"/";
    // A named control and its nested caption represent one marker, not two rows.
    for(i in 0...group.numChildren)todo.push({node:group.getChildAt(i),path:below,insideAttack:next.insideAttack || attackButton,
     scroller:source,track:track,cost:costArea,reward:rewardArea,slot:slot});
   }
   if(field!=null && (field.type==TextFieldType.INPUT || field.displayAsPassword || field.length>180))continue;
   var raw=field==null ? "" : field.text;
   var text:String=untyped raw.split(" ").join("").split("　").join("").split("：").join(":").split("\r").join("").split("\n").join("");
   var rewardHint="";
   if(listPath!="" && path.indexOf(listPath)==0){
    if(rewardArea)rowSignals|=4;
    if(costArea)rowSignals|=8;
    var cls=type.split("::").pop();
    if(cls=="ItemIcon")rowSignals|=16;
    // Keep diagnostics to a fixed mask. No game labels, type names or values.
    if(slot>=0){
     if(cls=="DianQuanIcon" || key.indexOf("dianquan")>=0)icons|=1;
     if(cls=="MoneyIcon" || key.indexOf("money")>=0)icons|=2;
     if(cls=="YuanBaoIcon" || key.indexOf("yuanbao")>=0)icons|=4;
     if(key.indexOf("reward")>=0 || key.indexOf("award")>=0)icons|=8;
     if(key.indexOf("cost")>=0 || key.indexOf("consume")>=0)icons|=16;
     if(cls=="Bitmap")icons|=32;
     if(key.indexOf("tongbi")>=0 || cls=="TongBiIcon")skin|=1;
     if(key.indexOf("coin")>=0 || key.indexOf("copper")>=0)skin|=2;
     if(key.indexOf("gold")>=0 || key.indexOf("jinbi")>=0)skin|=4;
     if(key.indexOf("need")>=0 || key.indexOf("price")>=0)skin|=8;
     if(key.indexOf("spend")>=0 || key.indexOf("pay")>=0)skin|=16;
     if(key.indexOf("free")>=0)skin|=32;
     if(key.indexOf("rob")>=0 && key.indexOf("reward")>=0)skin|=64;
     if(key.indexOf("ticket")>=0 || key.indexOf("card")>=0)skin|=128;
    }
   }
   if(!basic && rewardArea && (field==null || (text!="" && text!="0"))){
    if(couponName.test(key) || type.split("::").pop()=="DianQuanIcon")rewardHint="coupon";
    else if(cashName.test(key) || type.split("::").pop()=="MoneyIcon" || type.split("::").pop()=="TongBiIcon")rewardHint="copper";
    else if(type=="com.tencent.morefun.naruto.plugin.exui.item::ItemIcon")rewardHint=rewardId(node);
   }
   if(basic && text=="" && !attackButton)continue;
   if(text=="" && key.indexOf("instance")==0 && rewardHint=="" && !costArea)continue;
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
    if(!basic && buttonState(node,panel,false,buttonName)!="text")refresh="control";
    else if(refresh=="unseen")refresh="text";
    continue;
   }
   if(text=="取消委托"){footer=true;continue;}
   if(quota.test(text)){kind="quota";value=text;}
   else if(text.indexOf("押送物品至")==0 || text.indexOf("押送物资至")==0){kind="route";route=true;}
   else if(text=="目标" || text.indexOf("目标:")==0){kind="target";route=true;}
   else if(text=="传送攻击" || attackButton){
    if(next.insideAttack)continue;
    kind="attack";attack=true;value=basic ? "text" : buttonState(node,panel,attackButton,buttonName);
   }
   else if(role.test(raw) || (raw!="" && raw.length<=40 &&
      (key=="rolename" || key=="rolenametxt" || key=="playername" || key=="playernametxt" ||
       key=="nicknametxt" || key=="txtrolename" || key=="txtplayername"))){
    kind="role";value=raw;labelCount++;
   }
   else if(rewardHint!="")kind=rewardHint;
   // A bare currency or its icon can be part of a portrait or a fee.
   // Require the reward container or an unambiguous reward caption.
   else if(!costArea && prizeText.test(text))kind=text.indexOf("点券")>=0 ? "coupon" : "copper";
   else if(rewardArea && (text=="点券" || key=="couponicon"))kind="coupon";
   else if(rewardArea && (text=="铜币" || key=="coppericon"))kind="copper";
   else if(text=="免费" || text=="本次免费" || text=="免费劫掠" || text=="消耗:免费")kind="free";
   else if(text=="消耗" || text.indexOf("消耗:")==0 ||
      (costArea && (key=="yuanbaoicon" || key=="dianquanicon" || key=="costicon" ||
        type.split("::").pop()=="YuanBaoIcon" || type.split("::").pop()=="DianQuanIcon")))kind="cost";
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
   status.stage="scroll";
   data.paging={scroll:basic ? "unseen" : scrollState(bars),refresh:basic ? "unseen" : refresh};
   status.stage="summary";
   if(listPath!="" && provider!=null && provider.length<=1000){
    var within=true;
    var roleSlots:Array<Int>=[];
    for(t in tags){
     if((t.kind=="route" || t.kind=="target" || t.kind=="attack" || t.kind=="role") &&
       t.path.indexOf(listPath)!=0)within=false;
     if(t.kind=="role" && t.slot!=null && roleSlots.indexOf(t.slot)<0)roleSlots.push(t.slot);
    }
    // A placeholder alone is not proof of an empty list. A newly discovered
    // layout must contain the actual route, name and action markers.
    if(!within)layoutState="outside";
    else if((resolved.state!="bound" || resolved.origin!="layout") &&
      (!route || !attack || labelCount==0 || roleSlots.length!=labelCount))
     layoutState="unverified";
    else data.paging.total=provider.length;
   }
   data.evidence={layout:layoutState,renderers:renderers,bound:bound,features:rowSignals};
   if(issues!=0)data.evidence.issues=issues;
   if(icons!=0)data.evidence.icons=icons;
   if(skin!=0)data.evidence.skin=skin;
   if(resolved.origin!=null)data.evidence.origin=resolved.origin;
   if(!basic && resolved.origin=="layout" && data.paging.total!=null &&
      provider!=null && labelCount==3 && bound==3){
    try {profileNames(provider,tags,data.evidence);}catch(_:Dynamic){data.evidence.nameRows=0;data.evidence.zoneRows=0;}
   }
   if(basic)data.evidence.fault=status.fault;
  }
  var result:String=lookup("JSON").stringify(data);
  return result.length>16384 ? "limit" : result;
 }
}
