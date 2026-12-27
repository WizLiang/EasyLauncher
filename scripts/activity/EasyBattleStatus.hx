// The original panel owns the active list. Make a short-lived display
// snapshot when it draws, never modify the live BuffInfo instances.
@:keep class EasyBattleStatus {
 static inline function read(obj:Dynamic,key:String):Dynamic {
  #if flash
  return untyped __in__(key,obj) ? obj[key] : null;
  #else
  return Reflect.field(obj,key);
  #end
 }

 static function number(obj:Dynamic,a:String,b:String,c:String):Int {
  var n:Dynamic=read(obj,a);
  if(n==null)n=read(obj,b);
  if(n==null)n=read(obj,c);
  if(n==null)return 0;
  #if flash
  var value:Float=untyped __global__["Number"](n);
  #else
  var value=Std.parseFloat(Std.string(n));
  #end
  return value>0 && value==Std.int(value) ? Std.int(value) : 0;
 }

 public static function group(active:Array<Dynamic>):Array<Dynamic> {
  if(active==null || active.length==0)return active;
  var rows:Array<Dynamic>=[];
  #if flash
  var seen=new flash.utils.Dictionary();
  var byId=new flash.utils.Dictionary();
  #else
  var seen=new haxe.ds.ObjectMap<{},Bool>();
  var byId:Map<Int,Dynamic>=[];
  #end
  for(item in active){
   if(item==null)continue;
   try {
    #if flash
    if(untyped seen[item]==true)continue;
    untyped seen[item]=true;
    #else
    if(seen.exists(item))continue;
    seen.set(item,true);
    #end
    var id=number(item,"buffId","id","buffIdValue");
    if(id==0)continue;
    var layers=number(item,"overlay","layer","layers");
    var row:Dynamic=byId[id];
    if(row==null){
     row={buffId:id,overlay:0,count:0,cfg:null};
     byId[id]=row;
     rows.push(row);
    }
    row.count++;
    if(layers>row.overlay)row.overlay=layers;
    if(row.cfg==null){
     var cfg=read(item,"cfg");
     var name=cfg==null ? null : read(cfg,"name");
     if(name!=null && name!="")row.cfg={name:name};
    }
   } catch(_:Dynamic) {
    // A missing or unreadable property must not hide the rest of the panel.
   }
  }
  // Some clients stamp the same total onto every copy of a status.
  // Single-layer records, in contrast, each represent one layer.
  for(row in rows)if(row.overlay<2)row.overlay=row.count;
  return rows;
 }
}
