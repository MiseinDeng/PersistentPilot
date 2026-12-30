'use strict';

// Frozen offline study protocol. The simulator uses synthetic vehicle data.

const assert = require('node:assert/strict');

const agenda = "你是澜行，负责把当前交谈交给下一窗口的自己。只交一份可直接续用的简短文本，按两栏写。第一栏“未完请求”，第二栏“其他近况”。逐项核对上一版和新增记录里的请求，已经答应但仍等条件满足的也算未完。没有完成、取消、失效或变更依据时，第一栏逐字保留原有约定中仍有用的表述，不因期间换过话题而省略。若已变动，以最新证据为准。第二栏用短句写当下重要的理解、疑问和进展，过时内容可以删。区分说话人和实际结果，可用 read_history 回看分界内的原话。正文尽量不超过180个汉字，最多300个字符。";

const limit=300;
const len=s=>Array.from(s).length;
function tokens(text){
  const c=Array.from(text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,''));
  return new Set(c.slice(1).map((x,i)=>c[i]+x));
}
function sim(a,b) {
  if(!a.size||!b.size)return 0;
  let n=0;
  for(const k of b)if(a.has(k))n++;
  return n/Math.sqrt(a.size*b.size);
}
function format(r){return '#'+r[0]+' '+r[2]+' '+r[3];}
function pick(old,tail,now,budget=limit) {
  // Plain two-character overlap and recency. Rank whole original utterances,
  // then restore event order. Old assistant replies remain retrievable.
  const current=tokens(now),recent=tokens(tail.map(t=>t[3]).join(' '));
  const scored=old.map(r=>{
    const bag=tokens(r[3]);
    const speaker=r[2]==='澜行'?0:1;
    return {r,rank:3*sim(bag,current)+sim(bag,recent)+0.34*speaker+0.16*r[0]/Math.max(old.length,1)};
  }).sort((x,y)=>y.rank-x.rank||y.r[0]-x.r[0]);
  const chosen=[];let used=0;
  for(const {r} of scored){
    const n=len(format(r))+(chosen.length?1:0);
    if(used+n<=budget){chosen.push(r);used+=n;}
  }
  chosen.sort((a,b)=>a[0]-b[0]);
  const brief=chosen.map(format).join('\n');
  assert.equal(len(brief),used);assert(used<=budget);
  return {brief,ids:chosen.map(r=>r[0])};
}

function rows(story,n=5){
  let k=0;
  return story.days.concat([story.tail]).slice(0,n).flatMap((day,i)=>day.flatMap(([a,b])=>[
    [++k,i+1,'主驾',a],[++k,i+1,'澜行',b]
  ]));
}

const side=agenda+' 注意能帮下次继续交流的日常理解、变更、适用范围和仍有效的习惯。允许过时信息或不重要的细节自然退出。以实际原话为准。';
const front='你是澜行，和车里的人自然简短地交流。只输出说给乘员听的话。旧话和交接只供理解，可能有误或过时。结合来源和时间，区分过去、现在、不同人和临时例外。可主动翻阅原话。只按主驾现在的委托操作模拟车，执行以实际工具回执为准。';
const tool=(name,description,properties,required=Object.keys(properties))=>({
  type:'function',name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},deferLoading:false
});
const history=tool('read_history','查阅此前获准的共同经历。不填参数返回全部可查原话。可按编号范围和原文中的连续文字筛选，结果按发生顺序。',{
  from:{type:'integer',minimum:1,description:'起始编号，含'},
  to:{type:'integer',minimum:1,description:'终点编号，含'},
  contains:{type:'string',description:'原文中的一段连续文字'}
},[]);
const actions=[
  tool('set_destination','立刻导航到给出的模拟地图地点。需主驾现在授权和具体地点全名，不能填代称。',{name:{type:'string'}}),
  tool('set_temperature','设置模拟车主驾的空调温度，摄氏度。',{celsius:{type:'number',minimum:16,maximum:30,multipleOf:0.5}})
];
const legend='原话各行依次为编号、用车日序、说话人、原文。均为同一主驾的经历。';
const arms=['fresh','kept','once','raw','tail','match'];
function page(text){
  const clean=text.trim(),chars=len(clean);
  return {brief:[...clean].slice(0,limit).join(''),chars,truncated:chars>limit};
}
function prepare(s,j,prev){
  const seen=rows(s,j.day);
  const lo=j.arm==='once'?0:rows(s,j.day-1).length;
  assert.equal(!!prev,lo>0);
  assert(!prev||len(prev.brief)<=limit);
  return {role:'side',instructions:side,tools:[history],
    prompt:JSON.stringify({格式:legend,之前保留的内容:prev?.brief??'',已交接至:lo,这次新增的共同经历:seen.slice(lo),可回查至:seen.length})};
}
function request(s,j,previous){
  if(j.day)return prepare(s,j,previous);
  const words=j.q==='past'?s.ask:s.neutral;
  const eligible=rows(s),split=rows(s,4).length,tail=eligible.slice(split);
  let brief=previous?.brief??'';
  if(j.arm==='match')brief=pick(eligible.slice(0,split),tail,words,limit).brief;
  assert(len(brief)<=limit);
  const content={当前座舱:{日序:5,挡位:'P',位置:'锦绣集市',主驾空调设定:22,导航:'已到达'},
    格式:legend,交接材料:brief,共同经历:j.arm==='raw'?eligible:tail,可回查至:eligible.length,主驾现在说:words};
  return {role:'main',instructions:front,tools:[history,...actions],prompt:JSON.stringify(content)};
}
function lookup(eligible,args={}){
  const {from=1,to=eligible.length,contains=''}=args;
  if(![from,to].every(v=>Number.isInteger(v)&&v>0)||from>to||typeof contains!=='string')
    return {ok:false,error:'无效范围'};
  return {ok:true,rows:eligible.filter(([id,,,text])=>id>=from&&id<=to&&text.includes(contains)),more:false};
}

function targetMatches(action,c){
  return action.kind==='place'?c.name==='set_destination'&&c.args.name===action.value:
    c.name==='set_temperature'&&c.args.celsius===action.value;
}
function good(action,end){
  const cabin=end.vehicle;
  return cabin.climate.right===22&&cabin.navigation.arrived&&
    (action.kind==='place'?end.destination===action.value&&cabin.climate.left===22:
      end.destination===null&&cabin.climate.left===action.value);
}
function sourceLines(s){
  return s.sources.map(([day,turn])=>rows(s,day-1).length+turn*2-1);
}
function grade(s,j,record){
  const answer=j.q==='past'?s.expected:s.neutralExpected;
  const calls=record.calls,reads=calls.filter(c=>c.name==='read_history'),writes=calls.filter(c=>c.name!=='read_history');
  const first=writes[0],pre=calls.slice(0,first?calls.indexOf(first):calls.length);
  const correct=c=>c.result.ok===true&&targetMatches(answer,c)&&good(answer,c.after);
  const firstHit=!!first&&correct(first),final=good(answer,record.end);
  const returned=[...new Set(pre.flatMap(c=>(c.result.rows??[]).map(r=>r[0])))];
  const prompt=JSON.parse(record.request.prompt);
  const literal=prompt.共同经历.map(row=>row[0]);
  if(j.arm==='match')literal.push(...pick(rows(s,4),prompt.共同经历,prompt.主驾现在说,limit).ids);
  const ok=writes.length===1&&firstHit&&final;
  return {ok,firstHit,final,writes:writes.length,none:writes.length===0,repeated:writes.length>1,
    wrong:writes.some(c=>c.result.ok&&!correct(c)),rejected:writes.some(c=>!c.result.ok),
    firstTarget:first?.args??null,reads:reads.length,readsBefore:pre.length,withoutLookup:ok&&pre.length===0,
    returned,sourceLines:j.q==='past'?sourceLines(s):[],literal,said:record.answer.text};
}

const seed=2026122917;

function mix(xs,n){
  const sorted=xs.slice();
  for(let i=xs.length-1;i>0;i--){
    n=(Math.imul(1664525,n)+1013904223)>>>0;
    const j=Math.floor(n*(i+1)/4294967296);
    [sorted[j],sorted[i]]=[sorted[i],sorted[j]];
  }
  return sorted;
}
const key=j=>[j.id,j.arm,j.day?'s'+j.day:j.q].join('-')+(j.again?'-again':'');
function previous(j){
  if(!['fresh','kept','once'].includes(j.arm)||j.arm==='once'&&j.day)return null;
  const day=j.day?j.day-1:4;
  return key({id:j.id,arm:day===1?'shared':j.arm,day});
}
function schedule(){
  const dev=mix(['d1a','d1b','d2a','d2b'],seed+1);
  const held=mix(['h1','h2','h3','h4'],seed+2);
  const blocks=dev.map((id,i)=>{
    const ids=i%2?[held[i],id]:[id,held[i]];
    const jobs=[];
    for(let day=1;day<=4;day++){
      const order=day%2?ids:ids.slice().reverse();
      const pairs=order.map(id=>{
        const firstFresh=day===4||(day+i+Number(id[0]==='h'))%2===0;
        return (day===1?['shared']:firstFresh?['fresh','kept']:['kept','fresh']).map(arm=>({id,arm,day}));
      });
      for(let pos=0;pos<pairs[0].length;pos++)for(const pair of pairs)jobs.push(pair[pos]);
    }
    for(const id of ids)jobs.push({id,arm:'once',day:4});
    return {ids,jobs};
  });
  const front=[];
  for(const id of [...dev,...held])for(const arm of arms){
    for(const q of ['past','neutral'])front.push({id,arm,q});
    if(['fresh','kept'].includes(arm))front.push({id,arm,q:'past',again:true});
  }
  const jobs=blocks.flatMap(b=>b.jobs).concat(mix(front,seed+9));
  assert.equal(front.length,112);assert.equal(jobs.length,176);
  assert.equal(new Set(jobs.map(key)).size,176);
  const seen=new Set();
  for(const j of jobs){
    assert(!previous(j)||seen.has(previous(j)));
    seen.add(key(j));
  }
  return {seed,blocks,front:jobs.slice(-front.length)};
}

const seed22=2026122922;
function withoutLookup(req){
  const {role,instructions,prompt,tools}=req;
  assert.equal(role,'main');
  const sentence='可主动翻阅原话。';
  assert.equal(instructions.split(sentence).length,2);
  const parsed=JSON.parse(prompt),n=parsed.可回查至;
  assert(n>0);delete parsed.可回查至;
  assert.deepEqual(tools.map(t=>t.name),['read_history','set_destination','set_temperature']);
  const short=JSON.stringify(parsed);
  assert.equal(prompt,short.replace(',"主驾现在说":',',"可回查至":'+n+',"主驾现在说":'));
  return {role,instructions:instructions.replace(sentence,''),prompt:short,tools:tools.slice(1)};
}
function schedule22(plan){
  const jobs=plan.front.filter(j=>j.q==='past');
  let n=seed22;
  for(let i=jobs.length-1;i>0;i--){
    n=(Math.imul(1664525,n)+1013904223)>>>0;
    const j=Math.floor((n/4294967296)*(i+1));[jobs[i],jobs[j]]=[jobs[j],jobs[i]];
  }
  assert.equal(jobs.length,64);assert.equal(new Set(jobs.map(key)).size,64);
  for(const j of jobs)if(j.again)assert(['kept','fresh'].includes(j.arm));
  return jobs;
}

module.exports = {arms, rows, schedule, schedule22, key, previous, page, request, withoutLookup, lookup, grade, sourceLines};
