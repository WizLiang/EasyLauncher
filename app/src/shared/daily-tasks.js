(function(root,factory){if(typeof module==='object' && module.exports)module.exports=factory();else root.EasyDailyTasks=factory();})(typeof window==='object'?window:this,()=>{
 'use strict';
 const formations=[{value:0,label:'当前编队'},...Array.from({length:8},(_,i)=>({value:i+1,label:'编队 '+(i+1)}))];
 const dungeons=['桥上的决战','追击我爱罗','音之五人众','上忍试炼','晓组织降临','蛇之诞生','痛苦轮回','兄弟诀别','五影会谈'];
 const formation={key:'formation',label:'出战编队',choices:formations};
 const survivalAvoidChoices=['半藏[漂泊武士]','佩恩[漂泊武士]','纲手[百豪之术]','佐助[佐助真传]','鸣人[佐助真传]',
  '猿飞日斩[漂泊武士]','黑绝','宇智波鼬[忍者之路]','宇智波带土[暴走]']
  .map(name=>({value:name,label:name}));
 const arenaCount={key:'attemptCount',label:'计划场数',integer:true,when:{key:'attemptMode',value:'custom'}};
 const arenaMode=label=>({key:'attemptMode',label:'结束条件',choices:[{value:'default',label},{value:'custom',label:'打指定场数'}]});
 const tasks=[
  {type:'double-arena',label:'羁绊对决',defaults:{formation:0,rewardGoal:'wins'},fields:[formation,
   {key:'rewardGoal',label:'结束条件',choices:[{value:'wins',label:'胜利宝箱'},{value:'wins-and-kills',label:'胜利宝箱和击杀宝箱'}]}
  ],description:'请提前组好两人队伍，由队长启动。切换到所选编队后再打开羁绊对决。\n\n默认打满胜利宝箱，结束前顺手领取可领的击杀宝箱。选择「胜利宝箱和击杀宝箱」时，暂按 10、20、40、70 四档计算剩余所需击杀数，等击杀数达标且现有胜利宝箱全部解锁后，再连续领取两类宝箱。'},
  {type:'arena-ranked',label:'竞技场（段位）',defaults:{attemptMode:'default',attemptCount:5},fields:[arenaMode('战令用完'),arenaCount],description:'使用当前竞技场阵容自动匹配。选择「打指定场数」后，胜负都计入场数，只按计划场数结束，不检查剩余战令，不处理竞技场任务和奖励。'},
  {type:'arena-casual',label:'竞技场（休闲）',defaults:{attemptMode:'default',attemptCount:5,allowHalfRewards:false},fields:[arenaMode('完成日常任务'),arenaCount,
   {key:'allowHalfRewards',label:'降低难度',when:{key:'attemptMode',value:'default'},choices:[{value:false,label:'仅无损降低'},{value:true,label:'允许奖励减半，做完全部任务'}]}
  ],description:'使用当前竞技场阵容打休闲战斗，并领取月之印。默认只使用无损降低次数，暂无可做任务时结束。选择「允许奖励减半，做完全部任务」后，每场匹配前会先降低当前显示的两个任务中所有条件未满足且可降低的任务。优先使用无损次数，用完后允许半奖降低。选择「打指定场数」后，胜负都计入场数，不处理竞技场任务和奖励。'},
  {type:'arena-first-win',label:'竞技场（忍者首胜）',defaults:{lineupMode:'random'},fields:[
   {key:'lineupMode',label:'阵容模式',choices:[{value:'random',label:'三名首胜忍者'},{value:'leader',label:'一名带队忍者 + 两名首胜忍者'}]}
  ],description:'打休闲战斗。默认随机挑选三名首胜忍者，四人随机站位。\n\n选择带队模式时，启动前请在普通竞技场阵容中只留下主角和一名带队忍者。带队忍者始终第一个行动，其他三人随机分配到他之后的空位。\n\n两种模式均在每场开打前和结算后领取可领的竞技场任务奖励。首胜忍者不足时随机补位，胜负都重新抽选，待首胜忍者用完后结束。'},
  {type:'weekend-pursuit',label:'周末追击任务',defaults:{formation:0},fields:[formation],description:'活动开放期间，自动领取追击任务、寻找并挑战伪化忍者，领取奖励后继续。次数用完后返回木叶村。活动未开放时跳过，战败时停止。请在未组队状态下运行。'},
  {type:'wanted',label:'通缉任务',defaults:{formation:0,soloTeam:false},fields:[formation,{key:'soloTeam',label:'组队模式',choices:[{value:false,label:'单人不组队'},{value:true,label:'单人组队（压级用）'},{value:'group',label:'多人组队'}]}],description:'自动完成今天剩余的通缉任务，完成后返回木叶村。\n\n选择单人模式时，请先退出队伍。「单人组队（压级用）」会创建临时队伍，完成后自动退队。「多人组队」请提前组好队，由队长启动，完成后保留队伍。\n\n战败或异常时停止。'},
  {type:'befall',label:'强者降临',defaults:{formation:0},fields:[formation],description:'使用所选编队挑战当前开放的最高难度：阿修罗级、夜叉级、天级，并领取奖励。\n\n支持单人挑战，也可由队长带已有队伍挑战。普通奖励次数用完后结束；战败、体力不足或异常时停止。'},
  {type:'ranked-battle',label:'排位战',defaults:{attemptMode:'all',attemptCount:1,opponent:'lowest'},fields:[
   {key:'attemptMode',label:'挑战次数',choices:[{value:'all',label:'用完剩余次数'},{value:'custom',label:'自定义次数'}]},
   {key:'attemptCount',label:'计划场数',integer:true,when:{key:'attemptMode',value:'custom'}},
   {key:'opponent',label:'对手选择',choices:[{value:'lowest',label:'战力最低'},{value:'random',label:'随机挑战'}]}
  ],description:'使用游戏内设置的排位战阵容。每场按设置挑战战力最低的对手，或从当前可挑战的对手中随机选择。\n\n默认用完剩余次数。选择自定义次数后，打够指定场数或剩余次数用完时结束，胜负都计入场数。'},
  {type:'survival',label:'生存演习',defaults:{difficulty:2,order:'high-first',avoid:[]},fields:[
   {key:'difficulty',label:'演习难度',choices:[{value:1,label:'普通'},{value:2,label:'精英'},{value:3,label:'极限'}]},
   {key:'order',label:'挑战顺序',choices:[{value:'high-first',label:'从高到低（SS → C）'},{value:'low-first',label:'从低到高（C → SS）'}]},
   {key:'avoid',label:'尽量避开以下忍者',multiple:true,choices:survivalAvoidChoices}
  ],description:'自动完成生存演习并领取奖励。按所选顺序挑战已解锁且有剩余次数的关卡。勾选的忍者出现在对手阵容时，先打其他关卡，积分仍不足时再打这些关卡。有重置次数时，最多重置一次。\n\n启动前请退出队伍，并准备至少4名携带忍者。极限难度未解锁时会使用一张极限之卷，没有则改用精英。\n\n领奖完成后结束；战败、忍者全灭或异常时停止。'},
  {type:'ninja-quiz',label:'忍者测验',defaults:{},fields:[],summary:'固定选择第一项，完成后领奖',description:'自动完成忍者测验并领取奖励。每题固定选择第一项，不保证答对。\n\n领取奖励后结束；当天已领取奖励时直接结束。'},
  {type:'sealed-ninja',label:'封印忍者',defaults:{formation:0},fields:[formation],
   description:'切换到所选编队，巡查一遍指定地图后返回木叶村。每胜一场自动领奖一次，当天最多两次。\n\n本机只统计自动日常发起的挑战。明确战败不计，确认目标战斗结束但未读到胜负时，按战斗结束计 1 场并标注。未满两场时显示「未完成」，继续其他任务，下次仅补剩余场次。不同配置和编队共用进度，每天北京时间 05:00 重置。'},
  {type:'team-dungeon',label:'组队副本',defaults:{formation:0,dungeon:dungeons[0],difficulty:1,rounds:0},
   fields:[formation,{key:'dungeon',label:'副本',choices:dungeons.map(value=>({value,label:value}))},{key:'difficulty',label:'难度',choices:[{value:1,label:'简单'},{value:2,label:'普通'},{value:3,label:'困难'}]},
    {key:'rounds',label:'挑战场次',choices:[{value:0,label:'按奖励次数'},...Array.from({length:10},(_,i)=>({value:i+1,label:(i+1)+' 场'}))]}],
   description:'使用所选编队和难度挑战组队副本，遇到精英忍者时继续挑战并领奖。\n\n支持单人挑战，也可由队长带已有队伍挑战。默认用完当天普通奖励与可用友情奖励后结束。寻找真卷轴等活动可选固定场次，按本轮总场数计算，奖励为零也会挑战。中断后重跑会从零计数，请手动改为剩余场次。不会自动识别活动或卷轴掉落，活动结束后请切回按奖励次数。战败或异常时停止。'},
  {type:'treasure',label:'藏宝之间',defaults:{formation:0},fields:[formation],
   description:'单人挑战火之国和晓的宝库（普通、困难）。消耗体力，启用游戏自动战斗和二倍速。次数用完跳过，不扫荡、不购买体力、不重置次数。'},
  {type:'abundance',label:'丰饶之间刷铜币',defaults:{formation:0},fields:[formation],
   description:'使用所选编队挑战「赏金试炼 · 简单」，获取铜币。每场消耗10点体力。\n\n挑战次数用完、体力不足或试炼未开放时结束；战败或异常时停止。'}
 ];
 function get(type){return tasks.find(task=>task.type===type);}
 function normalize(type,value={}){
  const task=get(type);if(!task || !value || typeof value!=='object')throw Error('无效的日常任务');
  const result={};
  for(const field of task.fields){
   const selected=value[field.key]===undefined?task.defaults[field.key]:value[field.key];
   if(field.integer){
    if(!Number.isSafeInteger(selected) || selected<1)throw Error(field.label+'必须是正整数');
    result[field.key]=selected;
   }else if(field.multiple){
    if(!Array.isArray(selected) || selected.some(entry=>!field.choices.some(choice=>choice.value===entry)))throw Error('无效的'+field.label);
    result[field.key]=[...new Set(selected)];
   }else{
    if(!field.choices.some(choice=>choice.value===selected))throw Error('无效的'+field.label);
    result[field.key]=selected;
   }
  }
  return result;
 }
 function visibleFields(task,options){return task.fields.filter(field=>!field.when || options[field.when.key]===field.when.value);}
 function summary(item){
  const task=get(item.type);
  return visibleFields(task,item.options).map(field=>{
   const selected=item.options[field.key];
   if(field.multiple)return selected?.length ? '避让 '+selected.length+' 名忍者' : '';
   if(field.integer)return field.label+'：'+selected+' 场';
   return field.label+'：'+field.choices.find(choice=>choice.value===selected)?.label;
  }).filter(Boolean).join(' · ') || task.summary || '使用当前编队，按固定路线巡查';
 }
 function sealedProgressText(count,byEnd=0){
  return byEnd?'今日进度 '+count+'/2（'+byEnd+' 场按战斗结束计）':'今日已领奖 '+count+'/2 次';
 }
 return {tasks,get,normalize,summary,visibleFields,sealedProgressText};
});
