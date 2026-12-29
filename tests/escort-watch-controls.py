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
body = body.replace('(untyped __typeof__(name))!="string"', '!Std.isOfType(name,String)')
body = body.replace('(untyped __typeof__(amount))=="number"', 'Std.isOfType(amount,Float)')
body = body.replace('(untyped __typeof__(source))!="object"', '!Reflect.isObject(source)')
for field in ('entry', 'obj'):
    body = body.replace(f'(untyped __typeof__({field}))!="object"', f'!Reflect.isObject({field})')
body = body.replace('untyped __in__("needRobCost",entry)', 'Reflect.hasField(entry,"needRobCost")')
for field in ('free', 'charge'):
    body = body.replace(f'(untyped __typeof__({field}))=="boolean"', f'Std.isOfType({field},Bool)')
# Fault injection belongs only in this interpreter fixture. No Flash objects or personal data.
for method, flag in [('boundRewards', 1), ('boundCurrency', 2), ('boundFee', 4)]:
    first = body.index('{', body.index(f'static function {method}(')) + 1
    body = body[:first] + f' if(Reflect.hasField(entry,"faults") && (entry.faults & {flag})!=0)throw "private-sentinel";' + body[first:]
body = body.replace('untyped __global__["flash.utils.getQualifiedClassName"](node)', 'node.kind == null ? "Object" : node.kind')
body = body.replace('lookup("bag.utils.BagUtils")', '{MONEY_ID:10, DIANQUAN_ID:11, YUANBAO_ID:12}')
body = body.replace('untyped __as__(node,TextField)', 'node.field ? node : null')
body = body.replace('untyped __as__(node,DisplayObjectContainer)', 'node.field ? null : node')
body = body.replace('lookup("JSON").stringify', 'haxe.Json.stringify')
body = body.replace('TextFieldType.INPUT', '"input"')
for kind in ('DisplayObjectContainer', 'DisplayObject', 'TextField'):
    body = body.replace(':' + kind, ':Item')

# Exercise the exact fallback selector from the optional, separately compiled
# navigation adapter. The test only asks for a candidate and never dispatches input.
browse = (Path(__file__).resolve().parents[1] / 'scripts/activity/EasyEscortBrowse.hx').read_text(encoding='utf-8')
pager = browse[browse.index(' static function pageTarget('):browse.index(' static function pagingFlags(')]
barrier = browse[browse.index(' static function barrier('):browse.index(' static function usable(')]
barrier = barrier.replace('InteractiveObject', 'Item').replace('node.stage', 'null')
for attr in ('enabled','disable'):
    barrier = barrier.replace(f'untyped __in__("{attr}",current)', f'Reflect.hasField(current,"{attr}")')
footer = browse[browse.index(' static function refreshControl('):browse.index(' static function wheelTarget(')]
footer = footer.replace('untyped __as__(node,DisplayObjectContainer)', 'node.field ? null : node')
footer = footer.replace('untyped __as__(node,TextField)', 'node.field ? node : null')
footer = footer.replace('flash.text.TextFieldType.INPUT', '"input"').replace('lookup("EasyEscortWatch")', '{visibleY:visibleY}')
for kind in ('DisplayObjectContainer','DisplayObject','InteractiveObject','TextField'):
    footer = footer.replace(kind,'Item')
pager = (barrier + footer + pager).replace('list:DisplayObjectContainer', 'list:Item')
pager = pager.replace('untyped __is__(source,DisplayObject)', 'Std.isOfType(source,Item)')
for key in ('enabled', 'position', 'scroller'):
    pager = pager.replace(f'untyped __in__("{key}",list)', f'Reflect.hasField(list,"{key}")')
pager = pager.replace('(untyped __typeof__(t.slot))!="number"', '!Std.isOfType(t.slot,Float)')
pager = pager.replace('(untyped __typeof__(pos))=="number"', 'Std.isOfType(pos,Float)')
for key in ('value', 'lines'):
    pager = pager.replace(f'(untyped __typeof__({key}))!="number"', f'!Std.isOfType({key},Float)')
pager = pager.replace('untyped __in__("bar",source)', 'Reflect.hasField(source,"bar")')
pager = pager.replace('untyped __in__("enabled",source)', 'Reflect.hasField(source,"enabled")')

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
 public var disable=false;
 public var covered=false;
 public var mouseEnabled=true;
 public var mouseChildren=true;
 public var position:Dynamic;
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
 public var robInfo:Dynamic;
 public var taskInfo:Dynamic;
 public var list:Dynamic;
 public var dataProvider:Dynamic;
 public var row:Dynamic;
 public var column:Dynamic;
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
 public function contains(item:Item):Bool return children.indexOf(item)>=0;
 public var fails=0;
 public function getChildAt(i:Int) {
  if(fails>0){fails--; throw "fixture-private-value";}
  return children[i];
 }
}
class Harness {
 static var model:Dynamic;
 static function taskModel():Dynamic return model;
 static function visibleY(node:Item):Float return node.y;
 static function nameOf(n:Dynamic):String return n.kind;
 static function shown(n:Item):Bool return n.visible && n.alpha>0;
 static function activeFrame(item:Item):Bool return item.kind=="test::EscortTaskRobPanel";
 static function parentKind(item:Item):String return "parent";
 static function passiveSkin(item:Item):Bool return item.kind=="flash.display::MovieClip" && !item.buttonMode;
 static function hitState(item:Item):String return item.covered ? "covered" : "ok";
 static function checkPaging(){
  var list=new Item("list","",0);
  list.kind="com.tencent.morefun.naruto.plugin.ui.components.layouts::EasyLayout";
  list.row=3;list.column=1;list.position=0;list.mouseEnabled=false;
  var owner={origin:"layout"};
  var data={paging:{total:6},tags:[for(i in 0...3){kind:"role",slot:i}]};
  function expect(mode:String){
   var p=pageTarget(list,owner,data,6);
   if(mode==null){if(p!=null)throw "unexpected page candidate";return;}
   if(p==null || p.mode!=mode || p.first!=data.tags[0].slot)throw "unexpected navigation mode";
   if(p.target!=(mode=="index" ? list : list.scroller))throw "wrong navigation target";
  }
  expect("index");
  var ui=new Item("ui","",0);
  var button=ui.add("btnRefresh");button.click=true;
  button.add("text","刷新列表");
  if(refreshControl(ui,list)!=button)throw "lost refresh";
  var duplicate=ui.add("text","刷新列表");
  if(refreshControl(ui,list)!=null)throw "ambiguous refresh";
  duplicate.visible=false;
  if(refreshControl(ui,list)!=button)throw "hidden duplicate";
  button.add("price","1");
  if(refreshControl(ui,list)!=null)throw "paid refresh";
  list.parent=new Item("parent","",0);
  list.parent.mouseChildren=false;expect(null);
  list.parent.mouseChildren=true;list.parent.enabled=false;expect(null);
  list.parent.kind="flash.display::MovieClip";expect("index");
  list.covered=true;expect(null);list.covered=false;
  list.parent.disable=true;expect(null);list.parent.disable=false;
  list.parent.buttonMode=true;expect(null);list.parent.buttonMode=false;
  list.parent.mouseChildren=false;expect(null);
  list.parent.kind="test::EscortTaskRobPanel";expect(null);
  list.parent.mouseChildren=true;expect("index");
  list.covered=true;expect(null);list.covered=false;
  list.parent.disable=true;expect(null);list.parent.disable=false;
  list.parent=null;
  data.tags[1].slot=0;expect(null);
  data.tags[1].slot=1;
  list.position=1;expect(null);
  list.position=0;list.mouseChildren=false;expect(null);
  list.mouseChildren=true;list.enabled=false;expect(null);
  list.enabled=true;list.visible=false;expect(null);
  list.visible=true;list.column=2;expect(null);
  list.column=1;owner.origin="task";expect(null);
  owner.origin="layout";data.tags[1].slot=5;expect(null);
  data.tags[1].slot=1;list.scroller=new Item("foreign","",0);expect(null);
  list.scroller={kind:"com.tencent.morefun.naruto.plugin.ui.components.scrollers::ScrollBar",value:0,lineCount:3};
  list.scroller.bar={};
  list.position=0;expect("percent");
  list.position=1;expect("percent");
  list.scroller.value=25;list.position=0;expect(null);
  list.scroller.value=0;list.scroller.bar=null;
  list.position=1;expect("index");
  if(pageTarget(list,owner,data,6).offset!=1)throw "lost one-based offset";
  list.scroller.value=50;expect(null);
  list.scroller.value=0;list.position=null;expect("percent");
  list.scroller.value=-0.2;expect(null);
  list.scroller.value=0;list.scroller.lineCount="3";expect(null);
  list.scroller.lineCount=3;list.scroller.enabled=false;expect(null);
  list.scroller.enabled=true;list.scroller.value=25;expect(null);
  list.scroller.value=100;
  for(t in data.tags)t.slot+=3;
  expect("percent");
  list.scroller.value=100.2;expect(null);
  list.scroller.value=100;
  list.position=3;expect("index");
  data.tags.pop();expect(null);
 }
 static function main(){
  checkPaging();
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
  // The actual list may be nested below a skin, not UI's immediate child.
  panel.list=null;
  panel.children.remove(list);
  var ui=panel.add();
  ui.kind="test::EscortTaskRobPanelUI";
  ui.list=list;
  var wrap=ui.add();
  wrap.children.push(list);
  list.parent=wrap;
  for(i in 0...3)list.children[i].kind="test::WrappedRow";
  list.dataProvider=provider;
  list.children[2].children.pop();
  var explicit={robRewardList:[{itemId:11}]};
  list.children[0].data=provider[1]=explicit;
  var cash={robRewardMoney:70};
  list.children[1].data=provider[2]=cash;
  Sys.println(inspect(panel));
  ui.list=ui.add();
  Sys.println(inspect(panel));
  ui.list=list;
  if(boundFee({isFreeRob:true})!="free" || boundFee({isFreeRob:true,needRobCost:false})!="free")
   throw "missing explicit waiver";
  var malformed:Array<Dynamic>=[0,1,null,"false","",{},true];
  for(flag in malformed)
   if(boundFee({isFreeRob:true,needRobCost:flag})=="free")throw "ambiguous fee was treated as free";
  // Repeated snapshots of one empty Vector must keep its identity even
  // though the scanner allocates a fresh array on every conversion.
  var empty:Dynamic={kind:"__AS3__.vec::Vector.<Object>",length:0};
  var wrapper:Dynamic={kind:"test::ArrayCollection",source:empty};
  for(candidate in [empty,wrapper]){
   list.dataProvider=candidate;
   var observed:Dynamic={};
   if(listData(list,panel,observed).length!=0 || observed.providerSource!=empty)throw "lost empty source";
   if(listData(list,panel,observed).length!=0 || observed.providerSource!=empty)throw "unstable empty source";
  }
  wrapper.source={kind:"__AS3__.vec::Vector.<Object>",length:0};
  var replacement:Dynamic={};
  if(listData(list,panel,replacement).length!=0 || replacement.providerSource!=wrapper.source)throw "missed refresh";
  list.dataProvider={kind:"test::ArrayCollection",source:provider};
  Sys.println(inspect(panel));
  list.dataProvider={kind:"test::unknown",length:3,source:provider};
  Sys.println(inspect(panel));
  list.dataProvider=provider;
  list.children[0].data={robRewardList:[{itemId:11}]};
  Sys.println(inspect(panel));
  // Skin placeholder wraps the real view, or sits beside the runtime grid.
  list.children[0].data=provider[1];
  ui.list=wrap;
  Sys.println(inspect(panel));
  ui.list=ui.add();
  list.row=3; list.column=1;
  ui.children.remove(wrap); panel.children.push(wrap); wrap.parent=panel;
  Sys.println(inspect(panel));
  var second=ui.add(); second.kind=list.kind;
  Sys.println(inspect(panel));
  second.visible=false;
  list.children[0].data=null;
  Sys.println(inspect(panel));
  list.children[0].data=provider[2];
  Sys.println(inspect(panel));
  list.children[0].data=provider[1];
  var other=ui.add("instance","目标：别处",100);
  Sys.println(inspect(panel));
  other.visible=false;
  Sys.println(inspect(panel));
  ui.list=second;
  Sys.println(inspect(panel));
  ui.list=wrap;
  wrap.children.remove(list);
  Sys.println(inspect(panel));
  wrap.children.push(list);
  var duplicate=panel.add(); duplicate.kind=ui.kind;
  Sys.println(inspect(panel));
  duplicate.visible=false;
  list.children[0].data=provider[1]={cfg:{robRewardDianQuan:70,rewardMoney:10,needRobCost:true},isFreeRob:true};
  list.children[1].data=provider[2]={taskInfo:{robReward:{money:23}},needRobCost:true};
  list.children[2].data=provider[3]={cfg:{rewardMoney:50},isFreeRob:1,needRobCost:0};
  Sys.println(inspect(panel));
  list.children[2].data=provider[3]={robReward:{money:42,coupon:9},isFreeRob:true,needRobCost:true};
  Sys.println(inspect(panel));
  list.children[2].data=provider[3]={robReward:{dianQuan:31},isFreeRob:true,needRobCost:false};
  Sys.println(inspect(panel));
  list.children[2].data=provider[3]={robReward:{money:53},isFreeRob:false,needRobCost:true};
  Sys.println(inspect(panel));
  list.dataProvider=null;
  model={escortRobList:provider,escortFreeAcceptRemainderNum:99};
  list.children[2].data=null;
  list.children[2].robInfo=provider[3];
  Sys.println(inspect(panel));
  list.children[2].taskInfo=provider[2];
  Sys.println(inspect(panel));
  list.children[2].taskInfo=null;
  model={escortRobList:provider,escortTaskRobList:[{}]};
  Sys.println(inspect(panel));
  model=null;
  panel.data={robTaskList:provider};
  list.children[2].robInfo=provider[3]={taskInfo:{cfg:{robRewardCoupon:9,receiveDeductYuanbao:10}}};
  Sys.println(inspect(panel));
  panel.data=null;
  model={escortFreeAcceptRemainderNum:1,escortRemainderNum:3,robList:provider};
  Sys.println(inspect(panel));
  model=null;
  list.dataProvider=provider;
  var opaque=ui.add("scrollBar"); opaque.add(); opaque.fails=2;
  Sys.println(inspect(panel));
  opaque.name="instance";
  opaque.fails=1;
  Sys.println(inspect(panel));
  opaque.fails=2;
  Sys.println(inspect(panel));
  opaque.visible=false;
  list.children[2].robInfo=null;
  for(flag in [1,2,4,7]){
   list.children[2].data=provider[3]={faults:flag,rewardList:[{itemId:11}],robRewardCoupon:1,isFreeRob:true};
   Sys.println(inspect(panel));
  }
  var detached=list.children[2];
  detached.data=provider[3]={};
  var unrelated=detached.add("portrait");
  unrelated.add("couponIcon");
  unrelated.add("text","点券");
  detached.add("instance","奖励：点券或铜币");
  Sys.println(inspect(panel));
  unrelated.visible=false;
  detached.add("instance","奖励：铜币×10");
  Sys.println(inspect(panel));
  detached.add("reward").add("couponIcon");
  Sys.println(inspect(panel));
  // Ten entries with only three attached to the display list. Only
  // aggregate evidence may leave the name compatibility check.
  var p10:Array<Dynamic>=[for(i in 0...10){playerInfo:{name:"private-sample"+i,key:{svrId:i+1}}}];
  function screenAt(start:Int){
   list.dataProvider=p10;
   list.scroller.value=start==0 ? 0 : 100;
   for(i in 0...3){
    list.children[i].children[0].text=(i+1+start)+"区-样本"+i;
    p10[i+start]={playerInfo:{name:"样本"+i,key:{svrId:i+1+start}}};
    list.children[i].data=p10[i+start];
   }
  }
  screenAt(0);
  Sys.println(inspect(panel));
  p10[1].playerInfo.name="错位";
  Sys.println(inspect(panel));
  screenAt(7);
  Sys.println(inspect(panel));
  p10[8].playerInfo.key.svrId=200;
  Sys.println(inspect(panel));
  p10[8].playerInfo.key.svrId=9;
  p10[6].playerInfo.name="";
  Sys.println(inspect(panel));
  var symbol=list.children[0].add("mc_reward_dianquan_icon");
  var price=list.children[1].add("mc_cost_dianquan_icon");
  Sys.println(inspect(panel));
  symbol.visible=false;
  price.visible=false;
  list.children[0].add("awardCoinBox").add("moneyIcon");
  list.children[1].add("priceInfo").add("rewardDianQuanIcon");
  Sys.println(inspect(panel));
  list.children[1].add("mc_reward_tongbi_num","12",160);
  list.children[1].add("spend").add("rewardDianQuanIcon");
  for(i in 0...10)p10[i]={escortInfo:{playerName:"样本"+(i-7),key:{svrId:i+1}}};
  for(i in 0...3)list.children[i].data=p10[i+7];
  Sys.println(inspect(panel));
  for(i in 0...97)panel.add("instance","奖励：点券");
  Sys.println(inspect(panel));
 }
''' + pager + body + '}'
with tempfile.TemporaryDirectory() as work:
    (Path(work) / 'Harness.hx').write_text(source, encoding='utf-8')
    subprocess.run(['haxe', '--main', 'Harness', '--interp'], cwd=work, check=True)
