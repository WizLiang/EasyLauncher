@:access(EasyCarnivalOdds)
class CarnivalOddsTest {
 static function main(){
  function make(ids:Array<Int>):Dynamic {
   return [for(id in ids){award:[{id:id,num:2}]}];
  }
  function lookup(id:Int,num:Int):String {
   if(id==888 && num==2)return "体力药水（50点）";
   throw "no such item";
  }
  var wheel=make([1,20400244,2,3,888,10191406,10800038,1,12300033,12300009,10190070]);
  var stats=EasyCarnivalOdds.measure(wheel,lookup);
  if(stats.total!=119 || stats.unknown!=0 || stats.coupons!=2 || stats.chance!=4/119)throw "weight calculation";
  var same=EasyCarnivalOdds.measure(wheel,lookup);
  if(stats.layout!=same.layout || stats.layout.split(",").length!=22)throw "unstable pool";
  wheel[1].award[0].id=20400248;
  var changed=EasyCarnivalOdds.measure(wheel,lookup);
  if(stats.layout==changed.layout || stats.chance!=changed.chance)throw "equal weight, new pool";
  wheel[1].award[0].num=3;
  if(changed.layout==EasyCarnivalOdds.measure(wheel,lookup).layout)throw "quantity changed";
  var grades=[for(i in 0...16)EasyCarnivalOdds.grade(stats.weights[i])].join("");
  if(grades!="BBACADEAFGABDAFD")throw grades;
  for(n in 1...12){
   var row=EasyCarnivalOdds.measure(make([for(i in 0...11)i<n?1:10840001]),lookup);
   var expected=2*n/(6+2*n+30*(11-n));
   if(row.chance!=expected)throw "coupon count";
   for(i in 5...10){
    var target=i/10;
    var draws=EasyCarnivalOdds.draws(row.chance,target);
    if(EasyCarnivalOdds.cumulative(row.chance,draws)+1e-12<target ||
       EasyCarnivalOdds.cumulative(row.chance,draws-1)>=target+1e-12)throw "not first crossing";
   }
  }
  if(EasyCarnivalOdds.draws(0.1,0.19)!=2)throw "exact threshold";
  if(Math.abs(EasyCarnivalOdds.cumulative(0.1,10)-0.6513215599)>1e-10)throw "cumulative";
  var zero=EasyCarnivalOdds.measure(make([for(i in 0...11)20400256]),lookup);
  if(zero.coupons!=0 || zero.chance!=0 || zero.total!=28)throw "permanent tile and same weight are not coupons";
  wheel[0].award[0].id=777;
  var unknown=EasyCarnivalOdds.measure(wheel,lookup);
  if(unknown.chance!=null || unknown.unknown!=1 || EasyCarnivalOdds.grade(unknown.weights[1])!="?")throw "unknown";
  for(id in [0,-1]){
   wheel[0].award[0].id=id;
   if(EasyCarnivalOdds.measure(wheel,lookup)!=null)throw "invalid item";
  }
  for(size in [0,10,12])if(EasyCarnivalOdds.measure(make([for(i in 0...size)1]),lookup)!=null)throw "wheel size";
  if(EasyCarnivalOdds.measure(null,lookup)!=null)throw "no pool";
  for(bad in ([null,{award:null},{award:[]},{award:[null]},{award:[{id:1},{id:2}]}]:Array<Dynamic>)){
   wheel[0]=bad;
   if(EasyCarnivalOdds.measure(wheel,lookup)!=null)throw "malformed prize";
  }
 }
}
