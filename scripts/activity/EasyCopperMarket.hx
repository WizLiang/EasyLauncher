#if flash
import flash.external.ExternalInterface;
import flash.system.ApplicationDomain;
#end

// The launcher can start a pass and advance it, never supply a shop, slot,
// price, currency or quantity. Only the game's latest Black Market reply can.
@:keep class EasyCopperMarket {
 static inline var CMD = "com.tencent.morefun.naruto.plugin.rankingstore.cmd.";
 static inline var MAX_SLOTS = 64;
 static inline var MAX_AGE = 4500;
 static inline var REFRESH_MARGIN = 15000;
 static var phase = "idle";
 static var session:String;
 static var owner:Dynamic;
 static var player:String;
 static var plugin:Dynamic;
 static var pending:Dynamic;
 static var expiry:Dynamic;
 static var store:Int;
 static var currency:Int;
 static var started:Float;
 static var requested:Float;
 static var refresh:Float;
 static var balance:Float;
 static var spent:Float;
 static var count:Int;
 static var shortfall:Int;
 static var snapshot:Dynamic;
 static var batch:String;
 static var quote:Dynamic;
 static var checked:Array<Int>;

 #if flash
 static var pollPanel:flash.utils.Timer;
 static var choice:flash.display.Sprite;
 static var caption:flash.text.TextField;
 static var attempts:Int;
 static var mounted:flash.display.DisplayObjectContainer;

 static function __init__() {
  if (!ExternalInterface.available) return;
  ExternalInterface.addCallback("easyCopperMarket",run);
  ExternalInterface.addCallback("easyCopperChoice",paint);
  // The opt-in control also has to appear when purchases are off.
  // Never walk the stage. Only look up the list of open boxes while idle.
  pollPanel = new flash.utils.Timer(2000);
  pollPanel.addEventListener("timer",watchPanel);
  pollPanel.start();
 }
 static function nameOf(v:Dynamic):String return untyped __global__["flash.utils.getQualifiedClassName"](v);
 static function marketView():flash.display.DisplayObjectContainer {
  var mgr = lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
  if (mgr == null || mgr.showingList == null) return null;
  var boxes:Dynamic = mgr.showingList;
  var k = 0, n = 0;
  while (untyped __has_next__(boxes,k)) {
   if (++n > 64) break;
   var box:Dynamic = untyped __foreach__(boxes,k);
   if (box == null || nameOf(box) != "com.tencent.morefun.naruto.plugin.rankingstore.view::BlackMarketStorePanel"
       || !box.isShow || box.stage == null || !box.visible) continue;
   if (mounted != null && mounted.stage != null && box.contains(mounted)) return mounted;
   var candidates:Array<flash.display.DisplayObjectContainer> = [box];
   var j = 0, visited = 0;
   while (j < candidates.length && visited < 80) {
    var parent = candidates[j++];
    for (i in 0...parent.numChildren) {
     if (++visited > 80) break;
     var child:flash.display.DisplayObjectContainer = untyped __as__(parent.getChildAt(i),flash.display.DisplayObjectContainer);
     if (child == null) continue;
     if (nameOf(child) == "com.tencent.morefun.naruto.plugin.rankingstore.ui::BlackMarketPanelUI") return child;
     if (j <= 4) candidates.push(child);
    }
   }
  }
  return null;
 }
 static function unmount() {
  if (choice != null) {
   choice.removeEventListener("click",request);
   if (choice.parent != null) choice.parent.removeChild(choice);
  }
  caption = null;
  choice = null;
  mounted = null;
 }
 static function watchPanel(_:Dynamic) {
  try {
   // Run faster only while a newly mounted checkbox needs its first reply.
   if (pollPanel.delay != 2000) pollPanel.delay = 2000;
   var ui:Dynamic = marketView();
   // The game reuses this view in its own trusteeship configuration.
   if (ui == null || !ui.visible || ui.cb == null || ui.cb.visible || ui.adText == null) {
    unmount(); return;
   }
   if (mounted != ui || choice == null || choice.parent != ui) {
    unmount();
    if (!mount(ui)) return;
    attempts = 0;
   }
   if (!choice.mouseEnabled && attempts++ < 4) {
    pollPanel.delay = 800;
    ExternalInterface.call("easyLauncherGameFeature",'["copperMarket","show"]');
   }
  } catch (_:Dynamic) { unmount(); }
 }
 static function mount(ui:Dynamic):Bool {
  var anchor:flash.text.TextField = untyped __as__(ui.adText,flash.text.TextField);
  if (anchor == null || anchor.parent != ui) return false;
  var label = new flash.text.TextField();
  label.defaultTextFormat = new flash.text.TextFormat("_sans",14,0xffedc4);
  label.autoSize = flash.text.TextFieldAutoSize.LEFT;
  label.selectable = false;
  label.x = 19;
  label.y = -2;
  label.text = "自动购买铜币商品";
  var w = label.width+24;
  // Keep the new control on the native header line. Leave both the
  // existing potion label (including its warning) and the close button intact.
  var close:flash.display.DisplayObject = untyped __as__(ui.closeButton,flash.display.DisplayObject);
  if (close == null) return false;
  var right:Float = close.getBounds(ui).left-12;
  var left:Float = anchor.x, y:Float = anchor.y;
  if (anchor.visible && anchor.textWidth > 0) left += anchor.textWidth + 12;
  for (i in 0...ui.numChildren) {
   var item:flash.display.DisplayObject = ui.getChildAt(i);
   if (item == anchor || item == close || !item.visible || item.width == 0 || item.height > 36) continue;
   var r = item.getBounds(ui);
   if (r.bottom <= y || r.top >= y+20 || r.right <= anchor.x || r.left >= right) continue;
   // Ignore non-interactive header decoration.
   var control:flash.display.InteractiveObject = untyped __as__(item,flash.display.InteractiveObject);
   if (control != null && control.mouseEnabled && r.left < anchor.x+40) {
    if (r.right+12 > left) left = r.right+12;
   }
  }
  if (right-left < w) return false;
  var x = right-w;
  for (i in 0...ui.numChildren) {
   var item:flash.display.InteractiveObject = untyped __as__(ui.getChildAt(i),flash.display.InteractiveObject);
   if (item == null || item == anchor || item == close || !item.visible || !item.mouseEnabled ||
       item.width == 0 || item.height > 55) continue;
   var r = item.getBounds(ui);
   if (r.right > x-3 && r.left < x+w && r.bottom > y && r.top < y+19) return false;
  }
  mounted = ui;
  caption = label;
  choice = new flash.display.Sprite();
  choice.mouseChildren = false;
  choice.buttonMode = true;
  choice.x = x;
  choice.y = y;
  choice.addChild(label);
  choice.addEventListener("click",request);
  ui.addChild(choice);
  draw(false,false);
  return true;
 }
 static function request(e:flash.events.MouseEvent) {
  e.stopPropagation();
  if (choice == null || e.currentTarget != choice || choice.stage == null || !choice.mouseEnabled) return;
  try { ExternalInterface.call("easyLauncherGameFeature",'["copperMarket","configure"]'); }
  catch (_:Dynamic) {}
 }
 // ExternalInterface must preserve null (saved choice unavailable) separately from false.
 static function paint(value:Dynamic) {
  if (choice != null && choice.stage != null) draw(true,value == true,value == null);
 }
 static function draw(ready:Bool, value:Bool, unreadable:Bool = false) {
  choice.mouseEnabled = ready;
  choice.alpha = ready ? 1 : 0.6;
  caption.text = unreadable ? "铜币购买已暂停" : "自动购买铜币商品";
  var g = choice.graphics;
  g.clear();
  g.beginFill(0x10232e,0);
  g.drawRect(-3,-2,caption.width+26,22);
  g.endFill();
  g.lineStyle(1,0xe7d2a4);
  g.beginFill(0x132533);
  g.drawRect(1,2,13,13);
  g.endFill();
  if (unreadable) {
   g.lineStyle(2,0xffcb66);
   g.moveTo(4,8); g.lineTo(11,8);
  } else if (ready && value) {
   g.lineStyle(2,0xa7ee65);
   g.moveTo(3,8); g.lineTo(6,11); g.lineTo(12,4);
  }
 }
 static function lookup(key:String):Dynamic {
  var d = ApplicationDomain.currentDomain;
  if (d.hasDefinition(key)) return d.getDefinition(key);
  if (plugin != null && plugin.domain != null && plugin.domain.hasDefinition(key))
   return plugin.domain.getDefinition(key);
  return null;
 }
 static function now():Float return untyped __new__(lookup("Date")).getTime();
 static function number(v:Dynamic):Bool return untyped __typeof__(v) == "number";
 static function flag(v:Dynamic):Bool return untyped __typeof__(v) == "boolean";
 static function json(v:Dynamic):String return lookup("JSON").stringify(v);
 #else
 static var lookup:String->Dynamic;
 static var now:Void->Float;
 static function number(v:Dynamic):Bool return Std.isOfType(v,Float) || Std.isOfType(v,Int);
 static function flag(v:Dynamic):Bool return Std.isOfType(v,Bool);
 static function json(v:Dynamic):String return haxe.Json.stringify(v);
 #end

 static function integer(v:Dynamic, min:Int = 0):Bool {
  return number(v) && v >= min && v <= 2147483647 && v % 1 == 0;
 }
 static function app():Dynamic return lookup("base.ApplicationData").singleton;
 static function sameRole():Bool {
  var data = app();
  if (owner == null || data.selfInfo != owner || data.selfuin == null) return false;
  var key:String = lookup("String")(data.selfuin);
  if (key.charAt(0) == "o" || key.charAt(0) == "O") key = key.substr(1);
  while (key.charAt(0) == "0") key = key.substr(1);
  return player != null && player.length >= 5 && player.length <= 12 && key == player;
 }
 static function expire(e:Dynamic) {
  if (expiry == e.currentTarget) stop("failed");
 }
 static function armExpiry() {
  #if flash
  expiry = new flash.utils.Timer(15000,1);
  expiry.addEventListener("timerComplete",expire);
  expiry.start();
  #end
 }
 static function detach() {
  if (expiry != null) {
   expiry.stop();
   expiry.removeEventListener("timerComplete",expire);
   expiry = null;
  }
  var cmd:Dynamic = pending;
  pending = null;
  if (cmd == null) return;
  if (phase == "loading") {
   cmd.removeEventListener("naruto.allComplete",loaded);
   #if flash
   if (untyped __in__("dispose",cmd)) cmd.dispose();
   #end
  }
  else {
   cmd.removeEventListener("finish",result);
   cmd.removeEventListener("faild",result);
  }
 }
 static function stop(state:String) {
  detach();
  phase = state;
  owner = null;
  plugin = null;
  snapshot = null;
  quote = null;
  checked = null;
 }
 static function loaded(e:Dynamic) {
  if (pending == null || pending != e.currentTarget || phase != "loading") return;
  detach();
  phase = "loaded";
 }
 static function loadStore() {
  var key = lookup("def.PluginDef").RANKING_STORE;
  var mgr = lookup("com.tencent.morefun.framework.apf.core.facade.Facade").getInstance().getPluginManager();
  plugin = mgr.getPluginInfo(key);
  if (plugin == null) { stop("failed"); return; }
  if (mgr.hasPlugin(key)) { phase = "loaded"; return; }
  #if flash
  // Load the regular store component without opening its UI or refreshing its stock.
  var list:Dynamic = mgr.getTotalPluginInfo().slice(0,0);
  list.push(plugin);
  var loader:Dynamic = untyped __new__(lookup("com.tencent.morefun.framework.apf.managers.plugin.NarutoAssetsLoader"));
  phase = "loading";
  pending = loader;
  armExpiry();
  loader.pushPlugins(list);
  loader.addEventListener("naruto.allComplete",loaded);
  loader.start(lookup("com.tencent.morefun.framework.net.LoadManager").getManager(
   lookup("com.tencent.morefun.framework.net.def.LoaderDef").PLUGIN));
  #else
  stop("failed");
  #end
 }
 // Opening a store manually can replace the goods at an index. Never race
 // its refresh or a scene change. Later checks always start with a new quote.
 static function busy():Bool {
  var data = app();
  var scene = data.globelInfo;
  if (scene == null || !integer(scene.sceneId,1) || !integer(scene.sceneToId) ||
      (scene.sceneToId != 0 && scene.sceneToId != scene.sceneId) || data.isFightLock ||
      owner.isBattling || owner.isInDungeon || owner.isEscort) return true;
  #if flash
  var boxes = lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager").showingList;
  if (boxes == null) return true;
  var k = 0, count = 0;
  while (untyped __has_next__(boxes,k)) {
   if (++count > 64) return true;
   var box:Dynamic = untyped __foreach__(boxes,k);
   if (box == null || !box.isShow) continue;
   var name:String = untyped __global__["flash.utils.getQualifiedClassName"](box);
   if (name.indexOf(".plugin.rankingstore.") >= 0) return true;
  }
  #end
  return false;
 }
 static function allowed():Bool {
  var kind = lookup("rankingStore.def.StoreTypeDef").BLACK_MARKET;
  var bag = lookup("bag.utils.BagUtils");
  var level:Dynamic = lookup("rankingStore.conf.StoreConf").getConfDataByType(kind).openLevel;
  return integer(kind,1) && kind == store && integer(bag.MONEY_ID,1) && currency == bag.MONEY_ID
   && currency != bag.YUANBAO_ID && currency != bag.DIANQUAN_ID
   && integer(level) && integer(owner.level) && (owner.level:Float) >= (level:Float) && integer(owner.money);
 }
 static function send(cmd:Dynamic, state:String) {
  phase = state;
  pending = cmd;
  armExpiry();
  cmd.addEventListener("finish",result);
  cmd.addEventListener("faild",result);
  cmd.call();
 }
 static function command(name:String, index:Int = -1):Dynamic {
  var cls = lookup(CMD + name);
  #if flash
  if (index < 0) return untyped __new__(cls,store);
  return untyped __new__(cls,store,index);
  #else
  return cls(store,index);
  #end
 }
 static function hasError(cmd:Dynamic):Bool {
  #if flash
  return (untyped __in__("errorCode",cmd) && cmd.errorCode != 0) ||
         (untyped __in__("ecode",cmd) && cmd.ecode != 0);
  #else
  return Reflect.hasField(cmd,"errorCode") && cmd.errorCode != 0 ||
         Reflect.hasField(cmd,"ecode") && cmd.ecode != 0;
  #end
 }
 static function read() {
  if (!allowed()) { stop("locked"); return; }
  if (quote == null && busy()) { stop("busy"); return; }
  requested = now();
  send(command("GetStoreInfoCommand"),"reading");
 }
 static function result(e:Dynamic) {
  if (pending == null || pending != e.currentTarget) return;
  var cmd:Dynamic = pending;
  detach();
  try {
   if (e.type != "finish" || !sameRole() || cmd.type != store || hasError(cmd)) {
    stop("failed"); return;
   }
   if (phase == "ordering") {
    // A finish event alone is not a receipt. Read the same slot again.
    phase = "verify";
   } else if (phase == "reading") inspect(cmd.data);
   else stop("failed");
  } catch (_:Dynamic) { stop("failed"); }
 }

 // Ambiguous rows must not be used, even as the receipt for a previous order.
 static function validRow(row:Dynamic):Bool {
  return row != null && integer(row.storeType) && row.storeType == store && integer(row.index)
   && integer(row.id,1) && integer(row.num,1) && integer(row.price)
   && integer(row.payingItemId) && integer(row.onlyGoldLimit)
   && integer(row.flag) && flag(row.soldOut) && (row.soldOut == (row.flag == 1));
 }
 static function copper(row:Dynamic):Bool {
  return validRow(row) && row.flag == 0 && !row.soldOut && row.onlyGoldLimit == 0
   && row.payingItemId == currency && row.price > 0;
 }
 static function signature(data:Dynamic):String {
  if (data == null || !integer(data.type) || data.type != store || !integer(data.freshCount)
      || !integer(data.refreshTimes) || data.items == null || !integer(data.items.length)
      || data.items.length > MAX_SLOTS) return null;
  var key:String = (data.refreshTimes:Int) + "/" + (data.freshCount:Int);
  var seen:Array<Int> = [];
  var i = 0;
  while (i < data.items.length) {
   var row:Dynamic = data.items[i++];
   if (!validRow(row) || seen.indexOf(row.index) >= 0) return null;
   seen.push(row.index);
   // The sold flag is the only expected change after a purchase.
   key += "|" + (row.index:Int) + "/" + (row.id:Int) + "/" + (row.num:Int) + "/" + (row.payingItemId:Int)
       + "/" + (row.price:Int) + "/" + (row.onlyGoldLimit:Int);
  }
  return key;
 }
 static function inspect(data:Dynamic) {
  var stamp = now();
  if (!allowed() || data == null || !integer(data.refreshSecondsLeft,1) ||
      data.refreshSecondsLeft > 86401 || stamp < requested || stamp - requested > MAX_AGE) {
   stop("stale"); return;
  }
  var next:Float = stamp + data.refreshSecondsLeft * 1000.0;
  if (refresh == 0) refresh = next;
  if (Math.abs(next-refresh) > 5500) { stop("changed"); return; }
  var key = signature(data);
  if (key == null || (batch != null && key != batch)) { stop("changed"); return; }
  batch = key;
  var i = 0, found = 0;
  while (i < data.items.length) {
   var row:Dynamic = data.items[i++];
   if (checked.indexOf(row.index) >= 0 && !row.soldOut) { stop("changed"); return; }
   if (quote != null && row.index == quote.index && row.soldOut) found++;
  }
  if (quote != null) {
   if (found != 1) { stop("unconfirmed"); return; }
   checked.push(quote.index);
   count++;
   spent += quote.price;
   quote = null;
  }
  if (refresh-stamp <= REFRESH_MARGIN) { stop("boundary"); return; }
  shortfall = 0;
  i = 0;
  while (i < data.items.length) {
   var row:Dynamic = data.items[i++];
   if (!copper(row)) continue;
   if (row.price > owner.money || spent + row.price > balance) { shortfall++; continue; }
   // Price is for the whole Black Market listing, num is the goods quantity.
   quote = {index:row.index, price:row.price, id:row.id, num:row.num};
   snapshot = data;
   phase = "ready";
   return;
  }
  stop("done");
 }
 static function buy() {
  if (busy()) { stop("busy"); return; }
  var stamp = now();
  if (!allowed() || quote == null || stamp < requested || stamp-requested > MAX_AGE
      || refresh-stamp <= REFRESH_MARGIN || signature(snapshot) != batch ||
      spent+quote.price > balance || quote.price > owner.money) { stop("stale"); return; }
  var i = 0;
  while (i < snapshot.items.length) {
   var row:Dynamic = snapshot.items[i++];
   if (row.index != quote.index) continue;
   if (!copper(row) || row.price != quote.price || row.id != quote.id || row.num != quote.num
       || checked.indexOf(row.index) >= 0) break;
   var cmd:Dynamic = command("BuyStoreItemCommand",row.index);
   cmd.num = row.num;
   snapshot = null;
   send(cmd,"ordering");
   return;
  }
  stop("changed");
 }
 static function run(gate:String, token:String, action:String, qq:String, deadline:Float):String {
  // The main process replaces this marker per entry movie. No public page toggle.
  if (gate != "EASY_COPPER_00000000000000000000" || token == null || token.length != 32)
   return "";
  try {
   var stamp = now();
   if (!(deadline >= stamp && deadline-stamp <= 3000)) return "";
   if (action == "start" && session != token) {
    stop("idle");
    session = token;
    started = stamp;
    player = qq;
    owner = app().selfInfo;
    count = shortfall = 0;
    spent = refresh = 0;
    checked = [];
    batch = null;
    if (!sameRole()) { stop("changed"); return ""; }
    if (busy()) stop("busy"); else loadStore();
   }
   if (session != token || player != qq) return "";
   if (owner != null) {
    if (!sameRole() || stamp < started || stamp-started > 120000) stop("changed");
    else if (phase == "loaded") {
     store = lookup("rankingStore.def.StoreTypeDef").BLACK_MARKET;
     currency = lookup("bag.utils.BagUtils").MONEY_ID;
     balance = owner.money;
     read();
    } else if (phase == "verify" && action == "poll") read();
    else if (phase == "ready" && action == "buy") buy();
   }
   return json({state:phase, bought:count, spent:spent, shortfall:shortfall, refreshAt:refresh});
  } catch (_:Dynamic) { stop("failed"); return ""; }
 }
}
