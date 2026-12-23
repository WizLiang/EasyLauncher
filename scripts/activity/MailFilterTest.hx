class MailFilterTest {
 static function main(){
  var lookup=function(id:Int):String {
   if(id==4)throw 'unknown';
   return ['','铜币','月之印','日之印'][id];
  };
  if(!EasyMailFilter.check(null,lookup))throw 'missing mail';
  if(!EasyMailFilter.check({extractItemTime:1,itemList:[{id:1}]},lookup))throw 'already claimed';
  if(EasyMailFilter.check({extractItemTime:0,itemList:[{id:1},{id:1}]},lookup))throw 'ordinary mixed mail';
  for(ids in [[1],[1,2],[2,1],[1,3],[1,4],[1,5],[13102001],[]]){
   var mail={extractItemTime:0,itemList:[for(id in ids){id:id}]};
   if(EasyMailFilter.check(mail,lookup)!=(ids.length!=1||ids[0]!=1))throw 'filter failed';
  }
 }
}
