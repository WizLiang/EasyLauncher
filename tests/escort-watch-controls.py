"""Run EasyEscortWatch.inspect on synthetic Flash controls with Haxe 4.3.3."""
from pathlib import Path
import subprocess
import tempfile

adapter = (Path(__file__).resolve().parents[1] / 'scripts/activity/EasyEscortWatch.hx').read_text(encoding='utf-8')
body = adapter[adapter.index(' static function scrollState('):adapter.rindex('}')]
body = body.replace('untyped __is__(', 'Std.isOfType(')
body = body.replace('untyped __in__(key,item)', 'Reflect.hasField(item,key)')
body = body.replace('untyped item[key]', 'Reflect.field(item,key)')
body = body.replace('(untyped __typeof__(n))=="number"', 'Std.isOfType(n,Float)')
body = body.replace('(untyped __typeof__(entry))!="object"', '!Reflect.isObject(entry)')
body = body.replace('untyped __global__["flash.utils.getQualifiedClassName"](node)', 'node.kind')
body = body.replace('lookup("bag.utils.BagUtils")', '{MONEY_ID:10, DIANQUAN_ID:11, YUANBAO_ID:12}')
body = body.replace('untyped __as__(node,TextField)', 'node.field ? node : null')
body = body.replace('untyped __as__(node,DisplayObjectContainer)', 'node.field ? null : node')
body = body.replace('lookup("JSON").stringify', 'haxe.Json.stringify')
body = body.replace('TextFieldType.INPUT', '"input"')
for kind in ('DisplayObjectContainer', 'DisplayObject', 'TextField'):
    body = body.replace(':' + kind, ':Item')

source = '''
class RegExp {
 var pattern:EReg;
 public function new(rule:String, flags:String="") { pattern = new EReg(rule,flags); }
 public function test(s:String) return pattern.match(s);
}
class Item {
 public var field:Bool;
 public var parent:Item;
 public var enabled=true;
 public var mouseEnabled=true;
 public var buttonMode=false;
 public var click=false;
 public function hasEventListener(name:String) return click && name=="click";
 public var name:String;
 public var text:String;
 public var y:Int;
 public var visible=true;
 public var kind="Sprite";
 public var width=10;
 public var height=100;
 public var minScrollPosition:Dynamic=0;
 public var scrollPosition:Dynamic=0;
 public var maxScrollPosition:Dynamic=10;
 public var scrollPercent:Dynamic;
 public var scroller:Dynamic;
 public var itemId:Dynamic;
 public var itemData:Dynamic;
 public var list:Dynamic;
 public var dataProvider:Dynamic;
 public var data:Dynamic;
 public var alpha=1;
 public var type="dynamic";
 public var displayAsPassword=false;
 public var children:Array<Item>=[];
 public var numChildren(get,never):Int;
 public var length(get,never):Int;
 function get_numChildren() return children.length;
 function get_length() return text.length;
 public function new(name:String, text:String, y:Int){
  this.name=name; this.text=text; this.y=y; field=text!="";
 }
 public function add(name:String="instance",text:String="",y:Int=0){
  var child=new Item(name,text,y);
  child.parent=this; children.push(child);
  return child;
 }
 public function getChildAt(i:Int) return children[i];
}
class Harness {
 static function visibleY(node:Item):Float return node.y;
 static function main(){
  var panel=new Item("box","",0);
  panel.add("quota","今日剩余可劫掠次数： 1/3");
  var list=panel.add();
  for(i in 0...3){
   var row=list.add();
   row.add("instance",(i+1)+"区-样本"+i,100+i*70);
   row.add("route","押送物品至山谷",80+i*70);
   var button=row.add(i==0?"attackBtn":"btnAttack","",90+i*70);
   button.add().add("label","传送攻击",90+i*70);
  }
  Sys.println(inspect(panel));
  for(row in list.children)row.children[2].name="instance";
  Sys.println(inspect(panel));
  var bar=panel.add();
  list.children[0].children[2].kind="naruto.component.controls::ButtonNormalYellow";
  list.children[1].children[2].buttonMode=true;
  list.children[1].children[2].click=true;
  list.children[2].children[2].kind="ui::MovieClipButton";
  list.children[2].children[2].enabled=false;
  list.children[2].children[2].click=true;
  bar.kind="synthetic::VerticalScrollBar";
  bar.add("scrollBar");
  var btn=panel.add("refreshBtn");
  btn.add("caption","刷新列表");
  Sys.println(inspect(panel));
  bar.scrollPosition=5;
  Sys.println(inspect(panel));
  bar.scrollPosition=10;
  btn.name="instance";
  Sys.println(inspect(panel));
  bar.scrollPosition="10";
  Sys.println(inspect(panel));
  bar.scrollPosition=bar.maxScrollPosition=0;
  Sys.println(inspect(panel));
  var second=panel.add("vScrollBar");
  Sys.println(inspect(panel));
  second.visible=false;
  bar.visible=false;
  var horizontal=panel.add("scrollBar");
  horizontal.width=200;
  btn.visible=false;
  panel.add("instance","取消委托");
  Sys.println(inspect(panel));
  var skin=panel.add();
  skin.kind="com.tencent.morefun.naruto.plugin.ui::EasyLayoutScrollBar_3_Skin";
  skin.minScrollPosition=null;
  var refresh=panel.add();
  refresh.kind="naruto.component.controls::ButtonNormalBlue";
  refresh.add().add("label","刷新列表");
  Sys.println(inspect(panel));
  skin.kind="naruto.component.controls::ScrollBar_3";
  for(p in [0.0,0.5,1.0,2.0]){
   skin.scrollPercent=p;
   Sys.println(inspect(panel));
  }
  skin.visible=false;
  list.kind="com.tencent.morefun.naruto.plugin.ui.components.layouts::EasyLayout";
  var track=list.add();
  list.scroller={kind:"com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar",lineCount:6,value:100,bar:track};
  var iconType="com.tencent.morefun.naruto.plugin.exui.item::ItemIcon";
  var one=list.children[0].add("reward").add();
  one.kind=iconType; one.itemId=11;
  var two=list.children[1].add("awardItems").add();
  two.kind=iconType; two.itemData={itemId:10};
  var three=list.children[2].add("reward").add();
  three.kind=iconType; three.itemId=12;
  var cost=list.children[1].add("cost").add();
  cost.kind=iconType; cost.itemId=11;
  cost.add("couponIcon"); cost.add("txt","点券");
  list.children[1].add("portrait").add("dianQuanIcon");
  Sys.println(inspect(panel));
  one.itemData={itemId:10};
  two.itemId="10";
  list.scroller.value=101;
  Sys.println(inspect(panel));
  panel.kind="test::EscortTaskRobPanel";
  panel.list=list;
  list.scroller.value=0;
  one.parent.visible=two.parent.visible=three.parent.visible=false;
  var a={rewardList:[{itemId:11},{itemId:77}]};
  var b={awardItems:[{itemData:{itemId:10}}]};
  var c={cost:{itemId:11}};
  var provider:Array<Dynamic>=[a,b,c,{}];
  list.dataProvider=provider;
  for(i in 0...3){
   list.children[i].kind="test::EscortTaskRobCell";
   list.children[i].data=provider[i];
  }
  list.children[0].add("instance","免费",95);
  list.children[1].add("instance","消耗",165);
  Sys.println(inspect(panel));
  provider[3]=a;
  Sys.println(inspect(panel));
  provider[3]={}; provider.unshift({}); provider.pop();
  list.scroller.value=100;
  Sys.println(inspect(panel));
  list.children[2].add("rewardCoupon");
  Sys.println(inspect(panel));
  list.dataProvider=null;
  Sys.println(inspect(panel));
  for(i in 0...97)panel.add("instance","点券");
  Sys.println(inspect(panel));
 }
''' + body + '}'
with tempfile.TemporaryDirectory() as work:
    (Path(work) / 'Harness.hx').write_text(source, encoding='utf-8')
    subprocess.run(['haxe', '--main', 'Harness', '--interp'], cwd=work, check=True)
