@:access(EasyStreet)
class StreetTest {
 static function main(){
  var prefix="com.tencent.morefun.naruto.plugin.player.views::";
  for(name in ["SelfPlayerView","PlayerPetView","BasePlayer","Unknown"])
   if(EasyStreet.ordinary(prefix+name))throw "unexpected player type";
  if(!EasyStreet.ordinary(prefix+"PlayerView"))throw "ordinary player excluded";
  var player={teamId:"7"};
  for(team in [null,"","0"]){
   if(EasyStreet.otherTeam(team,player,false))throw "unknown own team";
   if(!EasyStreet.otherTeam(team,player,true))throw "confirmed solo";
  }
  if(EasyStreet.otherTeam("7",player,false))throw "teammate";
  if(EasyStreet.otherTeam("7",{teamId:null},false))throw "unknown other team";
  if(!EasyStreet.otherTeam("8",player,false))throw "different teams";
 }
}
