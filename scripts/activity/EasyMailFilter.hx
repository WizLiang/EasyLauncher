#if flash
import flash.system.ApplicationDomain;
#end
@:keep class EasyMailFilter {
 #if flash
 public static function skip(mail:Dynamic):Bool {
  return check(mail,function(id:Int):String {
   var bag:Dynamic=ApplicationDomain.currentDomain.getDefinition("bag.utils.BagUtils");
   return bag.createItemData(id).name;
  });
 }
 #end
 public static function check(mail:Dynamic,lookup:Int->String):Bool {
  try {
   if(mail==null || mail.extractItemTime!=0 || mail.itemList==null)return true;
   var count:Int=mail.itemList.length;
   for(i in 0...count){
    var id:Int=mail.itemList[i].id;
    if(id<=0 || id==13102001)return true;
    var name:String=lookup(id);
    if(name==null || name.length==0 || name.indexOf("月之印")>=0 || name.indexOf("日之印")>=0)return true;
   }
   return count<=0;
  }catch(_:Dynamic){return true;}
 }
}
