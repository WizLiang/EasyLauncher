import flash.external.ExternalInterface;
import flash.system.ApplicationDomain;
import flash.events.MouseEvent;
import flash.display.DisplayObjectContainer;

@:keep class EasyTreasure {
 static var session:String="";
 static var phase:String;
 static var pending:Dynamic;
 static var selected:Int;
 static var reward:Dynamic;
 static var owned:Bool;
 static var returned:Bool;
 static var ack:Dynamic;
 static var automated:Bool;
 static var formationModel:Dynamic;
 static var requestedIndex:Int;
 static function __init__(){
  if(ExternalInterface.available) ExternalInterface.addCallback("easyTreasure",run);
 }
 static function lookup(key:String):Dynamic {
  var d=ApplicationDomain.currentDomain;
  if(d.hasDefinition(key))return d.getDefinition(key);
  return null;
 }
 static function app():Dynamic return lookup("base.ApplicationData").singleton;
 static function model(key:String):Dynamic return app().getModel(untyped lookup("def.ModelDef")[key]);
 static function json(data:Dynamic):String return lookup("JSON").stringify(data);
 static function packageClass(feature:String,path:String):Dynamic {
  var cls=lookup(path);
  if(cls!=null)return cls;
  var info=app().getPluginInfo(untyped lookup("def.PluginDef")[feature]);
  return info!=null && info.domain!=null && info.domain.hasDefinition(path) ? info.domain.getDefinition(path) : null;
 }
 static function detach(){
  if(pending!=null){
   pending.removeEventListener("finish",result);
   pending.removeEventListener("faild",result);
   pending=null;
  }
 }
 static function result(e:Dynamic){
  if(pending==null || e.currentTarget!=pending)return;
  phase=e.type=="finish" && !(untyped __in__("errorCode",pending) && pending.errorCode!=0)
   && !(untyped __in__("ecode",pending) && pending.ecode!=0) ? "ok":"failed";
  if(phase=="ok" && formationModel!=null && model("NINJA_SELF").getFormation(0)==formationModel)
   formationModel.formationIndex=requestedIndex;
  formationModel=null;
  detach();
 }
 static function send(cmd:Dynamic){
  pending=cmd;
  phase="pending";
  cmd.addEventListener("finish",result);
  cmd.addEventListener("faild",result);
  cmd.call();
 }
 static function list(){
  var request:Dynamic=lookup("dungeon.command.RequestDungeonListCommand");
  var cmd:Dynamic=untyped __new__(request,lookup("dungeon.def.DungeonTypeDef").ELITE);
  cmd.treasureFlag=true;
  send(cmd);
 }
 static function className(v:Dynamic):String return untyped __global__["flash.utils.getQualifiedClassName"](v);
 static function press(btn:Dynamic):Bool{
  if(btn==null || !btn.visible || !btn.mouseEnabled || btn.stage==null ||
    (untyped __in__("enabled",btn) && !btn.enabled) || !btn.willTrigger("click"))return false;
  btn.dispatchEvent(new MouseEvent("click",true));
  return true;
 }
 static function update(s:Dynamic,elite:Int,dm:Dynamic){
  var self=app().selfInfo;
  var battle=model("BATTLE");
  if(battle.isWatch){s.failed="观战中，已停止";return;}
  if(reward!=null){
   if(!returned && reward.isShow && !reward.isDestroy && reward.content!=null)
    returned=press(reward.content.returnButton);
   s.rewardDone=reward.stage==null && !self.isBattling && !self.isInDungeon && !app().isFightLock;
   return;
  }
  if(dm.currDungeonId!=selected || dm.currDungeonType!=elite){
   if(self.isBattling || owned)s.failed="藏宝之间战斗归属改变，已停止";
   return;
  }
  if(phase!="ok")return;
  if(self.isBattling)owned=true;
  if(!owned)return;
  s.engaged=true;
  var prefix="com.tencent.morefun.naruto.plugin.";
  var boxes=lookup(prefix+"ui.box.BoxManager").showingList;
  var n=0;
  while(untyped __has_next__(boxes,n)) {
   var b:Dynamic=untyped __foreach__(boxes,n);
   if(b.isShow && className(b)==prefix+"dungeon.view.reward::RewardBox"){reward=b;return;}
  }
  var layers=lookup(prefix+"ui.layer.LayerManager");
  var todo:Array<Dynamic>=[layers.singleton.findLayerByName("fightUI")];
  var count=0;
  while(todo.length>0 && ++count<=600){
   var node:Dynamic=todo.pop();
   if(node==null || !node.visible)continue;
   var name=className(node);
   if(name=="ui.battle::FightLoseUI"){s.failed="藏宝之间战败，已停止";return;}
   if(name=="ui.battle::FightWinUI"){
    if(ack!=node && (press(node.defaultOkButton)||press(node.okButton)))ack=node;
    return;
   }
   var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
   if(group!=null)for(i in 0...group.numChildren)todo.push(group.getChildAt(i));
  }
  if(automated || !self.isBattling)return;
  var pkg=prefix+"battle.";
  var data=packageClass("BATTLE",pkg+"data.BattleData");
  var types=packageClass("BATTLE",pkg+"data.BattleTypeGroup");
  if(data==null || types==null || data.singleton.fightState!=data.FIGHT_STATE_FIGHTING)return;
  automated=true;
  if(types.isEnableAutoType(battle.type) && !types.getAutoStatus(battle.type)){
   var auto=packageClass("BATTLE",pkg+"command.RequestAutoFightCommand");
   if(auto!=null)untyped __new__(auto).call();
  }
  if(types.isEnableSpeedType(battle.type) && !data.singleton.isSpeedUp){
   var speed=packageClass("BATTLE",pkg+"command.SendSpeedMessageCommand");
   if(speed!=null)untyped __new__(speed,1).call();
  }
 }
 static function run(action:String,id:Int,formation:Int,token:String):String{
  var denied='{"status":"blocked"}';
  try {
   if(token==null || token.length!=24)return denied;
   if(action=="stop" && token==session){
    detach();session="";reward=null;ack=null;formationModel=null;return '{"status":"ok"}';
   }
   var self=app().selfInfo;
   var idle=!self.isBattling && !self.isEscort && !self.isInDungeon && !app().isFightLock && !model("TEAM").isJoined;
   if(action=="start"){
    if(session!="" || !idle || lookup("world.SceneConfig").getSceneInfo(app().globelInfo.sceneId).type!=1)
     return '{"status":"blocked","message":"请先退队并回到大地图"}';
    session=token;selected=0;phase="loading";
    var plugin=lookup("dungeon.command.StartDungeonPlugin");
    untyped __new__(plugin).call();
    return '{"status":"ok"}';
   }
   if(token!=session)return denied;
   if(phase=="loading"){
    if(packageClass("DUNGEON","com.tencent.morefun.naruto.plugin.dungeon.command.GetTeamNewDungeonListCommand")==null)
     return '{"status":"ok","command":"pending","loadingPlugin":true}';
    list();
   }
   var dm=model("DUNGEON");
   var elite:Int=lookup("dungeon.def.DungeonTypeDef").ELITE;
   var s:Dynamic={status:"ok",command:phase,strength:self.strength};
   if(action=="state" && selected>0){update(s,elite,dm);return json(s);}
   if(action=="state" && phase!="ok")return json(s);
   if(!idle || pending!=null)return denied;
   if(action=="list"){
    if(selected!=0 && (reward==null || reward.stage!=null))return denied;
    selected=0;reward=null;ack=null;list();
   }else if(action=="formation" && formation>=1 && formation<=8 && selected==0){
    var switcher=lookup("ninja.command.RequestSwitchFormationCommand");
    var change:Dynamic=untyped __new__(switcher);
    change.reqIndex=[0,1,2,5,6,7,3,4][formation-1];
    requestedIndex=change.reqIndex;
    formationModel=model("NINJA_SELF").getFormation(0);
    send(change);
   }else if(action=="closePanel"){
    var panels=lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager").showingList;
    var k=0;
    while(untyped __has_next__(panels,k)) {
     var panel:Dynamic=untyped __foreach__(panels,k);
     if(panel.isShow && className(panel)=="com.tencent.morefun.naruto.plugin.dungeon.view.specialDungeon::TreasureDupWindow")panel.close();
    }
   }else if(action=="state" || action=="enter"){
    var rows:Array<Dynamic>=[];
    var items=dm.getInnerModel(elite).dungeons;
    var i=0;
    while(untyped __has_next__(items,i)) {
     var item:Dynamic=untyped __foreach__(items,i);
     if(item.id>=4501 && item.id<=4504){
      var power:Float=item.needPower;
      if(!(power>0) && item.cfg!=null)power=item.cfg.costHp;
      rows.push({id:item.id,cost:power,remaining:item.passUpperCount-item.passCount,cooldown:item.cdtime});
     }
    }
    s.rows=rows;
    if(action=="enter"){
     if(phase!="ok" || selected!=0 || rows.length!=4)return denied;
     var strength:Float=self.strength;
     for(row in rows)if(row.id==id && row.remaining>0 && row.cooldown==0 && row.cost>0 && strength>=row.cost){
      selected=id;owned=false;automated=false;returned=false;
      var begin=lookup("dungeon.command.RequestBeginDungeonCommand");
      send(untyped __new__(begin,id,elite));
      return json({status:phase});
     }
     return denied;
    }
   }else return denied;
   return json(s);
  }catch(_:Dynamic){return '{"status":"error","message":"藏宝之间模块尚未就绪或不兼容"}';}
 }
}
