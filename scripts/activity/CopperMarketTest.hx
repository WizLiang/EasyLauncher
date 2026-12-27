import EasyCopperMarket as Market;

@:access(EasyCopperMarket)
class CopperMarketTest {
 static var time:Float = 1800000000000.0;
 static var role:Dynamic;
 static var stock:Dynamic;
 static var commands:Array<Dynamic>;
 static var n = 0;
 static var pass:String;
 static inline var KEY = "EASY_COPPER_00000000000000000000";
 static function expect(ok:Bool, why:String) {
  if (!ok) throw why;
 }
 static function row(i:Int, currency:Int = 10, price:Int = 7):Dynamic {
  return {index:i, storeType:4, id:900+i, payingItemId:currency, price:price, num:2,
          flag:0, soldOut:false, onlyGoldLimit:0};
 }
 static function sold(i:Int) {
  stock.items[i].flag = 1;
  stock.items[i].soldOut = true;
 }
 static function stub(name:String,kind:Int,index:Int):Dynamic {
  var command:Dynamic = {name:name,type:kind,index:index,num:0,data:null,
    addEventListener:function(_,_) {}, removeEventListener:function(_,_) {}};
  command.call = function() { commands.push(command); };
  return command;
 }
 static function lookup(name:String):Dynamic {
  var manager = {getPluginInfo:function(_) return {}, hasPlugin:function(_) return true};
  return switch (name) {
   case "String": Std.string;
   case "base.ApplicationData": {singleton:role};
   case "def.PluginDef": {RANKING_STORE:"store"};
   case "com.tencent.morefun.framework.apf.core.facade.Facade":
    {getInstance:function() return {getPluginManager:function() return manager}};
   case "rankingStore.def.StoreTypeDef": {BLACK_MARKET:4};
   case "bag.utils.BagUtils": {MONEY_ID:10, DIANQUAN_ID:11, YUANBAO_ID:12};
   case "rankingStore.conf.StoreConf": {getConfDataByType:function(_) return {openLevel:20}};
   case "com.tencent.morefun.naruto.plugin.rankingstore.cmd.GetStoreInfoCommand",
        "com.tencent.morefun.naruto.plugin.rankingstore.cmd.BuyStoreItemCommand": function(kind:Int,index:Int) return stub(name,kind,index);
   default: throw "Unexpected dependency "+name;
  }
 }
 static function setup(rows:Array<Dynamic>, money:Int = 31) {
  pass = StringTools.lpad(Std.string(++n),"0",32);
  commands = [];
  role = {selfInfo:{level:50,money:money},selfuin:"o00012345",globelInfo:{sceneId:1,sceneToId:0}};
  stock = {type:4,refreshSecondsLeft:100,refreshTimes:1,freshCount:0,items:rows};
 }
 static function tick(action:String):Dynamic {
  var v = Market.run(KEY,pass,action,"12345",time+1000);
  return v == "" ? {state:"reject"} : haxe.Json.parse(v);
 }
 static function reply(event:String = "finish") {
  var cmd:Dynamic = commands[commands.length-1];
  cmd.data = stock;
  Market.result({currentTarget:cmd,type:event});
 }
 static function start() {
  expect(tick("start").state == "reading" && commands[0].index == -1,"query");
  reply();
 }
 static function main() {
  Market.lookup = lookup;
  Market.now = function() return time;
  setup([row(0,11),row(1,12),row(2,999),row(3,10,40),row(4),row(5,10,21),row(6,10,5),row(7)]);
  sold(7);
  start();
  expect(tick("poll").state == "ready" && commands.length == 1,"no purchase in a callback");
  tick("buy");
  expect(commands.length == 2 && commands[1].index == 4 && commands[1].num == 2,"copper only");
  tick("buy");
  expect(commands.length == 2,"no duplicate dispatch");
  reply();
  expect(tick("poll").state == "reading" && Market.count == 0,"reread to confirm");
  sold(4); reply();
  expect(tick("buy").state == "ordering" && commands[3].index == 5,"next affordable row");
  reply(); tick("poll"); sold(5); reply();
  var done:Dynamic = tick("poll");
  expect(done.state == "done" && done.bought == 2 && done.spent == 28 && done.shortfall == 2,
   "respect reserved amount even if balance has not caught up");
  expect(commands.length == 5,"one fresh query per receipt");

  for (field in ["payingItemId","storeType","num","price","id","index","flag","soldOut","onlyGoldLimit"]) {
   setup([row(0)]);
   Reflect.deleteField(stock.items[0],field);
   start(); tick("buy");
   expect(commands.length == 1,"missing "+field);
  }
  for (test in ["zero","gold","premium","duplicate","otherShop","missingClock","near","flag","badPrice","badType","sold"]) {
   setup([row(0)]);
   switch(test) {
    case "zero": stock.items[0].price = 0;
    case "gold": stock.items[0].onlyGoldLimit = 1;
    case "premium": stock.items[0].payingItemId = 12;
    case "duplicate": stock.items.push(row(0,11));
    case "otherShop": stock.type = 22;
    case "missingClock": stock.refreshSecondsLeft = 0;
    case "near": stock.refreshSecondsLeft = 14;
    case "flag": stock.items[0].flag = 2;
    case "badPrice": stock.items[0].price = 0.1;
    case "badType": stock.items[0].payingItemId = "10";
    case "sold": sold(0);
   }
   start(); tick("buy");
   expect(commands.length == 1,test);
  }
  for (test in ["stale","replacement","newPlayer","lessMoney","newQuote","alreadySold","badGate","expired","battle","scene","wrongToken"]) {
   setup([row(0)]);
   start();
   switch(test) {
    case "stale": time += 5000;
    case "replacement": stock.items[0] = row(0,12);
    case "newPlayer": role.selfInfo = {level:50,money:31};
    case "lessMoney": role.selfInfo.money = 6;
    case "newQuote": stock.items[0].price = 10;
    case "alreadySold": sold(0);
    case "battle": role.selfInfo.isBattling = true;
    case "scene": role.globelInfo.sceneToId = 2;
    case "wrongToken": pass = StringTools.lpad("X","0",32);
   }
   if (test == "badGate") Market.run("unknown",pass,"buy","12345",time+1000);
   else if (test == "expired") Market.run(KEY,pass,"buy","12345",time-1);
   else tick("buy");
   expect(commands.length == 1,test);
  }
  for (test in ["noReceipt","changedCurrency","newStock","newTime","failure","error","wrongEvent"]) {
   setup([row(0),row(1)]);
   start(); tick("buy");
   if (test == "error") commands[1].errorCode = 1;
   if (test == "wrongEvent") Market.result({type:"finish",currentTarget:commands[0]});
   else reply(test == "failure" ? "faild" : "finish");
   tick("poll");
   if (test == "noReceipt") expect(commands.length == 3,"missing stock query");
   if (commands.length == 3) {
    expect(commands[2].name == "com.tencent.morefun.naruto.plugin.rankingstore.cmd.GetStoreInfoCommand"
     && commands[2].index == -1, "only stock queries can confirm an order: "+test);
    if (test != "noReceipt") sold(0);
    if (test == "changedCurrency") stock.items[1].payingItemId = 12;
    if (test == "newStock") stock.freshCount = 1;
    if (test == "newTime") stock.refreshSecondsLeft = 400;
    reply();
   }
   tick("buy");
   expect(commands.length <= 3 && Market.count == 0,test);
   expect(commands.filter(c -> c.name == "com.tencent.morefun.naruto.plugin.rankingstore.cmd.BuyStoreItemCommand").length == 1,
    "only one order without a receipt: "+test);
  }
  setup([row(0)]);
  role.selfInfo.level = 19;
  expect(tick("start").state == "locked" && commands.length == 0,"level gate");
  setup([row(0)]);
  role.selfuin = "12346";
  tick("start");
  expect(commands.length == 0,"wrong role");
 }
}
