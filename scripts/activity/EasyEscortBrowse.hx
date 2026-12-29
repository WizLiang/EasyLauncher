// Optional list navigation. The separate read-only adapter has no input path.
// Navigation is restricted to the verified list and refresh button.
// The separate one-shot action revalidates the bound free row. No dialog handling.
import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.display.InteractiveObject;
import flash.events.MouseEvent;
import flash.external.ExternalInterface;
import flash.system.ApplicationDomain;
import flash.text.TextField;
import flash.utils.Dictionary;
import flash.utils.RegExp;
import flash.utils.Timer;

@:keep class EasyEscortBrowse {
 static var identities:Dictionary;
 static var serial=0;
 static var page=0;
 static var batch=0;
 static var view="";
 static var contents="";
 static var last="";
 static var revision=0;
 static var expires:Float=0;
 static var expiry:Timer;

 static function __init__() {
  if(!ExternalInterface.available)return;
  identities=new Dictionary(true);
  expiry=new Timer(1600,1);
  expiry.addEventListener("timerComplete",forget);
  ExternalInterface.addCallback("easyEscortBrowse",browse);
 }
 static function forget(_:Dynamic) {
  expires=0;
  last="";
 }
 static function identity(item:Dynamic):Int {
  if(item==null || (untyped __typeof__(item))!="object")return 0;
  if((untyped identities[item])==null)untyped identities[item]=++serial;
  return untyped identities[item];
 }
 static function lookup(name:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  return d.hasDefinition(name) ? d.getDefinition(name) : null;
 }
 static function nameOf(v:Dynamic):String return untyped __global__["flash.utils.getQualifiedClassName"](v);
 static function now():Float return untyped __new__(lookup("Date")).getTime();
 static function shown(node:DisplayObject):Bool {
  if(node==null || node.stage==null)return false;
  var cur:DisplayObject=node;
  for(_ in 0...40){
   if(cur==null || !cur.visible || cur.alpha<=0)return false;
   if(cur==node.stage)return true;
   cur=cur.parent;
  }
  return false;
 }
 // MovieClip.enabled belongs to the clip's own button states. It does not
 // disable its descendants. Only accept the passive artwork surrounding
 // this panel when the actual descendant also passes a native hit test.
 static function passiveSkin(ancestor:InteractiveObject):Bool {
  var clip=untyped __as__(ancestor,flash.display.MovieClip);
  if(clip==null || clip.buttonMode || !clip.mouseChildren || clip.hasEventListener("click") ||
     clip.hasEventListener("mouseDown") || clip.hasEventListener("mouseUp"))return false;
  var kind=nameOf(ancestor);
  return kind=="flash.display::MovieClip" || kind.split("::").pop()=="EscortTaskRobPanelUI";
 }
 // 11.43 keeps the outer box's own button state off even when its native
 // list and footer are live. Require the one currently shown robbery box,
 // never a same-named nested panel or a disabled command control. Descendant
 // gates and a native hit test are still required for each operation.
 static function activeFrame(ancestor:InteractiveObject):Bool {
  if(nameOf(ancestor).split("::").pop()!="EscortTaskRobPanel")return false;
  var owner:DisplayObjectContainer=untyped __as__(ancestor,DisplayObjectContainer);
  return owner!=null && owner.mouseChildren && owner==panel();
 }
 // A layout's bounds can include recycled rows outside its mask. Probe a
 // visible caption in the verified subtree, never a sibling or an attack button.
 static function anchor(node:InteractiveObject):DisplayObject {
  var queue:Array<DisplayObject>=[node];
  var watch:Dynamic=lookup("EasyEscortWatch");
  for(_ in 0...400){
   if(queue.length==0)break;
   var item=queue.shift();
   if(!item.visible || item.alpha<=0)continue;
   var label:TextField=untyped __as__(item,TextField);
   if(label!=null && !label.displayAsPassword && label.type!=flash.text.TextFieldType.INPUT &&
      (label.text=="刷新列表" || label.text.indexOf("押送物品至")==0 || label.text.indexOf("目标：")==0) &&
      watch.visibleY(label)>=0)return label;
   var group:DisplayObjectContainer=untyped __as__(item,DisplayObjectContainer);
   if(group!=null){
    if(group.numChildren+queue.length>400)break;
    for(i in 0...group.numChildren)queue.push(group.getChildAt(i));
   }
  }
  return node;
 }
 // Some scene layers paint an empty, stage-sized Sprite over the UI.
 // Sample only that isolated shape, never the stage or game contents.
 static function emptyPlane(layer:InteractiveObject,point:flash.geom.Point):String {
  var plane:flash.display.Sprite=untyped __as__(layer,flash.display.Sprite);
  if(nameOf(layer)!="flash.display::Sprite" || plane==null || plane.buttonMode ||
     plane.hitArea!=null || plane.numChildren!=0 || plane.filters.length!=0)return "coveredGroup";
  var rect=layer.getBounds(layer.stage);
  if(rect.width<layer.stage.stageWidth*.8 || rect.height<layer.stage.stageHeight*.8)return "coveredSmall";
  var bitmap=new flash.display.BitmapData(3,3,true,0);
  var status="coveredPaint";
  try {
   var pt=plane.globalToLocal(point);
   var matrix=new flash.geom.Matrix();
   matrix.translate(1-pt.x,1-pt.y);
   bitmap.draw(plane,matrix);
   if(bitmap.getColorBoundsRect(0xff000000,0,false).isEmpty())status="empty";
  }catch(_:Dynamic){status="coveredDraw";}
  bitmap.dispose();
  return status;
 }
 static function hitState(node:InteractiveObject):String {
  var s=node.stage;
  var bounds=anchor(node).getBounds(s);
  if(!(bounds.width>0 && bounds.height>0))return "bounds";
  var center=new flash.geom.Point(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
  if(center.x<0 || center.y<0 || center.x>=s.stageWidth || center.y>=s.stageHeight)return "outside";
  var hits=s.getObjectsUnderPoint(center);
  if(hits.length>160)return "overflow";
  if(hits.length==0)return "noHits";
  while(hits.length>0){
   var leaf:DisplayObject=hits.pop();
   // Alpha zero still intercepts mouse events. Only skip invisible objects
   // or explicitly mouse-transparent decorations, never a modal layer.
   var receiver:InteractiveObject=null;
   var hidden=false,modal=false;
   while(leaf!=null && leaf!=s){
    var group:DisplayObjectContainer=untyped __as__(leaf,DisplayObjectContainer);
    if(!leaf.visible)hidden=true;
    // The host dialog contains both controls and cannot cover itself.
    if(group!=null && !group.contains(node)){
     var tag=nameOf(group).toLowerCase()+" "+(group.name==null ? "" : group.name.toLowerCase());
     if(tag.indexOf("modal")>=0 || tag.indexOf("dialog")>=0 || tag.indexOf("alert")>=0 ||
        tag.indexOf("messagebox")>=0 || tag.indexOf("popupwindow")>=0)modal=true;
    }
    if(receiver==null || (group!=null && !group.mouseChildren))
     receiver=untyped __as__(leaf,InteractiveObject);
    leaf=leaf.parent;
   }
   if(hidden)continue;
   if(modal)return "modal";
   if(receiver==null || !receiver.mouseEnabled)continue;
   var owner:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(receiver==node || (owner!=null && owner.contains(receiver)))return "ok";
   var outer:DisplayObjectContainer=untyped __as__(receiver,DisplayObjectContainer);
   if(outer!=null && outer.contains(node))return "outer";
   if(receiver.hasEventListener("click") || receiver.hasEventListener("mouseDown"))return "intercept";
   // Fixed flags only. Do not disclose instance names, text or coordinates.
   var box=panel();
   if(box==null)return "covered";
   var kind=nameOf(receiver).split("::").pop();
   var type=switch(kind){
    case "Sprite":"S";
    case "MovieClip":"M";
    case "TextField":"T";
    case "Loader":"L";
    default:"X";
   }
   var path:DisplayObject=receiver;
   var routed=false,clear=false,mask=false;
   while(path!=null && path!=s){
    var common:DisplayObjectContainer=untyped __as__(path,DisplayObjectContainer);
    if(common!=null && common.contains(node))break;
    if(path.hasEventListener("mouseUp") || path.hasEventListener("click") ||
       path.hasEventListener("mouseDown") || path.hasEventListener("mouseWheel"))routed=true;
    var sprite:flash.display.Sprite=untyped __as__(path,flash.display.Sprite);
    if(sprite!=null && sprite.buttonMode)routed=true;
    if(path.alpha<=0)clear=true;
    if(path.mask!=null)mask=true;
    path=path.parent;
   }
   var under=false;
   for(other in hits)if(other==node || (owner!=null && owner.contains(other)))under=true;
   if(!box.contains(receiver) && type=="S" && under && !routed && !clear && !mask){
    var status=emptyPlane(receiver,center);
    if(status=="empty")continue;
    return status;
   }
   return "covered"+(box.contains(receiver) ? "I" : "E")+type+(routed ? "R" : "P")+
    (clear ? "Z" : "V")+(mask ? "M" : "N")+(under ? "U" : "B")+
    (receiver.hitTestPoint(center.x,center.y,true) ? "H" : "F");
  }
  return "noReceiver";
 }
 static function parentKind(p:InteractiveObject):String {
  var type=nameOf(p).split("::").pop();
  if(type=="EscortTaskRobPanelUI")return "skin";
  if(type=="EscortTaskRobPanel")return "panel";
  if(type=="MovieClip")return "clip";
  if((untyped __is__(p,flash.display.MovieClip)))return "art";
  return "parent";
 }
 static function barrier(node:InteractiveObject):String {
  if(!shown(node))return "hidden";
  var current:InteractiveObject=node;
  var checkHit=false;
  while(current!=node.stage){
   if(current==null)return "hidden";
   if((untyped __in__("disable",current)) && (untyped current.disable)==true)
    return current==node ? "disabled" : "parent";
   if((untyped __in__("enabled",current)) && (untyped current.enabled)==false){
    if(current==node)return "disabled";
    if(!activeFrame(current) && !passiveSkin(current))return parentKind(current);
    checkHit=true;
   }
   current=current.parent;
   if(current!=null && !(untyped current.mouseChildren))return "children";
  }
  if(checkHit){
   var hit=hitState(node);
   if(hit!="ok")return hit;
  }
  return node.mouseEnabled ? "ready" : "mouse";
 }
 static function listReady(list:DisplayObjectContainer):Bool {
  // A passive list may delegate interaction to its rows. Its parents must
  // still be enabled even if the footer button is their sibling.
  var state=barrier(list);
  return list.mouseChildren && (state=="ready" || state=="mouse");
 }
 static function usable(node:InteractiveObject):Bool return barrier(node)=="ready";
 static function panel():DisplayObjectContainer {
  var boxes=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager").showingList;
  var index=0,steps=0;
  var one:DisplayObjectContainer=null;
  while(untyped __has_next__(boxes,index)){
   if(++steps>64)return null;
   var box:Dynamic=untyped __foreach__(boxes,index);
   var frame:DisplayObjectContainer=untyped __as__(box,DisplayObjectContainer);
   if(frame==null || !box.isShow || !shown(frame))continue;
   if(one!=null || nameOf(frame).split("::").pop()!="EscortTaskRobPanel")return null;
   one=frame;
  }
  return one;
 }
 // Only a unique, explicit, non-editable caption on a button in the panel
 // footer qualifies. Its content must not include a second action or a price.
 static function refreshControl(ui:DisplayObjectContainer,list:DisplayObjectContainer):InteractiveObject {
  var result:DisplayObjectContainer=null;
  var queue:Array<DisplayObject>=[ui];
  var walked=0,labels=0;
  var typed=new RegExp("(^|::)(ButtonNormalBlue|ButtonLittleBlue|MovieClipButton|LabelButton)$");
  var forbidden=new RegExp("attack|accept|cancel|giveup|abandon|receive|reward|pay|cost|price|consume|fee|yuanbao|dianquan|coupon|moneyicon|coppericon|coinicon|goldicon|itemicon","i");
  var watch:Dynamic=lookup("EasyEscortWatch");
  while(queue.length>0){
   var node=queue.pop();
   if(++walked>400)return null;
   if(node==list || !node.visible || node.alpha<=0)continue;
   var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(group!=null){
    if(walked+group.numChildren+queue.length>400)return null;
    for(i in 0...group.numChildren)queue.push(group.getChildAt(i));
   }
   var label:TextField=untyped __as__(node,TextField);
   if(label==null || label.displayAsPassword || label.type==flash.text.TextFieldType.INPUT || label.text!="刷新列表")continue;
   if(++labels>1 || watch.visibleY(label)<0)return null;
   var p=label.parent;
   for(_ in 0...4){
    if(p==null || p==ui || p==list || p.contains(list))break;
    var key=p.name==null ? "" : p.name.toLowerCase();
    if(forbidden.test(key) || forbidden.test(nameOf(p).split("::").pop()))return null;
    if((typed.test(nameOf(p)) || key=="btnrefresh" || key=="refreshbtn" ||
       key=="refreshlistbtn" || key=="btnrefreshlist") && p.hasEventListener("click")){
     if(result!=null)return null;
     result=p;
     break;
    }
    p=p.parent;
   }
  }
  if(result==null || !shown(result) || watch.visibleY(result)<0)return null;
  var captions=0;
  queue=[result];
  while(queue.length>0){
   var node=queue.pop();
   if(++walked>500 || queue.length>80)return null;
   if(!node.visible || node.alpha<=0)continue;
   var label:TextField=untyped __as__(node,TextField);
   if(forbidden.test(node.name) || forbidden.test(nameOf(node).split("::").pop()))return null;
   if(label!=null && label.length>0){
    if(label.text!="刷新列表" || ++captions>1)return null;
   }
   var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(group!=null){
    if(group.numChildren>80)return null;
    for(i in 0...group.numChildren)queue.push(group.getChildAt(i));
   }
  }
  return captions==1 ? result : null;
 }
 // A skin may delegate wheel handling to its own scroll control. Only use
 // that exact, visible child of this list, never a row, wrapper or stage.
 static function wheelTarget(list:DisplayObjectContainer):InteractiveObject {
  if(!list.mouseChildren || !usable(list))return null;
  if(list.hasEventListener("mouseWheel"))return list;
  try {
   if(!(untyped __in__("scroller",list)))return null;
   var source:Dynamic=untyped list.scroller;
   var item:InteractiveObject=untyped __as__(source,InteractiveObject);
   if(item==null || !list.contains(item) || !usable(item))return null;
   var type=nameOf(item);
   if(type!="com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar" &&
      !(new RegExp("^naruto[.]component[.]controls::ScrollBar_[1-3]$")).test(type))return null;
   if(lookup("EasyEscortWatch").visibleY(item)>=0 && item.hasEventListener("mouseWheel"))return item;
  }catch(_:Dynamic){}
  return null;
 }

 // 11.43 can listen for wheel events without moving its recycled rows.
 // Require the exact native class, visible slots, and a single column. Never
 // select a cell or use an index supplied by the renderer.
 static function pageTarget(list:DisplayObjectContainer,resolved:Dynamic,parsed:Dynamic,total:Int):Dynamic {
  if(resolved.origin!="layout" || total<=3 || parsed.paging==null ||
     nameOf(list)!="com.tencent.morefun.naruto.plugin.ui.components.layouts::EasyLayout")return null;
  try {
   if(!listReady(list))return null;
   if((untyped list.row)!=3 || (untyped list.column)!=1)return null;
   var tags:Array<Dynamic>=parsed.tags;
   var first=total,last=-1;
   var slots:Array<Int>=[];
   for(t in tags)if(t.kind=="role"){
    if((untyped __typeof__(t.slot))!="number" || t.slot<0 || t.slot>=total ||
       t.slot%1!=0 || slots.indexOf(t.slot)>=0)return null;
    slots.push(t.slot);
    if(t.slot<first)first=t.slot;
    if(t.slot>last)last=t.slot;
   }
   if(slots.length!=3 || last-first!=2)return null;
   var source:Dynamic=(untyped __in__("scroller",list)) ? (untyped list.scroller) : null;
   if(source!=null && (untyped __is__(source,DisplayObject)) &&
      nameOf(source)!="com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar" &&
      !(new RegExp("^naruto[.]component[.]controls::ScrollBar_[1-3]$")).test(nameOf(source)))return null;
   // In the native skin position may be a pixel offset. After returning
   // to the top, zero also happens to be the first slot. Never switch to
   // writing row indices merely because those values coincide.
   var nativeBar=source!=null && nameOf(source)=="com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar" &&
    !(untyped __is__(source,DisplayObject)) && (untyped __in__("bar",source)) && source.bar!=null;
   var pos:Dynamic=null;
   if(untyped __in__("position",list)){
    pos=untyped list.position;
    if(!nativeBar && (untyped __typeof__(pos))=="number" && pos==first)
     return {target:list,mode:"index",first:first};
   }
   if(source==null || nameOf(source)!="com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar")return null;
   if((untyped __in__("enabled",source)) && source.enabled==false)return null;
   if((untyped __is__(source,DisplayObject)) && (!list.contains(source) || !shown(source)))return null;
   var value:Dynamic=source.value,lines:Dynamic=source.lineCount;
   if((untyped __typeof__(value))!="number" || value<0 || value>100 ||
      (untyped __typeof__(lines))!="number" || !(lines>0) || lines%1!=0 ||
      !(Math.abs(value-first*100/(total-3))<0.51))return null;
   // Only use one-based positions when the independent native bar and
   // all three provider slots agree on the same viewport.
   if(!nativeBar && (untyped __typeof__(pos))=="number" && pos==first+1)
    return {target:list,mode:"index",first:first,offset:1};
   return {target:source,mode:"percent",first:first};
  }catch(_:Dynamic){return null;}
 }

 // Only compatibility flags leave the movie, never game objects or values.
 static function pagingFlags(list:DisplayObjectContainer):Int {
  var mask=0;
  try {
   if(nameOf(list)=="com.tencent.morefun.naruto.plugin.ui.components.layouts::EasyLayout")mask|=1;
   if((untyped __in__("row",list)) && (untyped list.row)==3)mask|=2;
   if((untyped __in__("column",list)) && (untyped list.column)==1)mask|=4;
   if((untyped __in__("position",list)) && (untyped __typeof__(list.position))=="number")mask|=8;
   var source:Dynamic=(untyped __in__("scroller",list)) ? (untyped list.scroller) : null;
   if(source==null)return mask;
   mask|=16;
   if(nameOf(source)=="com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar")mask|=32;
   if((untyped __is__(source,DisplayObject)))mask|=64;
   if((untyped __in__("value",source)) && (untyped __typeof__(source.value))=="number")mask|=128;
  }catch(_:Dynamic){}
  return mask;
 }
 static function controls(box:DisplayObjectContainer,parsed:Dynamic):Dynamic {
  var watch=lookup("EasyEscortWatch");
  var resolved=watch.resolveList(box);
  var list:DisplayObjectContainer=resolved.list;
  var ui:DisplayObjectContainer=resolved.ui;
  if(!shown(list) || !box.contains(list))return {blocked:"layout"};
  if(!shown(ui) || !box.contains(ui))return {blocked:"owner"};
  if(!listReady(list)){
   var footer=refreshControl(ui,list);
   var why=barrier(list);
   if(!list.mouseChildren && (why=="mouse" || why=="ready"))why="rows";
   return {blocked:"inactive",listState:why,buttonState:footer==null ? "missing" : barrier(footer)};
  }
  var provider:Dynamic=watch.listData(list,box,resolved);
  if(provider==null)return {blocked:"provider"};
  var objects="";
  if(provider.length==0){
   var sourceId=identity(resolved.providerSource);
   if(sourceId==0)return {blocked:"provider"};
   objects="empty:"+sourceId;
  }
  for(i in 0...(provider.length:Int)){
   var id=identity(provider[i]);
   if(id==0)return {blocked:"entries"};
   objects+=id+",";
  }
  var app=lookup("base.ApplicationData").singleton;
  var person=identity(app.selfInfo);
  if(person==0)return null;
  var scene:Int=app.globelInfo.sceneId;
  var key=person+":"+identity(box)+":"+identity(ui)+":"+identity(list)+":"+scene+":"+resolved.origin;
  if(key!=view){page++;view=key;}
  if(objects!=contents){batch++;contents=objects;}
  var button=refreshControl(ui,list);
  if(button==null && parsed.paging!=null && parsed.paging.refresh=="control")return {blocked:"controls"};
  var buttonState=button==null ? "missing" : barrier(button);
  var ready=buttonState=="ready" || buttonState=="missing" ? buttonState : "disabled";
  // Choose one method before sending. Never retry an unconfirmed move
  // through another input path, which could skip a page.
  var pager=pageTarget(list,resolved,parsed,provider.length);
  var wheel=pager==null ? wheelTarget(list) : null;
  var mode=wheel!=null ? "wheel" : pager!=null ? pager.mode : "noWheel";
  return {list:list,provider:provider,wheel:wheel,button:button,scroll:wheel!=null || pager!=null,refresh:ready,total:provider.length,
    origin:resolved.origin,pager:pager,mode:mode,flags:pagingFlags(list),buttonState:buttonState,listState:barrier(list)};
 }
 // A visible list may still be useful even if the game no longer exposes
 // navigation. This reply never sets last/expires or arms an action.
 static function readOnly(action:String,raw:Dynamic,reason:String):String {
  if(action!="look")return "";
  return lookup("JSON").stringify({raw:raw,blocked:reason});
 }

 // A fee-free provider entry must own a single live
 // captioned button. Never infer payment status from an absent price.
 static function transferButton(current:Dynamic,parsed:Dynamic,slot:Int):InteractiveObject {
  var list:DisplayObjectContainer=current.list;
  var provider:Array<Dynamic>=current.provider;
  if(slot<0 || slot>=provider.length)return null;
  var entry:Dynamic=provider[slot];
  if(entry==null || lookup("EasyEscortWatch").boundFee(entry)!="free")return null;
  var roles=0,attacks=0,free=false,prize=false;
  for(t in (parsed.tags:Array<Dynamic>)){
   if(t.slot==null || t.slot!=slot)continue;
   if(t.kind=="cost")return null;
   if(t.kind=="role")roles++;
   if(t.kind=="attack" && t.value=="listener")attacks++;
   if(t.kind=="free")free=true;
   if(t.kind=="coupon" || t.kind=="copper")prize=true;
  }
  if(roles!=1 || attacks!=1 || !free || !prize)return null;
  var todo:Array<DisplayObject>=[list];
  var found:InteractiveObject=null;
  var count=0;
  while(todo.length>0){
   if(++count>600)return null;
   var node=todo.pop();
   var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(group!=null){
    if(group.numChildren+todo.length>600)return null;
    for(i in 0...group.numChildren)todo.push(group.getChildAt(i));
   }
   var field:TextField=untyped __as__(node,TextField);
   if(field==null || field.text!="传送攻击" || !shown(field))continue;
   var button=field.parent;
   if(button==null || !new RegExp("(^|::)ButtonNormal(Blue|Yellow)$").test(nameOf(button)) ||
      !button.hasEventListener("click"))continue;
   var owner=button.parent;
   while(owner!=null && owner!=list && !(untyped __in__("data",owner)))owner=owner.parent;
   if(owner==null || owner==list || (untyped owner.data)!=entry)continue;
   if(found!=null || !usable(button) || hitState(button)!="ok")return null;
   found=button;
  }
  return found;
 }

 static function browse(gate:String,action:String,expected:Int,deadline:Float):String {
  var transfer=new RegExp("^transfer[0-9]{1,3}$").test(action);
  if(gate!="EASY_LIST_0000000000000000000000" ||
      (action!="look" && action!="down" && action!="up" && action!="refresh" && !transfer))return "";
  try {
   var stamp=now();
   if(!(deadline>=stamp && deadline-stamp<=2000))return "";
   var before=last;
   var limit=expires;
   expiry.reset();
   forget(null);
   if(action!="look" && (before=="" || revision!=expected || stamp>limit))return "";
   var raw:String=lookup("EasyEscortWatch").read();
   if(raw==null || raw.length>16384 || raw.indexOf("{")!=0)return "";
   var parsed=lookup("JSON").parse(raw);
   if(parsed.state!="list")return "";
   if(parsed.evidence!=null && parsed.evidence.layout=="fallback")return readOnly(action,parsed,"unbound");
   var box=panel();
   if(box==null)return readOnly(action,parsed,"owner");
   var current:Dynamic=null;
   try {current=controls(box,parsed);}catch(_:Dynamic){return readOnly(action,parsed,"controls");}
   if(current==null)return readOnly(action,parsed,"controls");
   if(current.blocked!=null){
    if(action=="look" && current.blocked=="inactive")
     return lookup("JSON").stringify({raw:parsed,blocked:"inactive",listState:current.listState,buttonState:current.buttonState});
    return readOnly(action,parsed,current.blocked);
   }
   if(parsed.paging==null || parsed.paging.total!=current.total || parsed.evidence==null ||
      parsed.evidence.origin!=current.origin)return readOnly(action,parsed,"unbound");
   var wheel:Bool=current.scroll;
   var ready:String=current.refresh;
   var method:String=current.mode;
   var pager:Dynamic=current.pager;
   var recipient=pager==null ? current.wheel : pager.target;
   var frame=page+":"+batch+":"+identity(current.button)+":"+identity(recipient)+":"+ready+":"+method+":"+raw;
   if(action=="look"){
    last=frame;
    expires=stamp+1500;
    expiry.start();
    // Do not return an escaped JSON string inside JSON. The PPAPI bridge
    // in Flash 32 cannot always marshal the nested quotes.
    return lookup("JSON").stringify({raw:parsed,view:page,batch:batch,revision:++revision,
     scroll:wheel,refresh:current.refresh,mode:current.mode,flags:current.flags,listState:current.listState,buttonState:current.buttonState});
   }
   if(before!=frame || now()>deadline || now()>limit)return "";
   if(transfer){
    var button=transferButton(current,parsed,untyped __int__(action.substr(8)));
    if(button==null || now()>deadline || now()>limit)return "manual";
    button.dispatchEvent(new MouseEvent(MouseEvent.CLICK,false,false));
   }else if(action=="refresh"){
    if(current.refresh!="ready")return "";
    current.button.dispatchEvent(new MouseEvent(MouseEvent.CLICK,false,false));
   }else if(pager!=null){
    var first:Int=pager.first;
    var max=(current.total:Int)-3;
    var dest=action=="down" ? (first+3<max ? first+3 : max) : (first<3 ? 0 : first-3);
    if(dest<0 || dest>max || dest==first)return "";
    if(pager.mode=="index")pager.target.position=dest+(pager.offset==1 ? 1 : 0);
    else if(pager.mode=="percent"){
     var bar:Dynamic=pager.target;
     // The native getter can quantize to whole percentages. Use the
     // same tolerance as pageTarget and require a unique destination.
     var pct=dest*100/max;
     var whole=Math.round(pct);
     if(Math.round(whole*max/100)==dest)pct=whole;
     bar.value=pct;
     // A non-display scrollbar can require a change notification after
     // setting its value. Only notify the exact source before rows move.
     var dispatcher:flash.events.EventDispatcher=untyped __as__(bar,flash.events.EventDispatcher);
     if(dispatcher!=null && !(untyped __is__(bar,DisplayObject)) && dispatcher.hasEventListener("change") &&
        Math.abs(bar.value-pct)<0.51 && Math.round(bar.value*max/100)==dest &&
        current.origin=="layout")
      dispatcher.dispatchEvent(new flash.events.Event("change",false,false));
    }
    else return "";
   }else{
    if(!wheel)return "";
    current.wheel.dispatchEvent(new MouseEvent(MouseEvent.MOUSE_WHEEL,false,false,
     0,0,null,false,false,false,false,action=="down"?-3:3));
   }
   return "sent";
  }catch(_:Dynamic){return "";}
 }
}
