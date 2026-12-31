@:access(EasyMissionMerchant)
class MissionMerchantTest {
 static function card(id:Int,index:Int,flag=0,status=0):Dynamic {
  return {id:id,index:index,flag:flag,status:status};
 }

 static function merchant() {
  var m = new EasyMissionMerchant();
  m.catalog = [{id:1000,name:"直接完成"},{id:6000,name:"被劫"},{id:9000,name:"通缉"}];
  m.omitted = m.defaults();
  return m;
 }

 static function request(m:EasyMissionMerchant,rows:Array<Dynamic>,kind:String,index:Int = -1):Dynamic {
  var op = m.next(rows);
  if (op == null || op.kind != kind || op.index != index) throw "wrong operation "+kind;
  var cmd = {};
  m.track(cmd,op);
  if (m.next(rows) != null || m.start("cycle",rows)) throw "reentry";
  return cmd;
 }

 static function ack(m:EasyMissionMerchant,cmd:Dynamic,rows:Array<Dynamic>,count:Int = 0):Bool {
  return m.accept({clientData:cmd,error:0,serverMessage:{taskCount:count,taskInfo:rows}},rows);
 }

 static function batch() {
  var m = merchant();
  var rows:Array<Dynamic> = [];
  if (!m.start("cycle",rows)) throw "empty start";
  var slot = 0;
  // The first two draws fill the list. Discard 6, 3 and 2 on subsequent passes.
  for (batch in ["xxxx+","xx+++","xx+++","x","xx+","++"]) {
   var cmd = request(m,rows,"claim");
   for (i in 0...batch.length) rows.push(card(batch.charAt(i) == "x" ? 6000 : 9000,slot++));
   if (ack(m,{},rows,batch.length) || !ack(m,cmd,rows,batch.length) ||
       ack(m,cmd,rows,batch.length)) throw "unrelated or duplicate response";
   if (rows.length == 10) {
    for (r in rows.copy()) if (r.id == 6000) {
     cmd = request(m,rows,"delete",r.index);
     rows.remove(r);
     if (!ack(m,cmd,rows)) throw "unconfirmed discard";
    }
   }
  }
  if (m.next(rows) != null || m.mode != "" || m.taken != 21 || m.removed != 11 ||
      rows.length != 10 || m.sent != 0) throw "batch totals";
 }

 static function validation() {
  var m = merchant();
  var capture = EasyMissionMerchant.snapshot;
  if (m.omitted.join(",") != "6000" || !m.validRules([]) || m.validRules([6000,6000]) ||
      m.validRules([999]) || m.validRules([1000,6000,9000])) throw "rules";
  if (capture([card(6000,1),card(1000,1)]) != null || capture([null]) != null ||
      capture([for (i in 0...11) card(1000,i)]) != null) throw "ambiguous list";
  for (field in ["id","flag","index","status"]) for (bad in ([false,"0",-1,0.1,null]:Array<Dynamic>)) {
   var row = card(6000,0);
   Reflect.setField(row,field,bad);
   if (capture([row]) != null) throw "invalid "+field;
  }
  for (r in [card(6000,0,1),card(6000,1,0,1),card(6000,2,0,2),card(77777,3)]) {
   if (m.eligible(r)) throw "protected";
  }
  var rows = [for (i in 0...10) card(i<9 ? 1000 : 6000,i)];
  m.start("cycle",rows);
  rows[9].status = 1;
  if (m.next(rows) != null || m.mode != "") throw "mutated in place";
  rows[9].status = 0;
  m.start("cycle",rows);
  var cmd = request(m,rows,"delete",9);
  rows.shift();
  ack(m,cmd,rows);
  if (m.mode != "" || m.removed != 0) throw "wrong slot disappeared";
  if (!EasyMissionMerchant.minusOne([card(1000,1),card(6000,2),card(9000,3)],
      [card(1000,1),card(9000,2)],2)) throw "renumbered slots";
 }

 static function failures() {
  var m = merchant();
  var rows = [card(6000,0)];
  m.start("claim",rows);
  var cmd = request(m,rows,"claim");
  rows.push(card(1000,1));
  ack(m,cmd,rows,1);
  if (m.mode != "" || m.taken != 1 || m.next(rows) != null) throw "single claim";
  var capacity = ["任务卡已满","最多只能领取 10 张任务卡","最多只能领取　十个任务","任务卡位置不足"];
  var rejected = ["每日领取次数已达上限","今日任务卡已满","今天最多只能领取 10 张任务卡",
                  "好友任务列表已满","最多只能领取10个任务奖励","游戏繁忙"];
  for (notice in rejected.concat(capacity)) {
   m.start("cycle",rows);
   cmd = request(m,rows,"claim");
   m.accept({clientData:cmd,error:8,errorStr:notice},rows);
   if (capacity.indexOf(notice) >= 0) {
    cmd = request(m,rows,"delete",0);
    ack(m,cmd,rows);
    if (m.removed != 0) throw "unchanged list";
   }
   if (m.mode != "") throw notice;
  }
  for (delta in [0,1,2]) {
   m.start("cycle",rows);
   cmd = request(m,rows,"claim");
   ack(m,cmd,rows,delta);
   if (m.mode != "" || m.taken != 0) throw "unconfirmed claim";
  }
  m.start("cycle",rows);
  cmd = request(m,rows,"claim");
  m.finish("已停止");
  if (m.start("cycle",rows)) throw "stop lost pending lock";
  ack(m,cmd,rows);
  if (m.next(rows) != null) throw "stopped batch resumed";
  rows = [for(i in 0...10) card(6000,i)];
  m.start("cycle",rows);
  m.removed = EasyMissionMerchant.MAX_REMOVALS;
  if (m.next(rows) != null || m.mode != "") throw "removal budget";
 }

 static function gifts() {
  var m = merchant();
  var rows = [card(1000,1,1),card(6000,2,0,1),card(9000,3),card(6000,4)];
  m.start("send",rows);
  var cmd = request(m,rows,"send",3);
  rows.splice(2,1);
  ack(m,cmd,rows);
  if (m.sent != 1) throw "send count";
  rows.push(card(1000,5));
  if (m.next(rows) != null || m.mode != "") throw "new card sent without approval";
 }

 static function main() {
  batch();
  validation();
  failures();
  gifts();
 }
}
