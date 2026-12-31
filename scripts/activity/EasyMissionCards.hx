#if flash
import flash.display.Sprite;
import flash.display.DisplayObjectContainer;
import flash.events.Event;
import flash.events.MouseEvent;
import flash.text.TextField;
import flash.text.TextFormat;
import flash.utils.Dictionary;
#end

@:keep class EasyMissionCards {
 // Only an explicit opt-out for a known task type can make a row eligible.
 public static function eligible(row:Dynamic):Bool {
  return row!=null && row.id!=null && row.id>0 && row.index!=null && row.index>=0 &&
   row.status==0 && row.flag==0 && row.desc!=null && row.desc!="";
 }

 public static function candidate(rows:Array<Dynamic>,excluded:Array<Int>):Dynamic {
  if(rows==null || rows.length>10)return null;
  var seen:Array<Int>=[];
  var next:Dynamic=null;
  for(row in rows){
   if(row==null || row.index==null || seen.indexOf(row.index)>=0)return null;
   seen.push(row.index);
   if(next==null && eligible(row) && excluded.indexOf(row.id)>=0)next=row;
  }
  return next;
 }

 #if flash
 static var panels:Dictionary;

 static function button(parent:Sprite,x:Float,y:Float,w:Int,text:String,click:Dynamic):Sprite {
  var b=new Sprite();
  b.x=x;b.y=y;b.mouseChildren=false;b.buttonMode=click!=null;
  b.graphics.beginFill(click==null?0x1b3044:0x235477);
  b.graphics.drawRoundRect(0,0,w,23,5,5);
  b.graphics.endFill();
  var label=new TextField();
  label.defaultTextFormat=new TextFormat("Microsoft YaHei",12,0xffffff);
  label.width=w-4;label.height=22;label.x=2;label.selectable=false;
  label.text=text;
  b.addChild(label);
  if(click!=null)b.addEventListener(MouseEvent.CLICK,function(e:MouseEvent){
   e.stopPropagation();
   if(b.parent==parent && b.stage!=null)click();
  });
  parent.addChild(b);
  return b;
 }

 static function toggle(s:Dynamic,id:Int):Void {
  var excluded:Array<Int>=s.excluded;
  var at=excluded.indexOf(id);
  if(at<0)excluded.push(id);else excluded.splice(at,1);
  draw(s);
 }

 // Never synthesize the paid command. Route the confirmed selection through
 // the visible renderer so the game's own confirmation settings still apply.
 static function findButton(root:DisplayObjectContainer,row:Dynamic):Dynamic {
  for(i in 0...root.numChildren){
   var child:Dynamic=root.getChildAt(i);
   if(!child.visible)continue;
   if(untyped __global__["flash.utils.getQualifiedClassName"](child)=="com.tencent.morefun.naruto.plugin.operatingActivity.activitys.christmas.item::ChrisTaskItem"){
    if(child.data==row && child.contains(child.skin.deleteBtn))return child.skin.deleteBtn;
   }else if(untyped __is__(child,DisplayObjectContainer)){
    var found=findButton(child,row);
    if(found!=null)return found;
   }
  }
  return null;
 }

 static function confirm(s:Dynamic,row:Dynamic):Void {
  var id:Int=row.id,index:Int=row.index;
  var panel:Sprite=s.panel;
  clear(panel);
  button(panel,0,0,340,"删除 1 张 · 5000 铜币 · "+(row.desc:String),null);
  button(panel,0,26,160,"取消",function(){draw(s);});
  button(panel,166,26,174,"确认删除这张卡",function(){
   try {
    if(s.pending || candidate(s.rows,s.excluded)!=row || row.id!=id || row.index!=index ||
       s.layout.parent!=panel.parent || !s.layout.visible){draw(s);return;}
    var target=findButton(s.layout,row);
    if(target!=null && target.visible && target.mouseEnabled && target.stage==panel.stage && s.layout.contains(target)){
     s.pending=true;
     draw(s,"等待确认，取消后请重开面板");
     target.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));
     return;
    }
   }catch(_:Dynamic){}
   draw(s,"请在原面板手动删除");
  });
 }

 static function clear(panel:Sprite):Void {
  while(panel.numChildren>0)panel.removeChildAt(0);
  panel.graphics.clear();
 }

 static function draw(s:Dynamic,message:String="勾选保留，同类卡一起设置"):Void {
  var panel:Sprite=s.panel;
  clear(panel);
  if(!s.open){
   button(panel,0,0,84,"筛选逻辑",function(){s.open=true;draw(s);});
   return;
  }
  var rows:Array<Dynamic>=s.rows,excluded:Array<Int>=s.excluded;
  var y=26;
  button(panel,0,0,252,message,null);
  button(panel,256,0,84,"保存收起",function(){s.open=false;draw(s);});
  for(row in rows){
   if(row==null)continue;
   var id:Int=row.id;
   var can=eligible(row);
   var mark=can?(excluded.indexOf(id)<0?"[√] 保留 ":"[ ] 筛出 "):"已保护 ";
   button(panel,0,y,340,mark+(row.desc:String),can?function(){toggle(s,id);}:null);
   y+=25;
  }
  var row=candidate(rows,excluded);
  if(s.pending){
   button(panel,0,y,340,"等待游戏刷新，未响应请重开面板",null);
  }else if(row!=null){
   button(panel,0,y,340,"核对待删卡片（5000 铜币/张）",function(){confirm(s,row);});
  }else if(rows.length<10){
   button(panel,0,y,340,"领取一次并筛选",function(){
    if(s.pending || panel.parent!=s.layout.parent)return;
    try {
     var command:Class<Dynamic>=untyped __global__["flash.utils.getDefinitionByName"]("operatingActivity.command.GetChristCardCommand");
     var request:Dynamic=untyped __new__(command);
     s.pending=true;
     draw(s,"等待刷新，未响应请重开面板");
     request.call();
    }catch(_:Dynamic){draw(s,"请通过任务商人领取");}
   });
  }
  panel.graphics.beginFill(0x102130,0.98);
  panel.graphics.drawRoundRect(-3,-3,346,y+30,6,6);
  panel.graphics.endFill();
 }

 public static function refresh(layout:Dynamic,rows:Array<Dynamic>):Void {
  try {
   if(layout==null)return;
   if(panels==null)panels=new Dictionary(true);
   var s:Dynamic=untyped panels[layout];
   if(layout.parent==null || rows==null || rows.length>10){close(layout);return;}
   if(s==null){
    var panel=new Sprite();
    panel.name="EasyMissionCardsPanel";
    panel.x=layout.x;panel.y=layout.y-24;
    s={layout:layout,panel:panel,excluded:[],open:false,pending:false,count:0,removed:null};
    s.removed=function(_:Event){close(layout);};
    untyped panels[layout]=s;
    layout.parent.addChild(panel);
    panel.addEventListener(Event.REMOVED_FROM_STAGE,s.removed);
   }
   s.rows=rows;
   if(s.pending && rows.length!=s.count)s.pending=false;
   s.count=rows.length;
   draw(s);
  }catch(_:Dynamic){close(layout);}
 }

 public static function close(layout:Dynamic):Void {
  try {
   if(panels==null || layout==null)return;
   var s:Dynamic=untyped panels[layout];
   if(s==null)return;
   untyped __delete__(panels,layout);
   s.panel.removeEventListener(Event.REMOVED_FROM_STAGE,s.removed);
   clear(s.panel);
   if(s.panel.parent!=null)s.panel.parent.removeChild(s.panel);
  }catch(_:Dynamic){}
 }
 #end
}
