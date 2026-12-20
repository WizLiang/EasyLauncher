// From the repo root, compile with Haxe 4.3.3 and open the result in a local
// Flash test player. No network, game assets or account are required.
// haxe -cp scripts/priority -cp tests/fixtures -main SpringControls -swf-version 11.4 -swf spring-test.swf
import flash.display.Sprite;
import flash.events.MouseEvent;
import flash.external.ExternalInterface;
import flash.text.TextField;

private class WindowSkin extends Sprite {
 public var isShow=true;
 public var btnClose:Sprite;
}
private class HotSpringView extends WindowSkin {}
private class CommonCloseButtonUI extends Sprite {}
private class TestButton extends Sprite {
 public var enabled=true;
}
private class BaseButton extends TestButton {}

@:access(EasyPriority)
class SpringControls {
 static function check(mode:String,shouldClose:Bool):Bool {
  var root=flash.Lib.current;
  var panel:WindowSkin=mode=="legacy"?new HotSpringView():new WindowSkin();
  var other=new WindowSkin();
  root.addChild(panel);
  root.addChild(other);
  var skin=new Sprite();
  panel.addChild(skin);
  var hint=new TextField();
  hint.text="今日帮忙搓澡次数";
  skin.addChild(hint);
  var passive=mode=="passive" || mode=="shape" || mode=="disabledHost" || mode=="notButton";
  var wrapped=mode=="wrapper" || mode=="skin" || mode=="disabledWrapper" || (passive && mode!="notButton");
  var close:Sprite=mode=="class"?new CommonCloseButtonUI():wrapped?new BaseButton():new TestButton();
  close.graphics.beginFill(0);
  close.graphics.drawRect(0,0,20,20);
  panel.addChild(close);
  if(mode=="named" || mode=="legacy")close.name="closeButton";
  else if(mode!="class" && mode!="skin" && !passive)panel.btnClose=close;
  if(mode=="shape"){
   var face=new flash.display.Shape();
   face.name="closeBtn";
   close.addChild(face);
  }else if(wrapped || passive){
   var face=new CommonCloseButtonUI();
   face.mouseEnabled=mode=="wrapper";
   close.mouseChildren=passive;
   close.addChild(face);
  }
  if(mode=="disabledHost")close.mouseEnabled=false;
  if(mode=="large")for(i in 0...2100)panel.addChild(new Sprite());
  if(mode=="hidden")close.visible=false;
  if(mode=="disabled" || mode=="disabledWrapper")untyped close.enabled=false;
  if(mode=="covered" || mode=="aside" || mode=="behind"){
   if(mode=="behind")root.setChildIndex(other,0);
   other.graphics.beginFill(0);
   other.graphics.drawRect(mode=="aside"?50:0,0,20,20);
  }
  var decoy=new Sprite();
  decoy.name="closeBtn";
  (mode=="multiple"?panel:other).addChild(decoy);
  var actions="";
  decoy.addEventListener("click",function(_){actions+="wrong";});
  var receiver=mode=="bubble"?panel:close;
  if(mode!="stale")receiver.addEventListener(mode=="press"?"mouseDown":"click",function(e:MouseEvent){
   actions+=e.target==close?"closed":"wrong";
  });
  var boxes=mode=="legacy"?null:mode=="reverse"?[other,panel]:[panel,other];
  var manager=boxes==null?null:{showingList:boxes};
  var scene=EasyPriority.inspect(root,true,false,manager);
  var idle=scene=="spring" && EasyPriority.button==null;
  var resolved=EasyPriority.inspect(root,true,true,manager);
  var found=EasyPriority.button;
  var result=EasyPriority.press(found);
  root.removeChild(other);
  root.removeChild(panel);
  if(!idle || resolved!="spring")return false;
  return shouldClose?found==close && result=="sent" && actions=="closed":
                     found==null && result=="missing" && actions=="";
 }

 static function main(){
  var failures=[];
  for(mode in ["named","legacy","class","property","press","bubble","aside","reverse","large","wrapper","skin","behind","passive","shape"])
   if(!check(mode,true))failures.push(mode);
  for(mode in ["covered","hidden","disabled","disabledWrapper","disabledHost","notButton","multiple","stale"])
   if(!check(mode,false))failures.push(mode);
  var report=failures.length==0?"TEST OK":"TEST FAILED "+failures.join(",");
  var output=new TextField();
  output.width=500;
  output.text=report;
  flash.Lib.current.addChild(output);
  if(ExternalInterface.available)ExternalInterface.addCallback("springReport",function(){return report;});
 }
}
