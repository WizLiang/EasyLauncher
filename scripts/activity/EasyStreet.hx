import flash.display.DisplayObject;
import flash.display.DisplayObjectContainer;
import flash.display.MovieClip;
import flash.events.Event;
import flash.system.ApplicationDomain;
import flash.utils.Dictionary;

@:keep class EasyStreet {
 static var owners:Dynamic;
 static function resolve(name:String):Dynamic {
  return ApplicationDomain.currentDomain.getDefinition(name);
 }
 public static function quiet(view:Dynamic):Bool {
  try {
   var kind:String=untyped __global__["flash.utils.getQualifiedClassName"](view);
   // The game uses a separate subclass for the local player. Do not match subclasses.
   if(kind=="com.tencent.morefun.naruto.plugin.player.views::SelfPlayerView")return false;
   if(kind!="com.tencent.morefun.naruto.plugin.player.views::PlayerView")return false;
   var data:Dynamic=view.getData();
   var app:Dynamic=resolve("base.ApplicationData").singleton;
   if(data==null||app.selfInfo==null||app.selfInfo.isBattling)return false;
   if(data==app.selfInfo)return false;
   if(data.hasOwnProperty("playerKey")){
    var key:Dynamic=data.playerKey;
    if(key==null||app.selfInfo.equeal(key.uin,key.roleId,key.svrId))return false;
   }
   var scene:Int=app.globelInfo.sceneId;
   var target:Int=app.globelInfo.sceneToId;
   if(target>0&&target!=scene)return false;
   if(scene<=0||!resolve("world.SceneConfig").isSceneType(scene,resolve("world.data.SceneType").WORLD_SCENE))return false;
   var team:String=app.getModel("player.PlayerModel").selfTeamId;
   if(team!=null&&team!=""&&team!="0"){
    if(data.teamId==null||team==data.teamId)return false;
   }
   return true;
  }catch(_:Dynamic){return false;}
 }
 static function stop(node:DisplayObject,depth:Int):Void {
  if(node==null||depth>12)return;
  var clip:MovieClip=untyped __as__(node,MovieClip);
  if(clip!=null)clip.stop();
  var group:DisplayObjectContainer=untyped __as__(node,DisplayObjectContainer);
  if(group!=null)for(i in 0...group.numChildren)stop(group.getChildAt(i),depth+1);
 }
 static function onTitle(view:Dynamic,e:Event):Void {
  try {
   if(quiet(view))stop(untyped __as__(e.target,DisplayObject),0);
  }catch(_:Dynamic){}
 }
 static function bind(view:Dynamic,node:DisplayObjectContainer):Void {
  if(node==null)return;
  if(owners==null)owners=new Dictionary(true);
  if(untyped owners[node]!=true){
   untyped owners[node]=true;
   node.addEventListener(Event.ADDED,function(e:Event):Void {onTitle(view,e);});
  }
  if(quiet(view))stop(node,0);
 }
 public static function titles(view:Dynamic,a:Dynamic,b:Dynamic):Void {
  try {
   bind(view,untyped __as__(a,DisplayObjectContainer));
   bind(view,untyped __as__(b,DisplayObjectContainer));
  }catch(_:Dynamic){}
 }
}
