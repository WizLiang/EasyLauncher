class MailFilterTest {
 static function main(){
  var lookup=function(id:Int):String {
   if(id==4)throw 'unknown';
   return ['','铜币','月之印','日之印'][id];
  };
  function mail(id:Int,items:Array<Int>):Dynamic {
   return {id:id,extractItemTime:0,itemList:[for(i in items){id:i}]};
  }
  var list=[mail(10,[1]),mail(11,[3,1]),mail(12,[2]),mail(13,[13102001,2]),
    mail(14,[4]),mail(15,[5]),mail(0,[1]),mail(10,[1]),mail(16,[])];
  list.push(null);
  list.push({id:17,extractItemTime:1,itemList:[{id:1}]});
  for(mask in 0...5){
   var actual=EasyMailFilter.selected(list,mask,lookup);
   var expected=switch mask {
    case 1:[10,12];
    case 2:[10,11];
    case 3:[10];
    default:[];
   };
   if(!EasyMailFilter.same(actual,expected))throw 'wrong preview for '+mask;
  }
  if(!EasyMailFilter.same([10,11],[10,11]) || !EasyMailFilter.same([],[]))throw 'unchanged preview';
  if(EasyMailFilter.same([10,11],[10,12]) || EasyMailFilter.same([10,11],[10]) ||
     EasyMailFilter.same(null,[]) || EasyMailFilter.same([10,11],[11,10]))
   throw 'changed mail needs another confirmation';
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
