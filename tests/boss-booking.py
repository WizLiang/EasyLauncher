"""Run EasyBoss booking decisions and expiry with a fake Flash clock and guild UI."""
from pathlib import Path
import subprocess
import tempfile

src = (Path(__file__).resolve().parents[1] / 'scripts/activity/EasyBoss.hx').read_text(encoding='utf-8')
code = src[src.index(' static function captureWindow'):src.index(' static function run(')]
code += src[src.index(' static var booking:'):src.index(' static var formationTarget:')]
code = code.replace('flash.Lib.getTimer()', 'clock')
code = code.replace('untyped __in__("guildBeastOpenFlag",app)', 'Reflect.hasField(app,"guildBeastOpenFlag")')
code = code.replace('untyped __new__(requestClass)', '{type:0}')
code = code.replace('untyped __typeof__(data.useMmDungeon)!="boolean"', '!Std.isOfType(data.useMmDungeon,Bool)')

source = '''class BookingTest {
 static var clock=0;
 static var reply:Dynamic;
 static var count=0;
 static var removed=0;
 static function lookup(name:String):Dynamic {
  if(name=="guild.GuildUtils")return {hasGuild:function()return true};
  if(name=="def.ProtocolCmdDef")return {CMD_ZONE_GUILD_BEAST_CAPTURE_BOOKING:5};
  if(name=="base.ProtocalUtil")return {instance:{
   sendMessageAndRsp:function(key,request:Dynamic,response,cb,options:Dynamic,once,kind){
    if(key!=5 || request.type!=9 || response!="reply" || !once || kind!=2)throw "unexpected request";
    reply=cb;count++;
   },
   removeMessage:function(key,cb:Dynamic){if(key!=5 || cb!=reply)throw "wrong listener";removed++;}
  }};
  if(name=="serverProto.guild.ProtoGuildBeastCaptureBookingRequest")return "request";
  if(name=="serverProto.guild.ProtoGuildBeastCaptureBookingResponse")return "reply";
  if(name=="serverProto.guild.ProtoGuildBeastCaptureBookingType")return {PROTO_GUILD_BEAST_CAPTURE_BOOKING_TYPE_QUERY:9};
  throw name;
 }
''' + code + '''
 static function main(){
  var team="a";
  var player={guild:{guildId:{toString:function()return team}}};
  var app:Dynamic={selfInfo:player,guildBeastOpenFlag:true};
  var result={error:0,serverMessage:{captureBookingTimes:100,serverTime:200,captureEndSec:1,difficulty:1,useMmDungeon:false}};
  function expect(status:String,query=false){
   var actual=captureStatus(app,query);
   if(actual!=status)throw status+" != "+actual;
  }
  expect("unverified");
  expect("pending",true);
  clock=200;
  expect("pending",true);
  reply(result);
  expect("open");
  clock=999;
  expect("open",true);
  if(count!=1)throw "duplicate query";
  clock=1000;
  expect("unverified");
  expect("pending",true);
  clock=7500;
  expect("unverified");
  if(removed!=1)throw "timeout leaked listener";
  var late=reply;
  expect("pending",true);
  result.serverMessage.captureEndSec=100;
  late(result);
  expect("pending");
  reply(result);
  expect("open");
  clock=27500;
  expect("unverified");
  expect("pending",true);
  team="b";
  reply(result);
  expect("unverified");
  expect("pending",true);
  reply(result);
  expect("open");
  app.selfInfo={guild:player.guild};
  expect("unverified");
 }
}
'''
with tempfile.TemporaryDirectory() as work:
    Path(work, 'BookingTest.hx').write_text(source, encoding='utf-8')
    subprocess.run(['haxe', '-main', 'BookingTest', '--interp'], cwd=work, check=True)
