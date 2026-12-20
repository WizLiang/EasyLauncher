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
  var close:Sprite=mode=="class"?new CommonCloseButtonUI():new TestButton();
  close.graphics.beginFill(0);
  close.graphics.drawRect(0,0,20,20);
  panel.addChild(close);
  if(mode=="named" || mode=="legacy")close.name="closeButton";
  else if(mode!="class")panel.btnClose=close;
  if(mode=="hidden")close.visible=false;
  if(mode=="disabled")untyped close.enabled=false;
  if(mode=="covered" || mode=="aside"){
   other.graphics.beginFill(0);
   other.graphics.drawRect(mode=="covered"?0:50,0,20,20);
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
  var found=EasyPriority.springClose(hint,null,boxes);
  var result=EasyPriority.press(found);
  root.removeChild(other);
  root.removeChild(panel);
  return shouldClose?found==close && result=="sent" && actions=="closed":
                     found==null && result=="missing" && actions=="";
 }

 static function main(){
  var failures=[];
  for(mode in ["named","legacy","class","property","press","bubble","aside","reverse"])
   if(!check(mode,true))failures.push(mode);
  for(mode in ["covered","hidden","disabled","multiple","stale"])
   if(!check(mode,false))failures.push(mode);
  var report=failures.length==0?"TEST OK":"TEST FAILED "+failures.join(",");
  var output=new TextField();
  output.width=500;
  output.text=report;
  flash.Lib.current.addChild(output);
  if(ExternalInterface.available)ExternalInterface.addCallback("springReport",function(){return report;});
 }
}
