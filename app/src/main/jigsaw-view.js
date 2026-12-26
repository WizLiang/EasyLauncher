'use strict';

const activity = 'com.tencent.morefun.naruto.plugin.operatingActivity';
const pkg = activity+'.activitys.ninjaJigsaw';
const jigsawOwner = pkg+'.NinjaJigsawActivityView';
const jigsawItem = pkg+'.NinjaJigsawItem';

// Match the local initializers by opcode and qualified name. The pool indices
// can change between builds. Do not look for byte patterns inside branch bodies.
function match(abc, code, pattern, start=0) {
  let at=start;
  for (const token of pattern) {
    if (typeof token==='number') {
      if (code[at++]!==token) return -1;
      continue;
    }
    let id=0;
    for (let shift=0; ; shift+=7) {
      if (shift>28 || at>=code.length) return -1;
      const byte=code[at++];
      id+=(byte&127)*2**shift;
      if (byte<128) break;
    }
    if (token===':time') {
      if (abc.strings[id]!=='time') return -1;
    } else if (typeof token==='object') {
      if (token.indexed) {
        if (abc.names[id]?.kind!==27 || (token.id!==undefined && token.id!==id)) return -1;
        token.id=id;
      } else if (token.id!==id) return -1;
    } else {
      const n=abc.names[id];
      if (n?.kind!==7 || n.ns?.kind!==22 ||
          (n.ns.name?n.ns.name+'.':'')+n.name!==token) return -1;
    }
  }
  return at;
}

// Verify the successful reply assigns list[i] to the same items[i] for
// every row. Only the return after that loop is a safe time to read it.
function copiesAllRows(abc,view,reply,query) {
  const c=reply.code, key={indexed:true};
  const assigned=view.get('_data'), rows=view.get('_items');
  const error=match(abc,c,[0xd0,0x30,0xd1,0x66,'currentTarget',0x60,query,0x87,0x80,query,0xd6,
    0xd2,0x66,'ecode',0x24,0,0x13]);
  function jumps(offset,to){
    return offset>=0 && offset+3<=c.length && offset+3+c.readIntLE(offset,3)===to;
  }
  if (!jumps(error,error+4) || c[error+3]!==0x47) return false;
  const init=match(abc,c,[0xd0,0xd2,0x68,assigned,0x24,0,0xd7,0x10],error+4);
  if (init<0) return false;
  const loop=init+3;
  const condition=match(abc,c,[0x09,0xd0,0x66,rows,0xd3,0x66,key,
    0xd0,0x66,assigned,0x66,'list',0xd3,0x66,key,0x61,'data',0xc2,3],loop);
  if (condition<0 || !jumps(init,condition)) return false;
  const back=match(abc,c,[0xd3,0xd0,0x66,rows,0x66,'length',0x15],condition);
  return jumps(back,loop) && back+4===c.length && c[back+3]===0x47;
}

function jigsawBindings(abc) {
  const view=abc.classes.get(jigsawOwner), item=abc.classes.get(jigsawItem);
  function slot(owner,name,type) {
    const member=owner?.get(name);
    return member?.kind===0 && member.type===type;
  }
  function method(owner,name,signature) {
    const member=owner?.get(name);
    const body=member?.kind===1 && abc.methods.get(member.value);
    return body && body.signature?.join(',')===signature ? body : null;
  }
  if (!slot(view,'_view','MovieClip') || !slot(view,'_items','Vector<NinjaJigsawItem>') ||
      !slot(view,'_data','NinjaJigsawQueryCommand') || !slot(item,'_view','NinjaJigsawItemUI') ||
      !slot(item,'_data','NinjaJigsawActivityInfo') || !method(item,'clickHandler','void,MouseEvent') ||
      !method(view,'recieveRewadsHandler','void,Event')) return null;
  const load=method(view,'reload','void');
  const reply=method(view,'queryCompleteHandler','void,CommandEvent');
  const reward=method(view,'recieveCompleteHandler','void,CommandEvent');
  const render=method(item,'render','void');
  const play=method(view,'startGameHandler','void,Event');
  const close=method(view,'dispose','void');
  if (!load || load.locals<2 || !reply || reply.locals<4 || !reward || reward.locals<2 ||
      !render || render.locals<1 || !play || play.locals<6 || !close || close.locals<1) return null;

  // R1 is the panel's own new query. R2/R3 in startGameHandler are the
  // selected item and the options the existing puzzle component will read.
  const query=pkg+'.NinjaJigsawQueryCommand';
  const afterQuery=match(abc,load.code,[0xd0,0x30,0x5d,query,0x4a,query,0,0x80,query,0xd5]);
  const afterOptions=match(abc,play.code,[
    0xd0,0x30,0x20,0x80,'cfgData.dataStruct.ActivityJigsawCFG',0x63,5,
    0xd1,0x66,'currentTarget',0x60,jigsawItem,0x87,0x80,jigsawItem,0xd6,
    0x2c,':time',0xd2,0x66,'data',0x66,'limit',0x55,1,0x80,'Object',0xd7
  ]);
  if (afterQuery<0 || afterOptions<0 || !copiesAllRows(abc,view,reply,query)) return null;
  const launch='miniGame.cmds.StartupMiniGameCommand';
  const tail=[
    0x5d,launch,0x60,activity+'.Const',0x66,'NINJA_JIGSAW',0xd0,0x66,view.get('reload'),
    0xd3,0xd2,0x66,'data',0x66,'difficulty',0x4a,launch,4,0x4f,'call',0,0x47
  ];
  // Any U30 operand can also contain 0x5d. Validate each candidate in the
  // bounded suffix (one to five bytes per pool reference) through returnvoid.
  const maxBytes=tail.reduce((n,token)=>n+(typeof token==='number'?1:5),0);
  let start=Math.max(afterOptions,play.code.length-maxBytes);
  for (; start<=play.code.length-tail.length; start++) {
    if (play.code[start]===0x5d && match(abc,play.code,tail,start)===play.code.length) break;
  }
  if (start>play.code.length-tail.length) return null;

  const helper='EasyJigsaw', ui=view.get('_view').id;
  return [
    {body:load,helper,action:'bind',fields:[ui,view.get('_items').id,view.get('reload').id,0],
      registers:[0,0,0,1],afterInit:afterQuery},
    {body:reply,helper,action:'reply',fields:[ui,0,view.get('_data').id,view.get('_items').id],
      registers:[0,1,0,0],before:false},
    {body:reward,helper,action:'reward',fields:[ui,0],registers:[0,1],before:true},
    {body:play,helper,action:'prepare',fields:[ui,0,0],registers:[0,2,3],afterInit:afterOptions},
    {body:close,helper,action:'close',fields:[ui],before:true}
  ];
}

function jigsawHelper() {
  return Buffer.concat([Buffer.alloc(4),Buffer.from('EasyLauncher.jigsaw\0'),
    Buffer.from(require('./jigsaw-adapter.json').abc,'base64')]);
}

module.exports={ jigsawOwner, jigsawItem, jigsawBindings, jigsawHelper };
