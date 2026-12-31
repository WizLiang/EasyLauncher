"""Check the production beast return gate against a local scene and command stub."""
from pathlib import Path
import subprocess
import tempfile

src = (Path(__file__).resolve().parents[1] / 'scripts/activity/EasyBoss.hx').read_text(encoding='utf-8')
code = src[src.index(' static var leftBeast:'):src.index(' // guildBeastOpenFlag enables')]
code = code.replace('flash.Lib.getTimer()', 'clock')
code = code.replace('while(untyped __has_next__(boxes,k)){', 'while(k < boxes.length){')
code = code.replace('untyped __foreach__(boxes,k)', 'boxes[k++]')
code = code.replace('untyped __new__(home).call()', 'home.call()')
source = '''class ReturnTest {
 static var clock=100;
 static var commands=0;
 static var boxes:Array<Dynamic>=[];
 static function lookup(name:String):Dynamic {
  if(name=="com.tencent.morefun.naruto.plugin.ui.box.BoxManager")return {showingList:boxes};
  if(name=="player.commands.RequestGohomeCommand")return {call:function(){commands++;}};
  throw name;
 }
''' + code + '''
 static function main(){
  var canMove=true;
  var self={isBattling:false,isEscort:false,teamId:0,isInDungeon:false,
   state:{getFlagByName:function(s:String)return canMove}};
  var app={selfInfo:self,isFightLock:false};
  function expect(want:String,action="return-state:7",id=5,name="组织基地",inside=false){
   var got=returnFromBeast(app,action,id,name,inside);
   if(got!=want)throw action+" expected "+want+" got "+got;
  }
  expect("unknown");
  leftBeast=7;
  leftAt=clock;
  expect("unknown","return-state:8");
  expect("waiting","return-state:7",7,"抓捕万蛇",true);
  expect("unknown","return-state:7",8,"抓捕万蛇",true);
  expect("unknown","home:7:5");
  self.isInDungeon=true;expect("waiting");self.isInDungeon=false;
  canMove=false;expect("waiting");canMove=true;
  self.isBattling=true;expect("unknown");self.isBattling=false;
  self.isEscort=true;expect("unknown");self.isEscort=false;
  self.teamId=1;expect("unknown");self.teamId=0;
  expect("outside:5");
  expect("unknown","home:7:6",6);
  expect("unknown","home:8:5");
  boxes.push({isShow:true,stage:1,visible:true});
  expect("waiting","home:7:5");
  boxes.pop();
  if(commands!=0)throw "premature home command";
  expect("sent","home:7:5");
  expect("unknown","home:7:5");
  expect("village","return-state:7",9,"木叶村南");
  expect("unknown","home:7:5");
  leftBeast=7;clock+=46000;
  expect("unknown","return-state:7");
  if(commands!=1)throw "replayed home command";
 }
}'''
with tempfile.TemporaryDirectory() as directory:
    Path(directory, 'ReturnTest.hx').write_text(source, encoding='utf-8')
    subprocess.run(['haxe', '--main', 'ReturnTest', '--interp'], cwd=directory, check=True)
