#if flash
import flash.display.DisplayObject;
import flash.display.Sprite;
import flash.events.Event;
import flash.events.FocusEvent;
import flash.events.KeyboardEvent;
import flash.events.MouseEvent;
import flash.events.TimerEvent;
import flash.net.SharedObject;
import flash.text.TextField;
import flash.text.TextFieldType;
import flash.text.TextFormat;
import flash.utils.Timer;
#end

// Reimplements the task-card workflow of 依赖小黑's EasyLauncher 1.4.1 / 2.x.
// A task ID selects a rule. An index identifies just one card in the current
// list. Only a matching native result may advance the batch, never a redraw.
@:keep class EasyMissionMerchant {
 static inline var LIMIT = 10;
 static inline var PRICE = 5000;
 static inline var MAX_REMOVALS = 50;
 static inline var PAGE = 7;
 static inline var FRIEND_FOOTER = 37 + PAGE*26;
 static inline var ROOT = "com.tencent.morefun.naruto.plugin.operatingActivity.activitys.christmas.";

 var catalog:Array<Dynamic> = [];
 var omitted:Array<Int> = [];
 var mode = "";
 var filtering = false;
 var sent = 0;
 var taken = 0;
 var removed = 0;
 var message = "";
 var expected:Array<Dynamic>;
 var waiting:Dynamic;

 public function new() {}

 static function integer(v:Dynamic, min:Int = 0):Bool {
  #if flash
  if (untyped __typeof__(v) != "number") return false;
  #else
  if (!Std.isOfType(v,Float) && !Std.isOfType(v,Int)) return false;
  #end
  return v >= min && v <= 2147483647 && v % 1 == 0;
 }

 static function text(v:Dynamic):Bool {
  #if flash
  return untyped __typeof__(v) == "string" && v.length > 0;
  #else
  return Std.isOfType(v,String) && v.length > 0;
  #end
 }

 // Freeze scalar fields before the game replaces or edits its model.
 static function snapshot(cards:Array<Dynamic>):Array<Dynamic> {
  if (cards == null || cards.length > LIMIT) return null;
  var result:Array<Dynamic> = [];
  for (card in cards) {
   if (card == null || !integer(card.id,1) || !integer(card.index) ||
       !integer(card.status) || card.status > 2 || !integer(card.flag) || card.flag > 1) return null;
   for (old in result) if (old.index == card.index) return null;
   result.push({index:card.index,id:card.id,status:card.status,flag:card.flag});
  }
  return result;
 }

 static function sameCard(a:Dynamic,b:Dynamic):Bool {
  return a.id == b.id && a.status == b.status && a.flag == b.flag;
 }

 // The display sorts claimed cards last. Compare by slot, not screen order.
 static function containsAll(list:Array<Dynamic>,previous:Array<Dynamic>):Bool {
  for (card in previous) {
   var found = false;
   for (other in list) if (card.index == other.index && sameCard(card,other)) { found = true; break; }
   if (!found) return false;
  }
  return true;
 }

 static function same(a:Array<Dynamic>,b:Array<Dynamic>):Bool {
  return a != null && b != null && a.length == b.length && containsAll(a,b);
 }

 static function minusOne(before:Array<Dynamic>,after:Array<Dynamic>,index:Int):Bool {
  var left = [];
  for (card in before) if (card.index != index) left.push(card);
  if (left.length != before.length - 1 || left.length != after.length) return false;
  if (same(after,left)) return true;
  // Some lists compact slots. Require a consecutive sequence on both sides
  // and exactly the original model order minus the chosen card.
  var first:Int = before[0].index;
  for (i in 0...before.length) if (before[i].index != first + i) return false;
  for (i in 0...after.length)
   if (after[i].index != first + i || !sameCard(left[i],after[i])) return false;
  return true;
 }

 function known(id:Int):Bool {
  for (task in catalog) if (task.id == id) return true;
  return false;
 }

 function defaults():Array<Int> {
  var preferred = [1000,16001,16002,16003,9000,9001,9002,8000,2000,2001,2002,3000,3001,3002,5000,5001,5002];
  var result = [];
  for (task in catalog) if (task.id >= 1000 && task.id < 17000 && preferred.indexOf(task.id) < 0)
   result.push(task.id);
  return result.length == catalog.length ? [] : result;
 }

 // Store exclusions so newly introduced task types are always protected.
 function validRules(ids:Array<Dynamic>):Bool {
  if (ids == null || ids.length >= catalog.length) return false;
  var seen:Array<Int> = [];
  for (id in ids) {
   if (!integer(id,1) || !known(id) || seen.indexOf(id) >= 0) return false;
   seen.push(id);
  }
  return true;
 }

 function eligible(card:Dynamic):Bool {
  return card.flag == 0 && card.status == 0 && known(card.id);
 }

 function start(action:String,cards:Array<Dynamic>):Bool {
  if (mode != "" || waiting != null) return false;
  if (action != "claim" && action != "cycle" && action != "send") return false;
  if (action != "claim" && !validRules(omitted)) return false;
  expected = snapshot(cards);
  if (expected == null) return false;
  mode = action;
  filtering = false;
  taken = removed = sent = 0;
  message = "";
  return true;
 }

 function finish(reason:String):Dynamic {
  message = reason;
  mode = "";
  expected = null;
  return null;
 }

 function next(cards:Array<Dynamic>):Dynamic {
  if (mode == "" || waiting != null) return null;
  if (!same(expected,snapshot(cards))) return finish("任务卡已变化，请重新核对");
  if (mode == "send") {
   for (card in expected) if (eligible(card)) return {kind:"send",index:card.index};
   return finish("已送完可赠送的卡");
  }
  if (expected.length == LIMIT) filtering = true;
  if (filtering) {
   if (mode == "claim") return finish("卡位已满");
   for (card in expected) if (eligible(card) && omitted.indexOf(card.id) >= 0) {
    if (removed >= MAX_REMOVALS) return finish("已到本次删除上限，请重新确认");
    return {kind:"delete",index:card.index};
   }
   if (expected.length == LIMIT) return finish("列表已满，筛选完成");
   filtering = false;
  }
  return {kind:"claim",index:-1};
 }

 function track(command:Dynamic,operation:Dynamic) {
  waiting = {command:command,kind:operation.kind,index:operation.index};
 }

 function stop() {
  if (waiting == null) finish("已停止");
  else {
   mode = "stopping";
   message = "已停止，正在核对最后一次操作";
  }
 }

 // A batch can be stopped while a request is in flight. Release that request
 // on its own receipt but never schedule another one for a stopped batch.
 function accept(result:Dynamic,cards:Array<Dynamic>):Bool {
  if (waiting == null || result == null || result.clientData != waiting.command) return false;
  var op = waiting;
  waiting = null;
  if (mode == "") return true;
  var fresh = snapshot(cards);
  if (fresh == null || !integer(result.error) || result.error != 0) {
   if (mode == "cycle" && op.kind == "claim" && integer(result.error,1) &&
       same(expected,fresh) && fullNotice(result.errorStr)) {
    // A partial batch can be refused for lack of free slots. Only continue
    // if filtering can actually free a slot (no retry loop on a full reply).
    for (card in fresh) if (eligible(card) && omitted.indexOf(card.id) >= 0) {
     filtering = true;
     return true;
    }
   }
   finish("游戏未确认操作，请核对任务卡");
   return true;
  }
  var reply:Dynamic = result.serverMessage;
  if (reply == null || !same(fresh,snapshot(reply.taskInfo))) {
   finish("回执和卡片列表不一致，已停止");
   return true;
  }
  if (op.kind == "claim") {
   var count = fresh.length - expected.length;
   if (!integer(reply.taskCount,1) || reply.taskCount != count || !containsAll(fresh,expected)) {
    finish("未确认新卡，已停止");
    return true;
   }
   taken += count;
   if (mode == "claim") { finish("领取完成"); return true; }
  } else {
   if (!minusOne(expected,fresh,op.index)) {
    finish("未确认目标卡已移除，已停止");
    return true;
   }
   if (op.kind == "delete") removed++; else sent++;
  }
  if (mode == "stopping") finish("已停止，最后一次操作已核对");
  else expected = fresh;
  return true;
 }

 static function fullNotice(value:Dynamic):Bool {
  if (!text(value)) return false;
  var s:String = value;
  // Only a capacity error on our own claim may trigger filtering. Daily
  // limits and recipient limits must never authorize deleting a card.
  s = s.split(" ").join("").split("　").join("");
  for (word in ["今日","今天","每天","每日","次数","好友","赠送","奖励"])
   if (s.indexOf(word) >= 0) return false;
  for (word in ["任务卡已满","任务列表已满","卡槽已满","任务栏已满","任务卡数量已达上限",
                "任务卡空间不足","任务卡位置不足","任务卡栏位不足","任务卡卡槽不足",
                "最多只能领取10张任务卡","最多只能领取10个任务","最多只能领取十张任务卡","最多只能领取十个任务"])
   if (s.indexOf(word) >= 0) return true;
  return false;
 }
 #if flash
 static var current:EasyMissionMerchant;
 static var outstanding:EasyMissionMerchant;
 var layout:Dynamic;
 var model:Dynamic;
 var owner:Dynamic;
 var account:String;
 var roleKey:String;
 var season:UInt;
 var bar:Sprite;
 var menu:Sprite;
 var status:TextField;
 var ask:Dynamic;
 var timer:Timer;
 var locked = false;
 var draft:Array<Int>;
 var group = -1;
 var page = 0;
 var returnPage = 0;
 var friend:Dynamic;
 var recipient:String;
 var search:TextField;

 static function lookup(name:String):Dynamic return untyped __global__["flash.utils.getDefinitionByName"](name);
 static function app():Dynamic return lookup("base.ApplicationData").singleton;
 static function getModel():Dynamic return lookup(ROOT+"ChristmasModel").getIns();

 static function playerNumber(raw:Dynamic):String {
  if (raw == null) return null;
  var id:String = lookup("String")(raw);
  if (id.charAt(0) == "o" || id.charAt(0) == "O") id = id.substr(1);
  if (id.length == 0 || id.length > 16) return null;
  for (i in 0...id.length) if (id.charCodeAt(i) < 48 || id.charCodeAt(i) > 57) return null;
  while (id.charAt(0) == "0") id = id.substr(1);
  return id.length > 0 ? id : null;
 }

 // Also separate roles within a reused official game partition. This is
 // a local lookup key only, never an identity check for an operation.
 static function storageKey(user:Dynamic):String {
  if (user == null || !integer(user.svrId,1) || !integer(user.role)) return null;
  var uid = playerNumber(user.uin);
  if (uid == null) return null;
  var key = 0;
  for (i in 0...uid.length) key = (key << 5) - key + uid.charCodeAt(i);
  var server:Int = user.svrId, slot:Int = user.role;
  return "CommunityMerchant_"+server+"_"+slot+"_"+key;
 }

 function loadCatalog() {
  var rows:Dynamic = lookup("cfgData.CFGDataLibs").getAllData(lookup("cfgData.CFGDataEnum").ENUM_ChristmasTaskCFG);
  var it = 0;
  while (untyped __has_next__(rows,it)) {
   var task:Dynamic = untyped __foreach__(rows,it);
   if (task == null || !integer(task.id,1) || !text(task.name)) continue;
   if (known(task.id) || catalog.length >= 500) {
    catalog = [];
    return;
   }
   catalog.push({id:task.id,name:task.name});
  }
  catalog.sort(function(a:Dynamic,b:Dynamic):Int {return a.id < b.id ? -1 : a.id == b.id ? 0 : 1;});
  omitted = defaults();
  try {
   var saved:Dynamic = SharedObject.getLocal(roleKey).data.excluded;
   if (saved == null) return;
   if (!(untyped __is__(saved,Array)) || !validRules(saved)) {
    omitted = [];
    message = "规则已变化，暂时保留全部，请重新设置";
   } else omitted = saved.slice();
  } catch (_:Dynamic) { omitted = []; message = "无法读取设置，暂时保留全部"; }
 }

 function save() {
  if (!validRules(draft)) { status.text = "至少勾选一种要保留的任务"; return; }
  omitted = draft.slice(0);
  hideMenu();
  try {
   var store = SharedObject.getLocal(roleKey);
   store.data.excluded = omitted.slice(0);
   if (store.flush() == "flushed") { status.text = "筛选逻辑已保存"; return; }
  } catch (_:Dynamic) {}
  status.text = "本次已应用，未确认写入本地";
 }

 static function mounted(s:EasyMissionMerchant):Bool {
  return current == s && s.bar != null && s.bar.parent != null &&
   s.layout.parent == s.bar.parent && s.bar.stage != null;
 }

 function ready():Bool {
  if (!mounted(this) || app().selfInfo != owner || roleKey == null || account != playerNumber(owner.uin) ||
      roleKey != storageKey(owner) ||
      getModel() != model || model.endTime != season || season == 0 ||
      model.taskInfo == null || (model.taskInfo.length != 0 && !layout.visible)) return false;
  var node:DisplayObject = bar;
  while (node != null) {
   if (!node.visible || node.alpha <= 0 || (node != bar && !(untyped node.mouseChildren))) return false;
   node = node.parent;
  }
  return true;
 }

 // Native updateData finishes before the action-specific callback. It may
 // also be caused by an unrelated incoming gift: never unlock from here.
 public static function refresh(view:Dynamic,sorted:Array<Dynamic>,endTime:UInt) {
  try {
   if (view == null) return;
   if (view.parent == null || sorted == null || endTime == 0) { close(view); return; }
   var data = getModel();
   var user = app().selfInfo;
   if (current != null && (current.layout != view || current.model != data ||
       current.owner != user || current.roleKey != storageKey(user) || current.season != endTime ||
       current.bar.parent != view.parent))
    close(current.layout);
   if (current == null) {
    var s = new EasyMissionMerchant();
    current = s;
    s.layout = view;
    s.model = data;
    s.owner = user;
    s.account = user == null ? null : playerNumber(user.uin);
    s.roleKey = storageKey(user);
    s.season = endTime;
    try { s.loadCatalog(); } catch (_:Dynamic) { s.catalog = []; }
    if (s.catalog.length == 0) s.message = "无法读取任务目录，仅可单次领取";
    s.mount();
   }
   var active = current;
   if (!same(snapshot(sorted),snapshot(data.taskInfo))) active.fail("卡片数据异常，请重开任务卡页");
  } catch (_:Dynamic) { close(view); }
 }

 public static function close(view:Dynamic) {
  var s = current;
  if (s == null || s.layout != view) return;
  current = null;
  s.finish("");
  s.ask = null;
  if (s.waiting == null) s.cancelTimer();
  try {
   if (s.bar != null) {
    s.bar.removeEventListener(Event.REMOVED_FROM_STAGE,s.removedFromStage);
    if (s.bar.parent != null) {
     s.bar.parent.removeEventListener(MouseEvent.CLICK,s.preventOverlap,true);
     s.bar.parent.removeChild(s.bar);
    }
   }
  } catch (_:Dynamic) {}
  s.friend = null;
  s.owner = null;
  s.account = null;
  s.model = null;
  s.layout = null;
  s.bar = null;
 }
 function removedFromStage(_:Event) { if (current == this) close(layout); }

 function preventOverlap(e:MouseEvent) {
  if ((mode != "" || waiting != null || ask != null) && !bar.contains(e.target))
   e.stopImmediatePropagation();
 }

 function cancelTimer() {
  if (timer == null) return;
  timer.stop();
  timer.removeEventListener(TimerEvent.TIMER_COMPLETE,tick);
  timer = null;
 }

 function schedule(delay:Int) {
  cancelTimer();
  timer = new Timer(delay,1);
  timer.addEventListener(TimerEvent.TIMER_COMPLETE,tick);
  timer.start();
 }

 function tick(event:TimerEvent) {
  if (event.currentTarget != timer) return;
  cancelTimer();
  if (waiting != null) {
   release();
   fail("等待超时，请核对结果并重开任务卡页");
  } else if (mode != "" && current == this) advance();
 }

 function release() {
  cancelTimer();
  waiting = null;
  if (outstanding == this) outstanding = null;
  // Reopening the tab while this receipt was in flight left its buttons
  // disabled. It gets no authority to resume the previous tab's batch.
  if (current != null && current != this) current.drawBar();
 }

 function report() {
  if (current != this) return;
  var totals = sent > 0 ? " · 已赠送 "+sent+" 张" :
   taken+removed > 0 ? " · 领取 "+taken+" 张 · 删除 "+removed+" 张" : "";
  if (status != null) status.text = message+totals;
  drawBar();
 }

 function fail(reason:String) {
  locked = true;
  finish(reason);
  if (waiting == null) cancelTimer();
  report();
 }

 public static function reply(result:Dynamic) {
  var s = outstanding;
  if (s == null || s.waiting == null) return;
  try {
   if (result == null || result.clientData != s.waiting.command) return;
   if (s != current || !s.ready()) {
    s.release();
    if (s == current) s.fail("任务卡页或角色已变化，请重新打开");
    return;
   }
   if (!s.accept(result,s.model.taskInfo)) return;
   s.release();
   s.report();
   if (s.mode != "") s.schedule(250);
  } catch (_:Dynamic) {
   s.release();
   s.fail("未能核对本次结果，请重开任务卡页");
  }
 }

 function advance() {
  try {
   if (!ready() || outstanding != null || locked) { fail("操作环境已变化，请重开任务卡页"); return; }
   var op = next(model.taskInfo);
   if (op == null) { report(); return; }
   var request:Dynamic;
   if (op.kind == "claim") {
    request = untyped __new__(lookup("operatingActivity.command.GetChristCardCommand"));
    message = "正在领取任务卡…";
   } else if (op.kind == "delete") {
    if (!integer(owner.money) || owner.money < PRICE) { finish("铜币不足或余额未知，已停止"); report(); return; }
    request = untyped __new__(lookup(ROOT+"command.DelteTaskCommand"),op.index);
    message = "正在筛选任务卡…";
   } else {
    if (!validFriend()) { finish("好友信息已变化，已停止"); report(); return; }
    request = untyped __new__(lookup(ROOT+"command.ZengSongTaskCommand"),friend.playerKey,op.index);
    message = "正在赠送任务卡…";
   }
   track(request,op);
   outstanding = this;
   schedule(10000);
   report();
   request.call();
  } catch (_:Dynamic) {
   release();
   fail("操作结果未知，请核对后重开任务卡页");
  }
 }

 function userAction(action:String) {
  if (action == "cycle" && mode == "cycle") {
   stop();
   if (waiting == null) cancelTimer();
   report();
   return;
  }
  if (locked || ask != null || mode != "" || outstanding != null) {
   status.text = locked ? "请核对后重开任务卡页" : "请等待上一次操作完成";
   return;
  }
  if (!ready()) { status.text = "角色或活动状态未确认，请重开任务卡页"; return; }
  if (action == "rules") { showRules(); return; }
  if (draft != null) { status.text = "请先保存或取消筛选设置"; return; }
  if (action == "friends") { chooseFriend(); return; }
  hideMenu();
  var checked = snapshot(model.taskInfo);
  if (checked == null) { fail("任务卡数据不完整，请重新打开"); return; }
  if (action == "claim") {
   if (start(action,model.taskInfo)) advance();
   return;
  }
  if (!validRules(omitted)) { status.text = "请先设置筛选逻辑"; return; }
  var prompt:String;
  if (action == "send") {
   if (!validFriend()) { status.text = "请先选择好友"; return; }
   var n = 0;
   for (card in checked) if (eligible(card)) n++;
   if (n == 0) { status.text = "没有可赠送的未完成任务卡"; return; }
   prompt = "将当前 "+n+" 张可赠送的未完成卡全部赠送给「"+friendLabel(friend)+"」？包含勾选保留的卡。";
  } else {
   prompt = "保留勾选的 "+(catalog.length-omitted.length)+" 种任务，连续领取并删除其余未完成卡片。每张扣 5000 铜币，本次最多删 "+MAX_REMOVALS+" 张（25 万铜币）。再点一次可停止。继续吗？";
  }
  var approval:Dynamic = {list:checked,receiver:recipient};
  ask = approval;
  try {
   var flags:Dynamic = lookup("def.BoxFlagDef");
   var dialog:Dynamic = untyped __new__(lookup("ui.command.ShowTextBoxCommand"),prompt,
    flags.OK | flags.CANCEL,true,null,function(choice:Dynamic,detail:Dynamic=null,checked:Dynamic=null) {
     if (current != this || ask != approval) return;
     ask = null;
     try {
      if (!integer(choice) || choice != flags.OK) { status.text = "已取消"; return; }
      if (outstanding != null || locked || !ready() || !same(approval.list,snapshot(model.taskInfo)) ||
          (action == "send" && (approval.receiver != recipient || !validFriend()))) {
       status.text = "确认内容已变化，请重新核对";
       return;
      }
      if (start(action,model.taskInfo)) advance();
     } catch (_:Dynamic) { fail("无法核对确认内容，请重新打开"); }
    });
   dialog.call();
  } catch (_:Dynamic) { ask = null; status.text = "无法打开游戏确认框，未执行"; }
 }

 // Anchor in the native instruction strip below the four visible rows.
 function mount() {
  var content:Dynamic = layout.parent;
  bar = new Sprite();
  bar.name = "EasyMissionMerchant";
  bar.x = 16;
  bar.y = content.linklb.y-18;
  surface(bar,552,57);
  status = label(bar,9,32,535,message == "" ? "先设置筛选逻辑，勾选要保留的任务" : message);
  drawBar();
  bar.addEventListener(Event.REMOVED_FROM_STAGE,removedFromStage);
  content.addEventListener(MouseEvent.CLICK,preventOverlap,true);
  content.addChild(bar);
 }

 static function surface(box:Sprite,w:Int,h:Int) {
  var g = box.graphics;
  g.lineStyle(1,0xb38a55);
  g.beginFill(0x2c2018,0.98);
  g.drawRoundRect(0,0,w,h,8,8);
  g.endFill();
 }

 static function label(parent:Sprite,x:Int,y:Int,w:Int,value:String):TextField {
  var field = new TextField();
  field.defaultTextFormat = new TextFormat("Microsoft YaHei",13,0xffebba,true);
  field.selectable = field.mouseEnabled = field.tabEnabled = false;
  field.x = x;
  field.y = y;
  field.height = 22;
  field.width = w;
  field.text = value;
  parent.addChild(field);
  return field;
 }

 function button(parent:Sprite,x:Int,y:Int,w:Int,value:String,click:Void->Void,main:Bool=false):Sprite {
  var control = new Sprite();
  control.x = x;
  control.y = y;
  control.mouseChildren = control.tabChildren = false;
  control.buttonMode = control.tabEnabled = click != null;
  control.focusRect = true;
  var g = control.graphics;
  g.lineStyle(1,main ? 0xe6bd78 : 0x84603a);
  g.beginFill(main ? 0x884019 : 0x513720);
  g.drawRoundRect(0,0,w,23,main ? 14 : 4);
  g.endFill();
  var caption = label(control,6,1,w-12,value);
  if (caption.textWidth+4 > caption.width) {
   caption.defaultTextFormat = new TextFormat("Microsoft YaHei",12,0xffebba);
   caption.text = value;
  }
  if (main && caption.textWidth+4 < caption.width) caption.x = (w-caption.textWidth)/2-2;
  var pressed:UInt = 0;
  function activate(e:Event) {
   e.stopPropagation();
   // Flash synthesizes a CLICK for every Enter key-down on buttonMode sprites.
   if (pressed != 0) return;
   try {
    if (ask != null || !mounted(this) || !bar.contains(control)) return;
    if (mode == "" && !ready()) { status.text = "角色或活动状态已变化，请重开任务卡页"; return; }
    if (control == rulesButton || (parent == menu && draft != null)) {
     try { click(); } catch (_:Dynamic) {
      hideMenu();
      status.text = "筛选设置操作失败，请重新打开筛选逻辑";
     }
    } else click();
   } catch (_:Dynamic) { fail("无法确认任务卡状态，请重新打开"); }
  }
  if (click != null) {
   control.addEventListener(MouseEvent.CLICK,activate);
   // Activate on release. Holding Enter must not start a batch and
   // immediately submit its native confirmation or repeat a request.
   function key(e:KeyboardEvent) {
    if (e.keyCode != 13 && e.keyCode != 32) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type == KeyboardEvent.KEY_DOWN) pressed = e.keyCode;
    else if (pressed == e.keyCode) {
     pressed = 0;
     if (control.stage != null && control.stage.focus == control) activate(e);
    }
   }
   control.addEventListener(KeyboardEvent.KEY_DOWN,key);
   control.addEventListener(KeyboardEvent.KEY_UP,key);
   control.addEventListener(FocusEvent.FOCUS_OUT,function(_:FocusEvent) { pressed = 0; });
  }
  parent.addChild(control);
  return control;
 }

 var rulesButton:Sprite;

 function drawBar() {
  if (bar == null || status == null) return;
  while (bar.numChildren > 1) bar.removeChildAt(1);
  var busy = mode != "" || outstanding != null || locked;
  function action(x:Int,w:Int,caption:String,kind:String) {
   var allowed = (kind == "cycle" && mode == "cycle") || !busy;
   var b = button(bar,x,5,w,caption,allowed ? function(){ userAction(kind); } : null,true);
   if (kind == "rules") rulesButton = b;
   if (!allowed) b.alpha = 0.55;
  }
  action(7,82,"领取任务","claim");
  action(95,82,"筛选逻辑","rules");
  action(183,114,mode == "cycle" ? "停止领取筛选" : "一键领取筛选","cycle");
  action(303,149,friend == null ? "选择好友 ▾" : friendLabel(friend),"friends");
  action(458,87,"全部赠送","send");
 }

 function hideMenu() {
  if (menu != null && menu.parent == bar) bar.removeChild(menu);
  if (search != null && bar.stage != null && bar.stage.focus == search) bar.stage.focus = null;
  search = null;
  menu = null;
  draft = null;
 }

 function popup(x:Int,w:Int,h:Int) {
  if (menu != null && menu.parent == bar) bar.removeChild(menu);
  menu = new Sprite();
  menu.x = x;
  menu.y = -h-2;
  surface(menu,w,h);
  menu.addEventListener(MouseEvent.MOUSE_WHEEL,function(e:MouseEvent) {
   e.stopPropagation();
   page += e.delta > 0 ? -1 : 1;
   if (draft == null) renderFriends(); else renderRules();
  });
  bar.addChild(menu);
 }

 function pages(n:Int,y:Int,draw:Void->Void) {
  var last = n == 0 ? 0 : Math.floor((n-1)/PAGE);
  if (page > 0) button(menu,8,y,61,"上一页",function(){page--;draw();});
  if (page < last) button(menu,74,y,61,"下一页",function(){page++;draw();});
  label(menu,143,y,58,(page+1)+"/"+(last+1));
 }

 function bounds(n:Int):Int {
  if (page < 0 || n == 0) page = 0;
  if (n > 0 && page*PAGE >= n) page = Math.floor((n-1)/PAGE);
  return n-page*PAGE > PAGE ? PAGE : n-page*PAGE;
 }

 function showRules() {
  var showing = draft != null;
  hideMenu();
  if (showing) return;
  if (catalog.length == 0) { status.text = "无法读取任务目录"; return; }
  draft = omitted.slice(0);
  group = -1;
  page = 0;
  renderRules();
 }

 static function groupName(id:Int):String {
  var names = ["","","排位战","竞技场","","挖宝","押镖与被劫","助人任务","火影问答","通缉任务",
               "副本","神秘洞穴","购物","充值","不许坑我","好友任务","生存演习"];
  if (id == 1) return "直接完成";
  return id < names.length && names[id] != "" ? names[id] : "其他任务 "+id;
 }

 function renderRules() {
  var groups:Array<Int> = [];
  var entries:Array<Dynamic> = [];
  for (task in catalog) {
   var id = Math.floor(task.id/1000);
   if (groups.indexOf(id) < 0) groups.push(id);
   if (group == id) entries.push(task);
  }
  if (group < 0) {
   // The game loads this class without Haxe Boot's Array extensions.
   for (priority in [9,16,1]) {
    var index = groups.indexOf(priority);
    if (index >= 0) groups.unshift(groups.splice(index,1)[0]);
   }
   for (id in groups) entries.push({id:id});
  }
  var count = bounds(entries.length);
  var footer = 36+count*26;
  popup(78,412,footer+32);
  label(menu,10,6,294,group < 0 ? "筛选逻辑 · 勾选要保留的任务" : groupName(group));
  button(menu,310,4,94,"恢复默认",function(){draft = defaults(); renderRules();});
  for (i in 0...count) rule(entries[page*PAGE+i],32+i*26);
  pages(entries.length,footer,renderRules);
  if (group >= 0) button(menu,209,footer,54,"返回",function(){group = -1;page = returnPage;renderRules();});
  button(menu,270,footer,62,"取消",hideMenu);
  button(menu,339,footer,65,"保存",save,true);
 }

 function rule(entry:Dynamic,y:Int) {
  var id:Int = entry.id;
  if (group < 0) {
   var total = 0, selected = 0;
   for (task in catalog) if (Math.floor(task.id/1000) == id) {
    total++;
    if (draft.indexOf(task.id) < 0) selected++;
   }
   button(menu,8,y,396,groupName(id)+"   ·   已选 "+selected+"/"+total+"    ›",function(){
    returnPage = page; group = id; page = 0; renderRules();
   });
   return;
  }
  var title:String = id == 1000 ? "喜从天降 · 可直接完成" : entry.name;
  if (id >= 16001 && id <= 16003) title += " · "+(70+50*(id-16001))+" 分";
  button(menu,8,y,396,(draft.indexOf(id) < 0 ? "[√]  " : "[  ]  ")+title,function(){
   var index = draft.indexOf(id);
   if (index < 0) draft.push(id); else draft.splice(index,1);
   renderRules();
  });
 }

 static function friendLabel(entry:Dynamic):String {
  return lookup("utils.PlayerNameUtil").standardlizeName(entry.playerKey,entry.name);
 }

 static function friendKey(entry:Dynamic):String {
  if (entry == null || !text(entry.name)) return null;
  var p:Dynamic = entry.playerKey;
  if (p == null || !integer(p.svrId,1) || !integer(p.roleId) || p.uin == null) return null;
  var uid = playerNumber(p.uin);
  if (uid == null) return null;
  var server:Int = p.svrId, role:Int = p.roleId, name:String = entry.name;
  return uid+"/"+server+"/"+role+"/"+name;
 }

 function validFriend():Bool {
  if (friend == null || recipient == null || model.friArr == null || friendKey(friend) != recipient) return false;
  var list:Array<Dynamic> = model.friArr;
  return list.indexOf(friend) >= 0;
 }

 function chooseFriend() {
  var showing = search != null;
  hideMenu();
  if (showing) return;
  if (model.friArr == null) { status.text = "好友列表未就绪"; return; }
  page = 0;
  search = new TextField();
  search.defaultTextFormat = new TextFormat("Microsoft YaHei",13,0x332516);
  search.type = TextFieldType.INPUT;
  search.maxChars = 40;
  search.width = 276;
  search.height = 22;
  search.x = 9;
  search.y = 6;
  search.background = true;
  search.backgroundColor = 0xffedcb;
  search.addEventListener(Event.CHANGE,function(_:Event){page = 0;renderFriends();});
  popup(239,302,FRIEND_FOOTER+31);
  menu.addChild(search);
  renderFriends();
  status.text = "输入好友名筛选，选好后再点「全部赠送」";
  bar.stage.focus = search;
 }

 function renderFriends() {
  if (!mounted(this) || search == null || menu == null) return;
  if (!ready() || model.friArr == null) {
   hideMenu();
   status.text = "好友列表已变化，请重新打开";
   return;
  }
  // Keep the input at index 0 on stage, including its IME composition,
  // caret and selection. Rebuild only the results and paging controls.
  while (menu.numChildren > 1) menu.removeChildAt(1);
  var query = search.text.toLowerCase();
  var matches = [];
  var list:Array<Dynamic> = model.friArr;
  for (person in list) if (friendKey(person) != null &&
      (query == "" || friendLabel(person).toLowerCase().indexOf(query) >= 0)) matches.push(person);
  var count = bounds(matches.length);
  if (count == 0) label(menu,9,34,284,"没有匹配的好友");
  for (i in 0...count) friendRow(matches[page*PAGE+i],33+i*26);
  pages(matches.length,FRIEND_FOOTER,renderFriends);
  button(menu,226,FRIEND_FOOTER,67,"取消",hideMenu);
 }

 function friendRow(person:Dynamic,y:Int) {
  button(menu,8,y,286,friendLabel(person),function(){
   recipient = friendKey(person);
   friend = person;
   hideMenu();
   drawBar();
   status.text = "已选择 "+friendLabel(friend)+"，尚未赠送";
  });
 }
 #end
}
