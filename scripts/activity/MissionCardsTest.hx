class MissionCardsTest {
 static function main(){
  var card:Dynamic={id:12,index:1,flag:0,status:0,desc:"A"};
  var pick=EasyMissionCards.candidate;
  if(pick([card],[])!=null || pick([card],[13])!=null)throw "default keep";
  if(pick([card],[12])!=card)throw "explicit selection";
  if(pick([card,card],[12])!=null || pick([card,null],[12])!=null)throw "ambiguous row";
  for(status in [1,2,3]){
   card.status=status;
   if(pick([card],[12])!=null)throw "non-active";
  }
  card.status=0;
  card.flag=1;
  if(pick([card],[12])!=null)throw "gift";
  card.flag=0;
  card.index=-1;
  if(pick([card],[12])!=null)throw "invalid index";
 }
}
