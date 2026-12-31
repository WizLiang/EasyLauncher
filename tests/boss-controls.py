"""Run the production controls() body against an in-memory Flash display tree.
Requires Haxe 4.3.3. Only the Flash platform types and intrinsics are substituted.
"""
from pathlib import Path
import tempfile
import subprocess
import re
s=Path(__file__).resolve().parents[1].joinpath('scripts/activity/EasyBoss.hx').read_text(encoding='utf-8')
s=(s[s.index(' static function controls'):s.index(' static function run')]+
   s[s.index(' static function layerOf'):s.index(' static function battleComponent')]+
   s[s.index(' static function confirmConflict'):s.index(' static function beastPrompt')])
s=re.sub(r'untyped __global__\["flash.utils.getQualifiedClassName"\]\((\w+)\)',r'\1.cls',s)
s=re.sub(r'untyped __as__\((\w+),[\w.]+\)',r'\1',s)
s=s.replace('untyped __in__(key,button)','Reflect.hasField(button,key)').replace('untyped button[key]','Reflect.field(button,key)').replace('untyped __typeof__(value)!="boolean"','!Std.isOfType(value,Bool)')
s=s.replace('untyped __in__("enabled",candidate)','true').replace('untyped __in__("enabled",button)','true').replace('new flash.geom.Point(box.x+box.width/2,box.y+box.height/2)','{x:box.x+box.width/2,y:box.y+box.height/2}')
s=s.replace('flash.text.TextFieldType.INPUT','"input"').replace('available(button)','button.enabled && button.mouseEnabled')
s=s.replace('available(target)','(target.enabled && target.mouseEnabled)')
s=s.replace('new flash.events.MouseEvent("click",true,false)','"click"')
s=re.sub(r'flash.display.Stage|flash.display.InteractiveObject|DisplayObjectContainer|DisplayObject|TextField','Item',s)
s=re.sub(r'new flash.events.MouseEvent\(eventType,[^)]*\)','eventType',s)
s=s.replace('flash.display.Sprite','Item')
s=s.replace('untyped rewardTargets[','rewardTargets[')
s=s.replace('new flash.utils.Dictionary(true)','new Map<Item,String>()').replace('flash.utils.Dictionary','Map<Item,String>')
source=('''
class Item {
 public var parent:Item;
 public var name="";
 public var cls="";
 public var text="";
 public var type="dynamic";
 public var alpha:Float=1;
 public var visible=true;
 public var enabled=true;
 public var selected:Dynamic=null;
 public var clicks=0;
 public var downs=0;
 public function dispatchEvent(event:String){if(event=="click") clicks++;else if(event=="mouseDown") downs++;}
 public var checked:Dynamic=null;
 public var isSelected:Dynamic=null;
 public var isChecked:Dynamic=null;
 public var mouseEnabled=true;
 public var mouseChildren=true;
 public var overlay:Item;
 public var hitArea:Item;
 public var centerOnly=false;
 public var edgeOnly=false;
 public var stageWidth=1200;
 public var stageHeight=800;
 public var width=300;
 public var children:Array<Item>=[];
 public var numChildren=0;
 public var top:Item;
 public function new(name="",cls="",text=""){this.name=name;this.cls=cls;this.text=text;}
 public function add(node:Item){children.push(node);numChildren++;node.parent=this;return node;}
 public function getChildAt(i:Int) return children[i];
 public function hasEventListener(s:String) return name=="pressOnly" ? s=="mouseDown" : name!="";
 public function contains(o:Item):Bool return o==this || (o.parent!=null && contains(o.parent));
 public var box={width:40,height:30,x:100,y:100};
 public function getBounds(s:Item) return box;
 public function place(x:Int,y:Int,w:Int,h:Int){box={x:x,y:y,width:w,height:h}; return this;}
 public function getObjectsUnderPoint(p:Dynamic) return overlay==null ||
  (centerOnly && p.x!=top.box.x+top.box.width/2) || (edgeOnly && p.x==top.box.x+top.box.width/2) ? [top] : [top,overlay];
}
class Smoke {
 static var defs:Dynamic={MAIN_UI:"main",FIGHT_UI:"fight"};
 static function lookup(name:String):Dynamic {
  if(name=="com.tencent.morefun.naruto.plugin.ui.layer.def.LayerDef")return defs;
  if(name=="com.tencent.morefun.naruto.plugin.ui.layer.LayerManager")
   return {singleton:{findLayerByName:function(key:String)return "layer:"+key}};
  throw name;
 }
'''+s+'''
 static function main(){
  if(layerOf("MAIN_UI")!="layer:main" || layerOf("FIGHT_UI")!="layer:fight" ||
     layerOf("UNKNOWN")!=null)throw "incorrect scene or combat layer";
  defs=null;
  if(layerOf("MAIN_UI")!=null)throw "missing layer definitions";
  if(captureWindow(0,200,600,1)!="closed" ||
     captureWindow(300,200,600,1)!="planned" ||
     captureWindow(200,200,600,2)!="planned" ||
     captureWindow(100,200,0,1)!="ended" ||
     captureWindow(100,200,-10,2)!="ended" ||
     captureWindow(100,0,60,1)!="unknown" ||
     captureWindow(100,200,60,0)!="unknown" ||
     captureWindow(100,200,60,1)!="open" ||
     captureWindow(100,200,60,2)!="open") throw "guild capture booking";
  var stage=new Item();
  function verify(expected:String,battle=false,beast=true) {
   var got=controls(stage,beast,battle);
   if(got.indexOf(";")>0){
    var pieces=got.split(";");
    var head=pieces[0].split(":");
    if(head[0].indexOf("fox")==0 && pieces.length!=2) throw "unexpected extra checkbox points";
    got=head[0]+":"+pieces[1]+":"+head[1]+":"+head[2];
   }
   if(got!=expected) throw expected+" != "+got;
  }
  var hud=stage.add(new Item("","guildBeast::Hud"));
  var label=hud.add(new Item("","","剩余攻击次数：2/2"));
  stage.top=hud.add(new Item("headBtn"));
  verify("map2:120:115:1200:800");
  var hidden=stage.add(new Item("","guildBeast::Hud"));
  hidden.add(new Item("","","剩余攻击次数：1/2"));
  hidden.add(new Item("headBtn"));
  hidden.visible=false;
  verify("map2:120:115:1200:800");
  hidden.visible=true;
  hidden.alpha=0;
  verify("map2:120:115:1200:800");
  var portrait=stage.top;
  stage.top=portrait.add(new Item());
  verify("map2:120:115:1200:800");
  stage.top=portrait;
  var decoration=stage.add(new Item());
  stage.overlay=decoration;
  decoration.mouseEnabled=false;
  verify("map2:120:115:1200:800");
  decoration.mouseEnabled=true;
  verify("direct-click-map2:120:115:1200:800");
  if(controls(stage,true,false,"press-map2-click")!="sent" || portrait.clicks!=1 || decoration.clicks!=0) throw "named split HUD";
  decoration.name="competingButton";
  verify("portrait21-named-button");
  controls(stage,true,false,"press-map2-click");
  if(portrait.clicks!=1 || decoration.clicks!=0) throw "competing button";
  decoration.name="";
  stage.centerOnly=true;
  verify("map2:110.8:115:1200:800");
  decoration.cls="ui::ConfirmDialog";
  verify("portrait-dialog");
  decoration.cls="";
  stage.centerOnly=false;
  decoration.mouseChildren=false;
  stage.overlay=decoration.add(new Item());
  verify("direct-click-map2:120:115:1200:800");
  decoration.mouseEnabled=false;
  verify("map2:120:115:1200:800");
  decoration.cls="ui::ConfirmDialog";
  verify("portrait-dialog");
  decoration.cls="";
  stage.overlay=null;
  hud.mouseChildren=false;
  verify("portrait21-named-parent");
  hud.mouseChildren=true;
  stage.top.enabled=false;
  verify("no-timer");
  stage.top.enabled=true;
  stage.top=label;
  verify("portrait21-named-label");
  label.mouseEnabled=false;
  verify("portrait-empty");
  label.mouseEnabled=true;
  label.text="剩余攻击次数：0/2";
  verify("map0");
  stage=new Item();
  var fight=stage.add(new Item("","battle::HUD"));
  stage.top=fight.add(new Item("btnRetreat"));
  verify("fight:120:115:1200:800",true,false);
  stage.overlay=stage.add(new Item());
  verify("covered",true,false);
  verify("direct-click-fight:120:115:1200:800",true,true);
  if(controls(stage,true,true,"press-fight-click")!="sent" || stage.top.clicks!=1) throw "beast retreat";
  stage.overlay.name="otherButton";
  verify("covered",true,true);
  stage.overlay.cls="ui::ConfirmDialog";
  verify("retreat-dialog",true,true);
  verify("retreat-dialog",true,false);
  stage.overlay=null;
  var prompt=stage.add(new Item());
  prompt.add(new Item("","","是否撤退？"));
  stage.top=prompt.add(new Item("btnOk"));
  verify("confirm:120:115:1200:800",true);
  verify("confirm:120:115:1200:800",true,false);
  stage.overlay=stage.add(new Item());
  verify("covered",true,false);
  if(controls(stage,true,true,"controls")!="flash-click-confirm")throw "passive foreground decoration";
  if(confirmConflict(stage,stage.top)!="")throw "passive art above native button";
  stage.overlay.name="differentButton";
  if(controls(stage,true,true,"controls")!="confirm-covered")throw "unrelated overlay";
  if(stage.top.clicks!=0 || stage.overlay.clicks!=0 || stage.top.downs!=0 || stage.overlay.downs!=0)throw "probe dispatched input";
  if(confirmConflict(stage,stage.top)!="confirm-covered")throw "independent button over native centre";
  stage.overlay.mouseEnabled=false;
  if(confirmConflict(stage,stage.top)!="")throw "pass-through artwork";
  stage.overlay=prompt.add(new Item("otherButton")).add(new Item());
  if(controls(stage,true,true,"controls")!="confirm-covered")throw "clickable ancestor";
  if(confirmConflict(stage,stage.top)!="confirm-covered")throw "native clickable ancestor";
  stage.overlay=prompt.add(new Item());
  prompt.cls="ui::RetreatDialog";
  if(controls(stage,true,true,"controls")!="flash-click-confirm")throw "missing dedicated confirmation";
  if(controls(stage,true,true,"press-fight-click")=="sent" || stage.top.clicks!=0)throw "stale retreat";
  if(controls(stage,true,true,"press-confirm-click")!="sent" || stage.top.clicks!=1)throw "confirm event";
  stage.overlay.name="otherButton";
  if(controls(stage,true,true,"press-confirm-click")=="sent" || stage.top.clicks!=1)throw "covered confirmation";
  stage.edgeOnly=true;
  if(controls(stage,true,true,"controls")!="flash-click-confirm")throw "clear centre";
  if(confirmConflict(stage,stage.top)!="")throw "native edge";
  if(controls(stage,true,false,"press-confirm-click")=="sent")throw "not a map action";
  if(controls(stage,false,true,"press-confirm-click")=="sent")throw "not a fox fallback";
  if(controls(stage,true,true,"press-confirm-click")!="sent" || stage.top.clicks!=2 || stage.overlay.clicks!=0)throw "wrong confirmation";
  stage.overlay.cls="ui::ConfirmDialog";
  if(controls(stage,true,true,"press-confirm-click")!="confirm-dialog")throw "unrelated modal";
  stage.overlay.cls="";
  stage.edgeOnly=false;
  stage.centerOnly=true;
  if(controls(stage,true,true,"press-confirm-click")!="confirm-covered" || stage.top.clicks!=2)throw "centre covered before send";
  stage.overlay=stage.top.add(new Item("otherButton"));
  if(confirmConflict(stage,stage.top)!="confirm-child")throw "nested native action";
  if(controls(stage,true,true,"press-confirm-click")!="confirm-child" || stage.top.clicks!=2 ||
     stage.overlay.clicks!=0 || stage.overlay.downs!=0)throw "nested action";
  stage.overlay.name="";
  if(controls(stage,true,true,"controls")!="flash-click-confirm")throw "passive nested label";
  var outer=stage.add(new Item("","ui::ModalContainer"));
  prompt.parent=outer;
  stage.overlay=prompt.add(new Item());
  if(controls(stage,true,true,"controls")!="flash-click-confirm")throw "own dialog ancestry";
  prompt.parent=stage;
  stage.centerOnly=false;
  stage.overlay=null;
  prompt.add(new Item("btnConfirm"));
  verify("unknown",true);
  stage=new Item();
  var reward=stage.add(new Item("","guildBeast::RewardPanel"));
  stage.top=reward.add(new Item("okBtn"));
  verify("reward:120:115:1200:800");
  if(controls(stage,true,false,"press-reward-click")!="sent" || stage.top.clicks!=1) throw "reward event";
  var original=stage.top;
  if(controls(stage,true,false,"retry-reward")!="sent" || original.clicks!=2)throw "same reward retry";
  var copy=new Item();
  var replacement=copy.add(new Item("","guildBeast::RewardPanel"));
  copy.top=replacement.add(new Item("okBtn"));
  if(controls(copy,true,false,"retry-reward")!="reward-changed" || copy.top.clicks!=0)throw "replacement reward";
  original.visible=false;
  stage.top=reward.add(new Item("okBtn"));
  if(controls(stage,true,false,"retry-reward")!="reward-changed" || stage.top.clicks!=0)throw "replacement button";
  if(!sameReward(reward,null,"native",false) || !sameReward(reward,null,"native",true) ||
     sameReward(replacement,null,"native",true) || sameReward(reward,original,"click",true))throw "wrong native panel";
  if(controls(stage,true,false,"press-reward-click")!="sent" || stage.top.clicks!=1)throw "next reward";
  // The actual reward is a second dialog after retreat, with the 0/2 HUD behind it.
  stage.add(new Item("","","剩余攻击次数：0/2"));
  reward.add(new Item("","","你们完成了与通灵兽的切磋，这些奖励是对你们实力的认可。"));
  stage.overlay=stage.add(new Item());
  if(controls(stage,true,false,"controls")!="flash-click-reward")throw "passive reward layer";
  stage.overlay.name="otherButton";
  stage.edgeOnly=true;
  if(controls(stage,true,false,"press-reward-click")!="sent" || stage.top.clicks!=2 ||
     stage.overlay.clicks!=0)throw "reward with edge interference";
  stage.edgeOnly=false;
  if(controls(stage,true,false,"press-reward-click")!="reward-covered" ||
     stage.top.clicks!=2 || stage.overlay.clicks!=0)throw "blocked reward centre";
  stage.overlay=new Item("","ui::ConfirmDialog");
  if(controls(stage,true,false,"press-reward-click")!="reward-dialog")throw "unrelated reward dialog";
  stage.overlay=stage.top.add(new Item("childAction"));
  if(controls(stage,true,false,"press-reward-click")!="reward-child")throw "nested reward action";
  stage.overlay=null;
  if(controls(stage,true,true,"press-reward-click")=="sent" ||
     controls(stage,false,false,"press-reward-click")=="sent")throw "reward in wrong activity";
  reward.add(new Item("btnConfirm"));
  if(controls(stage,true,false,"press-reward-click")=="sent" || stage.top.clicks!=2)throw "ambiguous reward";
  stage=new Item();
  var nameless=stage.add(new Item("","ui::Dialog"));
  var details=nameless.add(new Item("","","你们完成了与通灵兽的切磋，这些奖励是对你们实力的认可。"));
  stage.top=nameless.add(new Item("btnOk"));
  stage.overlay=stage.add(new Item());
  if(controls(stage,true,false,"controls")!="flash-click-reward")throw "alternate reward skin";
  details.text="是否花费元宝购买通灵兽奖励？";
  if(controls(stage,true,false,"press-reward-click")=="sent" || stage.top.clicks!=0)throw "unrelated offer";
  stage=new Item();
  stage.stageWidth=1440;
  stage.stageHeight=810;
  hud=stage.add(new Item());
  var caption=hud.add(new Item("","","万蛇")).place(755,23,36,22);
  hud.add(new Item("","","副本剩余时间：")).place(880,45,110,22);
  label=hud.add(new Item("","","剩余攻击次数：")).place(880,73,110,22);
  var digit=hud.add(new Item("","","2/2")).place(993,73,35,22);
  stage.top=hud.add(new Item("instance991")).place(642,24,80,80);
  hud.add(new Item("other")).place(805,46,74,74);
  verify("map2:682:64:1440:810");
  caption.text="蛞蝓";
  stage.overlay=stage.add(new Item());
  stage.centerOnly=true;
  verify("map2:663.6:64:1440:810");
  stage.overlay=null;
  stage.centerOnly=false;
  stage.overlay=hud.add(new Item());
  verify("direct-click-map2:682:64:1440:810");
  controls(stage,true,false,"press-map1-click");
  if(stage.top.clicks!=0) throw "stale count";
  if(controls(stage,true,false,"press-map2-click")!="sent" || stage.top.clicks!=1) throw "portrait event";
  stage.overlay.name="otherButton";
  verify("portrait21-layout-button");
  stage.overlay.cls="ui::ConfirmDialog";
  verify("portrait-dialog");
  controls(stage,true,false,"press-map2-click");
  if(stage.top.clicks!=1) throw "unexpected repeat";
  stage.overlay=stage.add(new Item());
  hud.width=1440;
  stage.top.name="pressOnly";
  verify("direct-mouseDown-map2:682:64:1440:810");
  controls(stage,true,false,"press-map2-click");
  if(stage.top.downs!=0 || stage.top.clicks!=1) throw "stale listener";
  if(controls(stage,true,false,"press-map2-mouseDown")!="sent" || stage.top.downs!=1) throw "mouse down";
  stage.overlay.name="otherButton";
  verify("portrait21-layout-button");
  stage.top.hitArea=stage.overlay;
  stage.overlay.mouseEnabled=false;
  verify("direct-mouseDown-map2:682:64:1440:810");
  stage.top.hitArea=null;
  var background=stage.add(new Item("scene")).place(0,0,1440,810);
  stage.overlay=background.add(new Item());
  verify("direct-mouseDown-map2:682:64:1440:810");
  background.place(0,0,250,100);
  verify("portrait21-layout-ancestor");
  stage.top.name="instance991";
  stage.overlay=null;
  digit.text="1/2";
  verify("map1:682:64:1440:810");
  digit.text="0/2";
  verify("map0");
  digit.visible=false;
  verify("no-count");
  label.text="剩余攻击次数：2/2";
  verify("map2:682:64:1440:810");
  stage.top.visible=false;
  verify("no-portrait");
  stage.top.visible=true;
  hud.add(new Item("other2")).place(610,25,70,70);
  verify("hud-multiple");
  stage=new Item();
  stage.stageWidth=1440;
  stage.stageHeight=810;
  fight=stage.add(new Item("","battle::HUD"));
  var vertical=fight.add(new Item("instance98","","撤\\r\\n退")).place(1300,744,60,52);
  stage.top=vertical;
  verify("fight:1330:770:1440:810",true);
  vertical.text="";
  verify("no-retreat",true);
  fight.add(new Item("","","手位:关")).place(1300,660,56,20);
  fight.add(new Item("","","血量:关")).place(1300,690,56,20);
  verify("fight:1330:770:1440:810",true,false);
  vertical.enabled=false;
  verify("no-retreat",true);
  vertical.enabled=true;
  fight.add(new Item("other")).place(1300,744,60,52);
  verify("hud-multiple",true);
  if(!beastScene("抓捕文太（木叶）") || !beastScene("抓捕文太(木叶)") || !beastScene("抓捕万蛇") ||
     !beastScene("抓捕蛞蝓") || beastScene("木叶村") || beastScene("文太") || beastScene("九尾入侵的木叶")) throw "beast map";
  var exits=new Item();
  var main=exits.add(new Item());
  exits.add(new Item("button","","离开"));
  var leave=main.add(new Item("button","","离开"));
  var paid=exits.add(new Item("button","","鼓舞"));
  exits.top=leave;
  exits.overlay=paid;
  if(topHit(exits,leave))throw "covered native control";
  if(leaveFox(exits,main)!="waiting" || leave.clicks!=0)throw "covered exit";
  exits.overlay=null;
  leave.enabled=false;
  if(leaveFox(exits,main)!="missing")throw "disabled exit";
  leave.enabled=true;
  if(leaveFox(exits,main)!="sent" || leave.clicks!=1 || paid.clicks!=0)throw "leave only";
  main.add(new Item("button","","离开"));
  if(leaveFox(exits,main)!="missing" || leave.clicks!=1)throw "ambiguous exit";
  if(!foxScene("九尾入侵") || !foxScene("九尾入侵的木叶") || foxScene("木叶村") || foxScene("九尾入侵预告")) throw "fox map";
  for(density in [1,2]) {
   stage=new Item();
   stage.stageWidth=1200*density;
   stage.stageHeight=800*density;
   hud=stage.add(new Item("","worldBoss::Hud"));
   var auto=hud.add(new Item("","","自动战斗")).place(568*density,220*density,55*density,18*density);
   label=hud.add(new Item("","","剩余次数：")).place(636*density,220*density,62*density,18*density);
   digit=hud.add(new Item("","","2")).place(704*density,220*density,14*density,18*density);
   var cb=hud.add(new Item("instance82","ui::CheckBox")).place(540*density,218*density,20*density,20*density);
   stage.top=cb;
   var at=":"+(550*density)+":"+(228*density)+":"+stage.stageWidth+":"+stage.stageHeight;
   verify("auto-unknown",false,false);
   cb.selected=false;
   verify("foxOff2"+at,false,false);
   cb.selected=true;
   digit.text="1";
   verify("foxOn1"+at,false,false);
   cb.checked=false;
   verify("auto-unknown",false,false);
   cb.selected=null;
   cb.place(540*density,218*density,83*density,20*density);
   verify("foxOff1"+at,false,false);
   cb.enabled=false;
   verify("auto-unknown",false,false);
   cb.enabled=true;
   stage.overlay=stage.add(new Item("","ui::ConfirmDialog"));
   verify("auto-dialog",false,false);
   stage.overlay.cls="";
   verify("covered",false,false);
   stage.overlay=null;
   digit.text="0";
   verify("fox0",false,false);
   digit.visible=false;
   verify("no-fox-count",false,false);
   label.text="剩余次数: 1";
   verify("foxOff1"+at,false,false);
   auto.visible=false;
   verify("no-auto",false,false);
   auto.visible=true;
   hud.add(new Item("dup")).place(541*density,217*density,20*density,20*density).isChecked=true;
   verify("hud-multiple",false,false);
  }
  trace("control smoke passed");
 }
}
''')

with tempfile.TemporaryDirectory() as work:
    Path(work, 'Smoke.hx').write_text(source, encoding='utf-8')
    subprocess.run(['haxe', '-main', 'Smoke', '--interp'], cwd=work, check=True)
