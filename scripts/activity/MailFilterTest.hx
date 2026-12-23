class MailFilterTest {
 static function main(){
  var lookup=function(id:Int):String {
   if(id==4)throw 'unknown';
   return ['','铜币','月之印','日之印'][id];
  };
  for(day in [true,false])for(moon in [true,false]){
   if(!EasyMailFilter.check(null,lookup,day,moon))throw 'missing mail';
   if(!EasyMailFilter.check({extractItemTime:1,itemList:[{id:1}]},lookup,day,moon))throw 'already claimed';
   for(ids in [[1],[1,1],[1,2],[2,1],[1,3],[1,4],[1,5],[13102001],[13102001,2],[2,3],[],[0]]){
    var mail={extractItemTime:0,itemList:[for(id in ids){id:id}]};
    var excluded=ids.length==0 || ids.contains(0) || ids.contains(4) || ids.contains(5)
     || (day && (ids.contains(3)||ids.contains(13102001))) || (moon && ids.contains(2));
    if(EasyMailFilter.check(mail,lookup,day,moon)!=excluded)throw 'filter failed: $ids day=$day moon=$moon';
   }
  }
 }
}
