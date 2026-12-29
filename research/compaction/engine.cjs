'use strict';
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {stories,id,plan,repeat,prior}=require('./design.cjs');
const M=require('./model.cjs');
const {analyze}=require('./analysis.cjs');
const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const trace=env=>({start:env.start,calls:env.calls,end:env.state()});
const answerOf=r=>({text:r.text,usage:r.usage});
const story=j=>stories.find(s=>s.id===j.id);
function select(target){
  const jobs=plan();
  if(target==='all')return jobs;
  const q=jobs.find(j=>id(j)===target&&j.q);
  assert(q,'Choose an initial front question from --list or use all.');
  return jobs.filter(j=>j===q||(!j.q&&j.arm===q.arm&&j.id===q.id));
}
function prepare(j,pages){
  const key=id(j),prev=prior(j),s=story(j);
  if(prev)assert(Object.hasOwn(pages,prev),'Missing page '+prev);
  const request=M.request(s,j,pages[prev]);
  return {request,env:M.environment(s,j,request),key,prev,s};
}
function evaluate(j,prepared,pages,item){
  const {key,prev,env,s,request}=prepared;
  const {start,calls,end}=trace(env);
  const record={request,answer:answerOf(item),start,calls,end};
  const base={...j,key,prev,req:hash(request),usage:item.usage,ms:item.ms,firstMs:item.firstMs,
    reads:calls.filter(c=>c.name==='read_history').length};
  const row=j.q?{...base,score:M.grade(s,j,record)}:
    {...base,page:pages[key]=M.project(s,j,pages[prev],record)};
  return {record,row};
}
function encode(prepared,answer,elapsed){
  const {key,env,request}=prepared;
  const {input=null,output=null,cached=null}=answer.usage??{};
  const {elapsedMs,started,firstTextAt}=answer.meta??{};
  const first=Date.parse(firstTextAt)-Date.parse(started);
  return {key,request:hash(request),text:answer.text,actions:env.calls.map(({name,args})=>({name,args})),
    execution:hash(trace(env)),usage:{input,output,cached},ms:elapsedMs??elapsed,firstMs:Number.isFinite(first)?first:null};
}
function replay(items,target='all'){
  const pages={},records=new Map(),rows=[],jobs=select(target);
  for(const j of jobs){
    const p=prepare(j,pages),item=items[rows.length];
    assert.equal(item?.key,p.key,'Call order / missing response');
    assert.equal(hash(p.request),item.request,'Changed input '+p.key);
    for(const c of item.actions)p.env.invoke(c.name,c.args);
    assert.equal(hash(trace(p.env)),item.execution,'Changed tool result or car state '+p.key);
    const {record,row}=evaluate(j,p,pages,item);
    assert.equal(hash(row.score??row.page),item.result,'Changed score or handoff '+p.key);
    rows.push(row);
    records.set(p.key,record);
    if(rows.length===288)jobs.push(...repeat(rows));
  }
  assert.equal(items.length,rows.length,'Unused rows');
  const results={turns:rows.length,rows};
  const read=k=>k==='results'?results:records.get(k.slice(4));
  const analysis=target==='all'?analyze({stories,read}):null;
  return {results,records,analysis};
}
function summary(analysis){
  return Object.fromEntries(Object.entries(analysis.arms).map(([k,a])=>[k,{...a.history,
    both:a.both,other:a.byAsk.other.ok,direct:a.byAsk.direct.ok,quiet:a.byAsk.quiet.ok}]));
}
function report(data){
  if(!data.analysis){
    const row=data.results.rows.at(-1);
    console.log(JSON.stringify({key:row.key,turns:data.results.turns,score:row.score},null,2));
    return;
  }
  const rows=Object.entries(summary(data.analysis)).map(([arm,a])=>({arm,
    '过去及现在 /8':a.ok,'两边都对 /4':a.both,'错写':a.wrong,'未写':a.none,'没先查就办对':a.withoutLookup,
    '查档次数':a.queries,'近期 /4':a.other,'明示 /4':a.direct,'闲聊 /4':a.quiet}));
  console.table(rows);
  console.log(data.results.turns+' turns verified, including '+(data.results.turns-288)+' diagnostic repeats.');
}
module.exports={hash,select,prepare,encode,evaluate,replay,summary,report};
