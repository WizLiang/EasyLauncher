class JigsawTest {
 static function main(){
  var input:Array<Dynamic>=[for(i in 0...3){difficulty:i,id:100+i,state:i==0?2:0,limit:50}];
  var expected=EasyJigsaw.snapshot(input);
  var copies:Array<Dynamic>=[for(i in [2,0,1]){difficulty:i,id:100+i,state:i==0?2:0,limit:50}];
  function compare(live:Array<Dynamic>)return EasyJigsaw.mismatch(expected,live,EasyJigsaw.rowIndices(live));
  if(compare(copies)!="" || compare([])=="")throw "copied panel";
  input[1].state=1;
  if(compare(input)=="" || compare(copies)!="")throw "mutated receipt";
  copies[2].id=445;
  if(compare(copies)=="")throw "changed reward";
  copies[2].id=101;
  copies[0].limit=100;
  if(compare(copies)=="")throw "changed limit";
  // Hand the helper the same three rows in every possible display order.
  var simple={difficulty:0,state:2}, normal={difficulty:1,state:0}, hard={difficulty:2,state:0};
  for(rows in [[hard,normal,simple],[simple,normal,hard],[hard,simple,normal],
               [simple,hard,normal],[normal,hard,simple],[normal,simple,hard]]){
   var order=EasyJigsaw.rowIndices(rows);
   if(order==null || rows[order[0]]!=simple || rows[order[1]]!=normal || rows[order[2]]!=hard)throw "order";
   var states=[for(i in order)rows[i].state];
   if(rows[order[EasyJigsaw.next(states,null)]]!=normal)throw "completed simple";
   if(rows[order[EasyJigsaw.next([2,2,0],[2,1,0])]]!=hard)throw "remaining hard";
  }
  for(rows in [[simple,normal],[null,normal,hard],[simple,normal,normal],
               [simple,normal,{difficulty:3,state:0}],[simple,normal,{difficulty:2,state:3}]]){
   if(EasyJigsaw.rowIndices(rows)!=null)throw "invalid rows";
  }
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
