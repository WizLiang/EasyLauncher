"""Run EasyEscortWatch.inspect on synthetic Flash controls with Haxe 4.3.3."""
from pathlib import Path
import subprocess
import tempfile

adapter = (Path(__file__).resolve().parents[1] / 'scripts/activity/EasyEscortWatch.hx').read_text(encoding='utf-8')
body = adapter[adapter.index(' static function scrollState('):adapter.rindex('}')]
body = body.replace('untyped __in__(key,bar)', 'Reflect.hasField(bar,key)')
body = body.replace('untyped bar[key]', 'Reflect.field(bar,key)')
body = body.replace('(untyped __typeof__(n))!="number"', '!Std.isOfType(n,Float)')
body = body.replace('untyped __global__["flash.utils.getQualifiedClassName"](node)', 'node.kind')
body = body.replace('untyped __global__["flash.utils.getQualifiedClassName"](panel)', '"Panel"')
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
  children.push(child);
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
  for(i in 0...97)panel.add("instance","点券");
  Sys.println(inspect(panel));
 }
''' + body + '}'
with tempfile.TemporaryDirectory() as work:
    (Path(work) / 'Harness.hx').write_text(source, encoding='utf-8')
    subprocess.run(['haxe', '--main', 'Harness', '--interp'], cwd=work, check=True)
