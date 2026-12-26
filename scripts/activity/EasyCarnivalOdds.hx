#if flash
import flash.display.DisplayObjectContainer;
import flash.display.Sprite;
import flash.events.Event;
import flash.external.ExternalInterface;
import flash.filters.GlowFilter;
import flash.system.ApplicationDomain;
import flash.text.TextField;
import flash.text.TextFormat;
import flash.utils.Dictionary;
#end

// Estimates for the 16-cell lucky draw. These are community weights, not
// official odds. Never exclude an unfamiliar prize from the denominator.
@:keep class EasyCarnivalOdds {
 static function byId(id:Int):Int {
  return switch id {
   case 20400244,20400248,20400314: 1;
   case 1,20400040,20400214,20400254,20400255,20400256,20400317,20400323,20400329: 2;
   case 2,20400202,20400250,20400261,20400335,20400336,20400339: 3;
   case 3,10190070,10190261,10190519,10800005,12300033: 7;
   case 10190260,10190262,10190676,10200009,12300010,40701301,40702301,40703301,40704301,40705301: 14;
   case 10190259,10191235,10191406,12300009: 20;
   case 10800038,10840001,10840053: 30;
   default: 0;
  }
 }

 static function byName(name:String):Int {
  return switch name {
   case "宇智波鼬[和服]碎片","小南[神之天使]碎片","漩涡玖辛奈[血红辣椒]碎片": 1;
   case "忍者之印","忍者之魂","佐助[浪人]碎片","我爱罗[西装]碎片","波风水门碎片",
        "千手扉间[秽土转生]碎片","奇拉比[八尾人柱力]碎片","宇智波斑[秽土转生·解]碎片",
        "猿飞日斩[秽土转生]碎片","猿飞日斩[三代火影]碎片": 2;
   case "白[秽土转生]碎片","大蛇丸[晓]碎片","雏田[夏装]碎片","阿斯玛[夏装]碎片",
        "凯[夏装]碎片","卡卡西[夏装]碎片": 3;
   case "封印之卷","符咒材料包","稀有宝具精粹","高级试验剂","羁绊手札任选包": 7;
   case "修炼丸","体力药水","体力药水（50点）","高级精炼符","试验保护剂","高级试验保护剂",
        "3级攻击勾玉","3级生命勾玉","3级忍术勾玉","3级抗性勾玉","3级防御勾玉": 14;
   case "中级精炼符","试验剂","妙木山任选包","妙木山任选包（内含5）": 20;
   case "解印符","烤肉","铃铛": 30;
   default: 0;
  }
 }

 static function grade(weight:Int):String {
  return switch weight {
   case 1: "A";
   case 2: "B";
   case 3: "C";
   case 7: "D";
   case 14: "E";
   case 20: "F";
   case 30: "G";
   default: "?";
  }
 }

 static function measure(prizes:Dynamic,lookup:Int->Int->String):Dynamic {
  if(prizes==null || prizes.length!=11)return null;
  var weights:Array<Int>=[];
  var layout="";
  var next=0, total=0, coupons=0, unknown=0;
  for(slot in 0...16){
   // The five permanent jackpot tiles contribute 6 to the denominator.
   // B is a weight class, not an item ID. Only a returned award with id 1
   // is a five-discount coupon, even though slot 0 has that same weight.
   var weight=0;
   if(slot==0)weight=2;
   else if(slot==4 || slot==7 || slot==10 || slot==13)weight=1;
   else {
    var prize=prizes[next++];
    if(prize==null || prize.award==null || prize.award.length!=1)return null;
    var item=prize.award[0];
    if(item==null || !(item.id>0) || item.id>2147483647 || Math.floor(item.id)!=item.id)return null;
    var id:Int=item.id;
    var amount:Int=item.num==null?0:item.num;
    layout+=(next==1?"":",")+id+","+amount;
    if(id==1)coupons++;
    weight=byId(id);
    if(weight==0 && id>10){
     try { weight=byName(lookup(id,item.num)); }catch(_:Dynamic){}
    }
    if(weight==0)unknown++;
   }
   weights.push(weight);
   total+=weight;
  }
  return {weights:weights,total:total,coupons:coupons,unknown:unknown,layout:layout,
          chance:unknown==0 ? 2.0*coupons/total : null};
 }

 static function cumulative(p:Float,n:Int):Float return 1-Math.pow(1-p,n);

 static function draws(p:Float,target:Float):Int {
  // Only defined for 0 < p,target < 1. Subtract roundoff at exact boundaries.
  return Math.ceil(Math.log(1-target)/Math.log(1-p)-1e-10);
 }

 #if flash
 // One disposable, mouse-transparent layer per page. Draw only when the game
 // has finished refreshing its controls, including paths with early returns.
 static var pages:Dictionary;

 static function itemName(id:Int,count:Int):String {
  var bag:Dynamic=ApplicationDomain.currentDomain.getDefinition("bag.utils.BagUtils");
  return bag.createItemData(id,count).name;
 }

 static function label(layer:Sprite,x:Float,y:Float,text:String,color:Int,size:Int):Float {
  var line=new TextField();
  line.defaultTextFormat=new TextFormat("Microsoft YaHei",size,color,true);
  line.mouseEnabled=line.selectable=line.tabEnabled=false;
  line.autoSize=LEFT;
  line.multiline=true;
  line.text=text;
  line.x=x;
  line.y=y;
  line.filters=[new GlowFilter(0x171420,1,3,3,6)];
  layer.addChild(line);
  return line.height;
 }

 static function percent(chance:Float):String {
  if(chance>=0.99995)return ">99.99%";
  return (untyped (chance*100).toFixed(2))+"%";
 }

 static function draw(ui:DisplayObjectContainer,outcome:Dynamic,top:Float):Sprite {
  var layer=new Sprite();
  layer.mouseEnabled=layer.mouseChildren=layer.tabEnabled=layer.tabChildren=false;
  for(i in 0...16){
   var tile=ui.getChildByName("item"+i);
   if(tile==null)continue;
   var rect=tile.getRect(ui);
   label(layer,rect.right-14,rect.top,grade(outcome.weights[i]),0xffffff,11);
  }
  // Coordinates are in the Flash page's own layout, independent of screen zoom.
  var left=304;
  if(outcome.unknown>0){
   label(layer,left,top,"有未识别奖品（?），暂不估算",0xffdc83,12);
   return layer;
  }
  var p:Float=outcome.chance;
  label(layer,left,top,"五折券单抽估算 "+percent(p)+(p>0?"（非保底）":""),0xffdc83,13);
  if(p==0)return layer;
  var targets="目标概率与抽数", multi="至少中一次";
  for(i in 5...10)targets+="\n"+(i*10)+"%  "+draws(p,i/10)+" 抽";
  for(i in 1...7)multi+="\n"+(i*10)+" 抽  "+percent(cumulative(p,i*10));
  var height=label(layer,left,top+22,targets,0xffedbb,12);
  label(layer,left+122,top+22,multi,0xffedbb,12);
  var mean:String=untyped (1/p).toFixed(2);
  label(layer,left,top+22+height-4,"平均 "+mean+" 抽",0x9de8ff,12);
  return layer;
 }

 // Report just the numbers for the launcher's optional reminder. The display
 // remains usable even if the page has no bridge or countdown.
 static function signal(outcome:Dynamic,pool:Dynamic):Void {
  var value="null";
  try {
   if(outcome!=null && outcome.unknown==0 && outcome.coupons>0 &&
      pool.leftRefreshTime>0 && pool.leftRefreshTime<=86400 &&
      pool.lotteryTimesUlimit>=0 && pool.lotteryTimes>=0){
    var free:Int=Math.floor(pool.lotteryTimesUlimit-pool.lotteryTimes);
    var seconds:Int=Math.floor(pool.leftRefreshTime);
    var coupons:Int=outcome.coupons, total:Int=outcome.total;
    var layout:String=outcome.layout;
    value="["+coupons+","+total+","+(free<0?0:free)+","+seconds+",["+layout+"]]";
   }
  }catch(_:Dynamic){}
  try {
   if(ExternalInterface.available)
    ExternalInterface.call("easyLauncherGameFeature",'["carnival",'+value+']');
  }catch(_:Dynamic){}
 }

 static function detach(page:Dynamic):Void {
  try {
   if(pages==null)return;
   var state:Dynamic=untyped pages[page];
   if(state==null)return;
   untyped __delete__(pages,page);
   if(state.paint!=null)state.ui.removeEventListener(Event.EXIT_FRAME,state.paint);
   var layer:Sprite=state.layer;
   if(layer!=null && layer.parent!=null)layer.parent.removeChild(layer);
  }catch(_:Dynamic){}
 }

 public static function clear(page:Dynamic):Void {
  detach(page);
  signal(null,null);
 }

 public static function refresh(page:Dynamic,ui:Dynamic,rsp:Dynamic):Void {
  detach(page);
  try {
   if(ui==null || rsp==null || rsp.lotteryPool==null){signal(null,null);return;}
   var pool:Dynamic=rsp.lotteryPool;
   if(pages==null)pages=new Dictionary(true);
   var state:Dynamic={ui:ui,layer:null,paint:null};
   state.paint=function(_:Event):Void {
    try {
     ui.removeEventListener(Event.EXIT_FRAME,state.paint);
     state.paint=null;
     if((untyped pages[page])!=state)return;
     if(ui.stage==null){clear(page);return;}
     var outcome=measure(pool.lotteryPool,itemName);
     if(outcome==null){clear(page);return;}
     state.layer=draw(ui,outcome,ui.chargeLabel.y);
     ui.addChild(state.layer);
     signal(outcome,pool);
    }catch(_:Dynamic){clear(page);}
   };
   untyped pages[page]=state;
   ui.addEventListener(Event.EXIT_FRAME,state.paint);
  }catch(_:Dynamic){clear(page);}
 }
 #end
}
