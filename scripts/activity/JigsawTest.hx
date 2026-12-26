class JigsawTest {
 static function main(){
  var path=[[0,0,0],[1,0,0],[2,0,0],[2,1,0],[2,2,0],[2,2,1],[2,2,2]];
  var previous:Array<Int>=null;
  for(i in 0...path.length){
   var states=path[i];
   var expected=[0,0,1,1,2,2,3][i];
   if(EasyJigsaw.next(states,previous)!=expected || EasyJigsaw.next(states,null)!=expected)throw "order";
   if(EasyJigsaw.next(states,states)!=-1)throw "repeat";
   previous=states;
  }
  for(bad in [[],[1,2],[0,1,2,0],[3,0,0],[0,-1,0]]){
   if(EasyJigsaw.next(bad,null)!=-1 || EasyJigsaw.next([1,0,0],bad)!=-1)throw "invalid";
  }
  if(EasyJigsaw.next(null,null)!=-1 || EasyJigsaw.next([1,1,0],[0,0,0])!=-1 ||
     EasyJigsaw.next([0,2,2],[1,2,2])!=-1 || EasyJigsaw.next([2,0,1],[2,0,0])!=-1 ||
     EasyJigsaw.next([2,2,1],[2,2,2])!=-1)throw "ambiguous";
  if(EasyJigsaw.next([2,1,2],null)!=1 || EasyJigsaw.next([2,2,0],[0,2,0])!=2)throw "partial";
 }
}
