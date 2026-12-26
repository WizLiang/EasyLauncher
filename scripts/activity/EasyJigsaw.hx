#if flash
import flash.display.Sprite;
import flash.events.Event;
import flash.events.MouseEvent;
import flash.events.TimerEvent;
import flash.geom.Rectangle;
import flash.text.TextField;
import flash.text.TextFormat;
import flash.utils.Dictionary;
import flash.utils.Timer;
#end

@:keep class EasyJigsaw {
 // The native panel can sort the rows in descending difficulty. Keep the
 // progress in play order, but use the matching native item for each click.
 public static function rowIndices(rows:Array<Dynamic>):Array<Int> {
  if(rows==null || rows.length!=3)return null;
  var index=[-1,-1,-1];
  for(i in 0...3){
   var row=rows[i];
   if(row==null || (row.difficulty!=0 && row.difficulty!=1 && row.difficulty!=2) ||
      (row.state!=0 && row.state!=1 && row.state!=2))return null;
   var difficulty:Int=row.difficulty;
   if(index[difficulty]!=-1)return null;
   index[difficulty]=i;
  }
  return index;
 }

 // A renderer can keep a different instance of the same reward record.
 // Freeze the query values first, then compare the actual three controls.
 public static function snapshot(rows:Array<Dynamic>):Array<Dynamic> {
  var indices=rowIndices(rows);
  if(indices==null)return null;
  var result:Array<Dynamic>=[];
  for(i in indices){
   var row=rows[i];
   if(row.id==null || row.limit==null)return null;
   result.push({id:row.id,limit:row.limit,state:row.state});
  }
  return result;
 }
 public static function mismatch(expected:Array<Dynamic>,live:Array<Dynamic>,indices:Array<Int>):String {
  if(indices==null)return "未确认三档进度";
  for(d in 0...3){
   var row=live[indices[d]], old=expected[d];
   if(row.id!=old.id || row.limit!=old.limit)return "档位信息变化";
   if(row.state!=old.state)return "奖励状态变化";
  }
  return "";
 }

 // States are 0 (play), 1 (collect) and 2 (finished). Never repeat an action
 // just because another refresh or an old reply reached the panel.
 public static function next(states:Array<Int>,previous:Array<Int>):Int {
  if(states==null || states.length!=3)return -1;
  var first=3;
  for(i in 0...3){
   if(states[i]<0 || states[i]>2)return -1;
   if(first==3 && states[i]!=2)first=i;
  }
  if(previous!=null){
   var last=next(previous,null);
   if(last<0 || last>=3 || states[last]<=previous[last])return -1;
   for(i in 0...3)if(i!=last && states[i]!=previous[i])return -1;
  }
  return first;
 }

 #if flash
 static var panels:Dictionary;
 static var watches:Dictionary;
 static function find(ui:Dynamic):Dynamic {
  if(panels==null || ui==null)return null;
  return untyped panels[ui];
 }

 static function caption(s:Dynamic,text:String,ready:Bool=false):Void {
  s.label.text=text;
  s.button.mouseEnabled=ready;
  s.button.buttonMode=ready;
  s.button.alpha=ready?1:0.83;
 }

 static function cancelWait(s:Dynamic):Void {
  s.timer.reset();
  s.query=null;
  if(s.frame!=null){
   s.ui.removeEventListener(Event.EXIT_FRAME,s.frame);
   s.frame=null;
  }
  if(s.watching){
   s.watching=false;
   var items:Dynamic=s.items;
   for(i in 0...items.length){
    var item:Dynamic=items[i];
    untyped __delete__(watches,item);
   }
  }
 }

 static function stop(s:Dynamic,text:String):Void {
  if(s==null)return;
  cancelWait(s);
  s.running=false;
  s.previous=null;
  s.arm=null;
  caption(s,text);
 }

 static function waitFor(s:Dynamic,ms:Int,text:String):Void {
  s.timer.reset();
  s.timer.delay=ms;
  s.timer.start();
  caption(s,text);
 }

 // Position in local coordinates beside the panel controls, outside the
 // native game and collect buttons. Never use screen coordinates.
 static function place(ui:Dynamic,items:Dynamic):Sprite {
  var bounds:Rectangle=ui.getBounds(ui);
  var back:Rectangle=ui.goBackBtn.getBounds(ui);
  var close:Rectangle=ui.closeBtn.getBounds(ui);
  var avoid=[back,close];
  for(i in 0...3){
   var row=items[i].view;
   avoid.push(row.gameBtn.getBounds(ui));
   avoid.push(row.recieveBtn.getBounds(ui));
  }
  var w=110, h=32;
  var choices=[
   new Rectangle(back.right+8,back.y+(back.height-h)/2,w,h),
   new Rectangle(back.left-w-8,back.y+(back.height-h)/2,w,h),
   new Rectangle(close.left-w-8,close.y+(close.height-h)/2,w,h),
   new Rectangle(bounds.x+(bounds.width-w)/2,bounds.bottom-h-8,w,h)
  ];
  for(box in choices){
   if(!bounds.containsRect(box))continue;
   var clear=true;
   for(rect in avoid)if(rect.intersects(box))clear=false;
   if(!clear)continue;
   var b=new Sprite();
   b.name="EasyJigsawButton";
   b.x=box.x; b.y=box.y;
   b.mouseChildren=false;
   b.graphics.lineStyle(2,0xecc88b);
   b.graphics.beginFill(0x144766);
   b.graphics.drawRoundRect(0,0,w,h,10,10);
   b.graphics.endFill();
   var label=new TextField();
   var format=new TextFormat("Microsoft YaHei",14,0xffefd2,true);
   format.align=flash.text.TextFormatAlign.CENTER;
   label.defaultTextFormat=format;
   label.width=w; label.height=26; label.y=5;
   label.selectable=false; label.mouseEnabled=false;
   b.addChild(label);
   return b;
  }
  return null;
 }

 static function create(ui:Dynamic,items:Dynamic,reload:Dynamic):Dynamic {
  var b=place(ui,items);
  if(b==null)return null;
  var s:Dynamic={ui:ui,items:items,button:b,label:b.getChildAt(0),running:false,
   query:null,frame:null,previous:null,arm:null,removed:null,watching:false,timer:new Timer(15000,1)};
  s.removed=function(_:Event){close(ui);};
  s.timer.addEventListener(TimerEvent.TIMER_COMPLETE,function(_:TimerEvent){
   stop(s,"超时，请重开");
  });
  b.addEventListener(MouseEvent.CLICK,function(e:MouseEvent){
   e.stopPropagation();
   if(find(ui)!=s || b.stage==null || !b.mouseEnabled || s.running || s.query!=null)return;
   s.running=true;
   waitFor(s,15000,"核对进度");
   try {reload();}catch(_:Dynamic){stop(s,"请重开面板");}
  });
  untyped panels[ui]=s;
  ui.addEventListener(Event.REMOVED_FROM_STAGE,s.removed);
  ui.addChild(b);
  return s;
 }

 // The existing panel owns every refresh, including the callback after a
 // game or a claim. Bind the actual query object, not just its event type.
 public static function bind(ui:Dynamic,items:Dynamic,reload:Dynamic,query:Dynamic):Void {
  try {
   if(ui==null || items==null || items.length!=3 || query==null || reload==null)return;
   if(panels==null)panels=new Dictionary(true);
   var s=find(ui);
   if(s==null)s=create(ui,items,reload);
   if(s==null)return;
   if(s.items!=items){close(ui);return;}
   if(s.query==query)return;
   if(s.query!=null)cancelWait(s);
   s.query=query;
   waitFor(s,15000,"读取进度");
  }catch(_:Dynamic){close(ui);}
 }

 // Copy only the progress fields actually passed to each native render.
 // Public getters can change after the command has finished dispatching.
 public static function paint(item:Dynamic,data:Dynamic):Void {
  if(watches==null || item==null)return;
  try {
   var watch:Dynamic=untyped watches[item];
   if(watch==null)return;
   watch.value=null;
   if(data!=null)watch.value={difficulty:data.difficulty,id:data.id,limit:data.limit,state:data.state};
  }catch(_:Dynamic){}
 }

 public static function reply(ui:Dynamic,event:Dynamic):Void {
  var s=find(ui);
  if(s==null || s.query==null)return;
  try {
   var query=event.currentTarget;
   if(query!=s.query || s.frame!=null)return;
   if(query.ecode!=0){stop(s,"请重开面板");return;}
   // Like the panel items, the native reply is a typed Flash Vector.
   var data:Dynamic=query.list;
   if(data==null || data.length!=3){
    stop(s,"请重开面板");return;
   }
   var expected=snapshot([data[0],data[1],data[2]]);
   if(expected==null){stop(s,"难度或状态异常");return;}
   // Keep the native Vector dynamic, otherwise AVM2 casts it to Array (#1034).
   var items:Dynamic=s.items;
   if(watches==null)watches=new Dictionary(true);
   var slots:Array<Dynamic>=[];
   s.watching=true;
   for(i in 0...3){
    var slot:Dynamic={value:null};
    slots.push(slot);
    // Keep an object key for the Flash Dictionary, including Vector elements.
    var item:Dynamic=items[i];
    untyped watches[item]=slot;
   }
   // Process on the next frame, outside the game's own render callback.
   var frames=0;
   s.frame=function(_:Event){
    if(find(ui)!=s || s.query!=query)return;
    try {
     var rows:Array<Dynamic>=[slots[0].value,slots[1].value,slots[2].value];
     var indices=rowIndices(rows);
     var reason=mismatch(expected,rows,indices);
     if(reason!=""){
      if(++frames>=8){
       var count=0;
       for(row in rows)if(row!=null)count++;
       stop(s,count==3?reason:"已停止，仅"+count+"/3档");
      }
      return;
     }
     cancelWait(s);
     advance(s,rows,indices);
    }catch(_:Dynamic){stop(s,"请重开面板");}
   };
   ui.addEventListener(Event.EXIT_FRAME,s.frame);
  }catch(_:Dynamic){stop(s,"请重开面板");}
 }

 static function advance(s:Dynamic,rows:Array<Dynamic>,indices:Array<Int>):Void {
  var items:Dynamic=s.items, ui:Dynamic=s.ui;
  var states:Array<Int>=[];
  for(i in indices)states.push(rows[i].state);
  var index=next(states,s.previous);
  if(index<0){stop(s,"进度未确认");return;}
  if(index==3){stop(s,"全部已领取");return;}
  if(!s.running){caption(s,"一键完成",true);return;}

  var item=items[indices[index]], row=item.view;
  var play=states[index]==0;
  var target:Dynamic=play?row.gameBtn:row.recieveBtn;
  if(ui.stage==null || !ui.visible || !row.visible || !ui.contains(row) ||
     target==null || target.stage!=ui.stage || !row.contains(target) ||
     !target.visible || !target.mouseEnabled || !target.enabled){
   stop(s,"请检查面板");return;
  }
  s.previous=states;
  var difficulty=["简单","普通","困难"][index];
  waitFor(s,play?210000:15000,difficulty+(play?"拼图中":"领奖中"));
  s.arm=play?item:null;
  target.dispatchEvent(new MouseEvent(MouseEvent.CLICK,true));
  if(s.arm!=null)stop(s,"请检查拼图");
 }

 // Set the existing mini-game's local opt-in only during the synchronous
 // button click above. Normal manual launches keep their original options.
 public static function prepare(ui:Dynamic,item:Dynamic,options:Dynamic):Void {
  var s=find(ui);
  if(s==null || !s.running)return;
  try {
   if(s.arm==null || s.arm!=item || item.data.state!=0 || options==null){
    stop(s,"已停止");return;
   }
   s.arm=null;
   options.easyJigsaw="1";
  }catch(_:Dynamic){stop(s,"请检查拼图");}
 }

 public static function reward(ui:Dynamic,event:Dynamic):Void {
  var s=find(ui);
  if(s==null || !s.running)return;
  try {
   if(event.currentTarget.ecode!=0)stop(s,"领奖未确认");
  }catch(_:Dynamic){stop(s,"领奖未确认");}
 }

 public static function close(ui:Dynamic):Void {
  try {
   var s=find(ui);
   if(s==null)return;
   untyped __delete__(panels,ui);
   ui.removeEventListener(Event.REMOVED_FROM_STAGE,s.removed);
   cancelWait(s);
   if(s.button.parent==ui)ui.removeChild(s.button);
  }catch(_:Dynamic){}
 }
 #end
}
