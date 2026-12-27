class BattleStatusTest {
 static function verify(items:Array<Dynamic>, expected:Array<Int>) {
  var snapshot=haxe.Json.stringify(items);
  var original=items.copy();
  var rows=EasyBattleStatus.group(items);
  if(snapshot!=haxe.Json.stringify(items))throw "wrote game model";
  for(i in 0...original.length)if(items[i]!=original[i])throw "replaced game record";
  if(rows.length!=expected.length)throw "status count";
  for(i in 0...rows.length)if(rows[i].overlay!=expected[i])throw "layer count";
  return rows;
 }

 static function main(){
  if(EasyBattleStatus.group(null)!=null)throw "empty state";
  verify([],[]);
  var first:Dynamic={buffId:5,overlay:1};
  var second:Dynamic={buffId:5,overlay:1,cfg:{name:"same"}};
  var other:Dynamic={id:7,layer:4,cfg:{name:"same"}};
  var active:Array<Dynamic>=[first,other,null,first,second,{buffIdValue:8,layers:2}];
  var rows=verify(active,[2,4,2]);
  if(rows[0].buffId!=5 || rows[1].buffId!=7 || rows[2].buffId!=8 || rows[0].cfg.name!="same")
    throw "lost first order or fallback name";
  first.overlay=3;
  second.overlay=3;
  verify(active,[3,4,2]);
  first.overlay=2;
  verify(active,[3,4,2]);
  active.pop();
  active.remove(second);
  first.overlay=1;
  verify(active,[1,4]);
  verify([{},null,{buffId:-1},{id:0},{buffId:0,id:1},{buffIdValue:11},{buffId:"12",layer:"2"}],[1,2]);
  verify([{buffId:9},{id:9},{buffIdValue:9},{buffId:9,overlay:2}],[2]);
  verify([{id:1,layer:0},{id:1,layer:-4}],[2]);
 }
}
