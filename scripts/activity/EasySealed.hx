import flash.external.ExternalInterface;
import flash.system.ApplicationDomain;

// The imported patrol bridge counts END events, including losses. Capture the
// matching result at END, before the next scene can reset the battle model.
@:keep class EasySealed {
 static var battle:Dynamic;
 static var endKey:Dynamic;
 static var npcType:Dynamic;
 static var session:String;
 static var target:Int;
 static var result:String;

 static function __init__() {
  if(ExternalInterface.available) ExternalInterface.addCallback("easySealedResult",run);
 }
 static function lookup(name:String):Dynamic {
  return ApplicationDomain.currentDomain.getDefinition(name);
 }
 static function detach() {
  if(battle!=null) battle.removeEventListener("update",updated);
  battle=null;
 }
 static function updated(event:Dynamic) {
  if(battle==null || event.currentTarget!=battle || event.key!=endKey) return;
  try {
   if(battle.id!=target && battle.clientId!=target) return;
   if(battle.type==npcType && battle.isWatch==false && (battle.isWin==true || battle.isWin==false)) {
    result=lookup("JSON").stringify({npc:target,win:battle.isWin,at:Date.now().getTime()});
   }
  } catch(_:Dynamic) {}
  detach();
 }
 static function run(action:String,token:String,npc:Int):String {
  if(token==null || token=="") return "";
  if(action=="watch" && npc>0) {
   detach();
   result="";
   session=token;
   target=npc;
   try {
    endKey=lookup("battle.def.BattleKeyDef").END;
    npcType=lookup("serverProto.fight.FightStartType").FIGHT_START_TYPE_NPC;
    battle=lookup("base.ApplicationData").singleton.getModel(lookup("def.ModelDef").BATTLE);
    battle.addEventListener("update",updated);
    return "ready";
   } catch(_:Dynamic) {detach();return "";}
  }
  if(token!=session) return "";
  if(action=="stop") {detach();session="";}
  return result;
 }
}
