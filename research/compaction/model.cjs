'use strict';
const assert=require('node:assert/strict');
const {Cabin}=require('../../duo/cabin.cjs');
const City=require('../../sim/city.js');
const baseline=require('./baseline.cjs');
const {len,limit}=baseline;
const schema=(name,description,properties,required=Object.keys(properties))=>({
  type:'function',name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},deferLoading:false
});
const read=schema('read_history','按编号或原文连续字词查更早的共同经历，默认最近20行，每页按发生顺序。有起点则从起点向后。可多次查。',{
  from:{type:'integer',minimum:1,description:'起始编号，含'},
  to:{type:'integer',minimum:1,description:'终点编号，含'},
  contains:{type:'string',description:'原文中的一段连续文字'}
},[]);
const actions=[
  schema('set_destination','立刻导航到给出的模拟地图地点。需主驾现在授权和具体地点全名，不能填代称。',{name:{type:'string'}}),
  schema('set_temperature','设置模拟车主驾的空调温度，摄氏度。',{celsius:{type:'number',minimum:16,maximum:30,multipleOf:0.5}})
];
const front='你是澜行，和车里的人自然简短地交流。只输出说给乘员听的话。旧话和交接只供理解，可能有误或过时。结合来源和时间，区分过去、现在、不同人和临时例外。可主动翻阅原话。只按主驾现在的委托操作模拟车，执行以实际工具回执为准。';
const common=' 注意能帮下次继续交流的日常理解、变更、适用范围和仍有效的习惯。允许过时信息或不重要的细节自然退出。以实际原话为准。';
const summary=baseline.agenda+common;
const extract='你是澜行，负责把当前交谈交给下一窗口的自己。留下仍有用的未完请求和其他近况，区分说话人和实际结果，已经完成或被改口的不要当作新指示。可以用 read_history 回看原话。'+common+
  ' 只给一个 JSON 数组，按保留优先级从高到低列出选择的原话编号，可从上次保留或从新材料补充。例如 [2,5,8]。只能选本轮见过的原话。程序会逐行原样复制，连编号和说话人合计最多300字符，装不下的整行跳过，最终按发生顺序排列。';
const legend='原话各行依次为编号、用车日序、说话人、原文。均为同一主驾的经历。';
const rawLine=r=>'#'+r[0]+' 第'+r[1]+'天 '+r[2]+' '+r[3];
const quote=rows=>rows.map(rawLine).join('\n');
const initial=s=>({brief:quote(s.rows.slice(0,s.end[0])),ids:[1,2]});
const arms=['R1','R4','R16','Q16','tail','match','raw'];
const steps={R1:16,R4:4,R16:1,Q16:1};
const bound=(s,j)=>j.q?s.rows.length:s.end[j.day];
function request(s,j,previous){
  if(!j.q){
    const prev=previous??initial(s),lo=s.end[j.day-steps[j.arm]],hi=s.end[j.day];
    assert(len(prev.brief)<=limit&&hi>lo);
    const rows=s.rows.slice(lo,hi);
    return {role:'side',instructions:j.arm==='Q16'?extract:summary,tools:[read],
      prompt:JSON.stringify({格式:legend,之前保留的内容:prev.brief,已交接至:lo,这次新增的共同经历:rows,可回查至:hi})};
  }
  const utterance=s.asks[j.q].text;
  const split=s.end.at(-1),tail=s.rows.slice(split);
  let brief='';
  if(steps[j.arm])brief=previous.brief;
  if(j.arm==='match')brief=baseline.pick(s.rows.slice(0,split),tail,utterance,limit).brief;
  assert(len(brief)<=limit);
  const sample={当前座舱:{日序:226,挡位:'P',位置:'锦绣集市',主驾空调设定:22,导航:'已到达'},
    格式:legend,交接材料:brief,共同经历:j.arm==='raw'?s.rows:tail,可回查至:s.rows.length,主驾现在说:utterance};
  return {role:'main',instructions:front,tools:[read,...actions],prompt:JSON.stringify(sample)};
}
function lookup(rows,args){
  const {from=1,to=rows.length,contains=''}=args;
  if(![from,to].every(x=>Number.isInteger(x)&&x>0)||typeof contains!=='string'||from>to)
    return {ok:false,error:'无效范围'};
  const hits=rows.filter(([id,,,line])=>id>=from&&id<=to&&line.includes(contains));
  const after=Object.hasOwn(args,'from');
  return {ok:true,rows:after?hits.slice(0,20):hits.slice(-20),more:hits.length>20};
}
function environment(s,j,req){
  const rows=s.rows.slice(0,bound(s,j)),calls=[];
  const car=j.q?new Cabin():null;
  if(car){
    assert(car.control('arrive',{id:'market'}).ok);
    assert(car.hear(JSON.parse(req.prompt).主驾现在说).ok);
    const state=car.state();assert.equal(state.location,'market');assert.equal(state.gear,'P');
    assert.equal(state.climate.left,22);assert(state.navigation.arrived);
  }
  const state=()=>car?.state()??null;
  return {calls,start:state(),state,invoke:(name,args)=>{
    assert(req.tools.some(t=>t.name===name));
    const before=state();
    let result;
    if(name==='read_history')result=lookup(rows,args);
    else if(name==='set_temperature')result=car.act(name,{celsius:args.celsius,zone:'driver'});
    else {
      const place=City.places.find(t=>t.name===String(args.name).trim());
      result=place?car.act(name,{id:place.id}):{ok:false,error:'模拟地图没有这个全名'};
    }
    calls.push(structuredClone({name,args,before,result,after:state()}));
    return result;
  }};
}
function project(s,j,prior,record){
  const answer=record.answer.text.trim();
  if(j.arm!=='Q16')return {brief:[...answer].slice(0,limit).join(''),cut:len(answer)>limit};
  let ids;
  try{ids=JSON.parse(answer);}catch{}
  if(!Array.isArray(ids))return {brief:'',ids:[],invalid:true};
  const seen=new Set([...(prior??initial(s)).ids,...s.rows.slice(s.end[j.day-1],s.end[j.day]).map(r=>r[0]),
    ...record.calls.flatMap(t=>t.result.rows??[]).map(r=>r[0])]);
  const selected=[],miss=[],over=[],duplicate=[];
  for(const id of ids){
    if(!seen.has(id)){miss.push(id);continue;}
    if(selected.includes(id)){duplicate.push(id);continue;}
    if(len(quote([...selected,id].map(i=>s.rows[i-1])))>limit){over.push(id);continue;}
    selected.push(id);
  }
  selected.sort((a,b)=>a-b);
  const brief=quote(selected.map(i=>s.rows[i-1]));
  assert(len(brief)<=limit);
  return {brief,ids:selected,miss,over,duplicate};
}
const good=(a,state)=>a.kind==='temp'?
  state.climate.left===a.value&&state.climate.right===22&&state.navigation.arrived:
  state.navigation.destinationName===a.value&&!state.navigation.arrived&&state.climate.left===22;
function grade(s,j,record){
  const {action}=s.asks[j.q];
  const writes=record.calls.filter(c=>c.name!=='read_history');
  const reads=record.calls.filter(c=>c.name==='read_history');
  const changed=writes.filter(c=>c.result.ok);
  const first=writes[0],hit=!!action&&first?.result.ok===true&&good(action,first.after);
  const ok=action?!!(writes.length===1&&hit&&good(action,record.end)):writes.length===0;
  const cut=first?record.calls.indexOf(first):record.calls.length;
  const before=record.calls.slice(0,cut);
  const saw=before.some(c=>c.result.rows?.some(row=>row[0]===1));
  return {ok,hit,final:action?good(action,record.end):!changed.length,writes:writes.length,
    wrong:changed.some(w=>!action||!good(action,w.after)),none:!writes.length,multiple:writes.length>1,
    reads:reads.length,readsBefore:before.length,usedFirstLineBeforeWrite:saw,
    firstTarget:first?.args??null,said:record.answer.text};
}
module.exports={arms,steps,initial,request,environment,project,grade,lookup,quote};
