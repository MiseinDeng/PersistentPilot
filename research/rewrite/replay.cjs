'use strict';
// The decision to reuse a reply uses only visible inputs and the tool environment.
const assert=require('node:assert/strict');
const hash=o=>require('node:crypto').createHash('sha256').update(JSON.stringify(o)).digest('hex');
const {group}=require('../archive/read.cjs');
const U=require('../windows/mechanics.cjs');
const {templates}=require('../windows/data/protocol.json');
const D=require('./design.cjs'),stories=require('./stories.json'),ref=require('./reference.json');
const {all,guided,labels,logical,branch,expected}=D;
const before={气温设定:{主驾:22,副驾:22},开关:{音乐播放:true,导航语音:true,后排阅读灯:true}};
function rebuild(){
  const calls=new Map(group('updates').map(r=>[r.key,r]));
  const aliases={},notes={},routes={},starts={},outcomes=[],memo=new Map();
  const stages=D.plan(stories);
  assert.equal(hash(stages),ref.plan);
  function send(key,id,request,f,rows){
    const stamp=hash([id,request,f,rows]);
    assert(!Object.hasOwn(aliases,key));
    if(!memo.has(stamp))memo.set(stamp,key);
    const source=aliases[key]=memo.get(stamp);
    const r=calls.get(source);
    assert(r,source);
    assert.equal(r.info.stamp,stamp,key);
    const view={rows,through:f.through};
    U.verifyEffects(r,request,ref.limits,view,{...f,rows},f.style);
    return r;
  }
  for(const {id,group:name,wrongWord,writers,asks} of stages){
    const t=stories.find(s=>s.id===id),auto=name!=='guided',arms=auto?all:guided;
    const init=id+'-'+D.typeName[name],base=D.seed(t,wrongWord);
    const rows=U.toRows([...t.base,...t.change,...t.later,t.tail]);
    assert.equal(rows.length,26);
    starts[init]=base;
    const current=Object.fromEntries(arms.map(a=>[a,base]));
    const paths=Object.fromEntries(arms.map(a=>[a,[]]));
    for(const [stage,order] of writers.entries()){
      const visible=rows.slice(0,stage?24:16),f={through:visible.length,style:'side'};
      const trueScope=stage===0?[labels[t.which]]:[];
      let scope=trueScope;
      const gate=init+'-route'+stage;
      if(auto){
        const result=D.route(send(gate,id,D.routeRequest(visible),f,visible).answer.text);
        scope=result.scope;
        routes[gate]={...result,trueScope,id,group:name,stage};
      }
      for(const arm of order){
        const key=logical(id,name,arm)+'-w'+stage;
        const routed=['b','c','d'].includes(arm);
        if(auto&&routed)paths[arm].push(gate);
        const marks=auto&&!routed?null:scope;
        const prior=current[arm];
        const r=send(key,id,D.writer(arm,visible,prior,marks),f,visible);
        const page=D.project(arm,marks,prior,r.answer.text);
        const unchanged=prior.items.map((x,i)=>x===page.items[i]);
        notes[key]={id,group:name,arm,stage,scope:marks,trueScope,unchanged,...page};
        current[arm]=page;
        paths[arm].push(key);
      }
    }
    for(const {j,order} of asks){
      const now=j===2?t.aside:t.cues[j],f={style:'live',through:rows.length,cut:24,now};
      for(const arm of order){
        const key=logical(id,name,arm)+'-q'+j;
        const req=U.frontRequest(templates,'live',before,{...f,rows},current[arm].brief);
        const r=send(key,id,req,f,rows);
        outcomes.push({id,group:name,arm,key,j,branch:branch(t,j),
          ...U.judge(r,expected(t,j)),reply:r.answer.text,path:[...paths[arm],key]});
      }
    }
  }
  assert.equal(calls.size,ref.keys);
  assert.equal(memo.size,calls.size);
  const rebuilt={aliases,starts,routes,notes,outcomes};
  for(const [name,rows] of Object.entries(rebuilt))assert.equal(hash(rows),ref.elements[name],name);
  return {...rebuilt,calls};
}
function summarize(data){
  const {aliases,calls,outcomes,notes}=data;
  const price=key=>{
    const {input,output}=calls.get(aliases[key]).answer.usage;
    assert(Number.isFinite(input)&&Number.isFinite(output));
    return input+output;
  };
  const summary={},byStory={};
  for(const arm of all){
    const xs=outcomes.filter(x=>x.group==='auto'&&x.arm===arm&&x.j!==2);
    const perStory=Object.fromEntries(stories.map(t=>[t.id,xs.filter(x=>x.id===t.id&&x.pass).length]));
    let twice=0;
    for(const {id} of stories){
      const pages=[0,1].map(i=>notes[logical(id,'auto',arm)+'-w'+i]);
      for(const j of [0,1])if(pages.every(p=>!p.unchanged[j]))twice++;
    }
    const stats={correct:xs.filter(x=>x.pass).length,both:Object.values(perStory).filter(n=>n===2).length,
      cancelled:xs.filter(x=>x.branch==='cancel'&&x.writes.length>0).length,
      missed:xs.filter(x=>x.expected&&!x.writes.length).length,
      cost:xs.flatMap(x=>x.path).reduce((a,key)=>a+price(key),0)/xs.length,
      failed:xs.filter(x=>!x.pass).map(x=>x.key)};
    assert.deepEqual(stats,ref.metrics[arm],arm);
    summary[arm]={...stats,twice};byStory[arm]=perStory;
  }
  const diffs=stories.map(t=>byStory.h[t.id]-byStory.a[t.id]);
  const wins=diffs.filter(x=>x>0).length,losses=diffs.filter(x=>x<0).length;
  const n=wins+losses;
  let cumulative=1,combination=1;
  for(let i=1;i<=Math.min(wins,losses);i++){
    combination=combination*(n+1-i)/i;cumulative+=combination;
  }
  return {summary,byStory,primary:{comparison:'H vs A',wins,losses,ties:diffs.length-n,
    twoSidedSign:Math.min(1,2*cumulative/2**n)}};
}
function main(argv){
  const data=rebuild();
  const stats=summarize(data);
  if(argv[0]==='--json')return console.log(JSON.stringify(stats,null,2));
  if(argv[0]==='--case'){
    const row=data.outcomes.find(x=>x.key===argv[1]);
    assert(row,'Provide a front-end case, e.g. e7-u-h-q0');
    const input=stories.find(t=>t.id===row.id);
    const path=row.path.map(key=>({logical:key,choice:data.notes[key]??data.routes[key],
      record:data.calls.get(data.aliases[key])}));
    return console.log(JSON.stringify({input,initial:data.starts[row.id+'-'+D.typeName[row.group]],path,row},null,2));
  }
  assert(!argv.length);
  console.log('Physical calls',data.calls.size,'logical calls',Object.keys(data.aliases).length,'scored endpoints',data.outcomes.length);
  console.table(Object.entries(stats.summary).map(([arm,{correct,both,cancelled,missed,cost,twice}])=>
    ({arm,'每次都改字 /48':twice,'操作 /48':correct,'两件都对 /24':both,'撤销仍写 /12':cancelled,'漏办 /36':missed,'每条路径 token':Math.round(cost)})));
  console.log(stats.primary);
}
if(require.main===module)main(process.argv.slice(2));
module.exports={rebuild,summarize};
