'use strict';
const assert=require('node:assert/strict');
const {choose,expand}=require('../bridge/replay.cjs'),prior=require('../bridge/baseline.cjs');
const {rows}=require('../echo/replay.cjs'),{verify}=require('../address/replay.cjs');
const repr=r=>'#'+r[0]+' '+r[2]+' '+r[3];
const len=s=>Array.from(s).length;
function terms(s,n){
  const units=[...s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')];
  return n===1?units:units.slice(1).map((c,i)=>units[i]+c);
}
function order(history,words,n){
  assert([1,2].includes(n));
  const k1=1.2,b=.75;
  const query=new Set(terms(words,n));
  const df=new Map(),lines=[];
  let length=0;
  for(const r of history){
    const ts=terms(r[3],n),tf=new Map();
    length+=ts.length;
    for(const t of ts)if(query.has(t))tf.set(t,(tf.get(t)??0)+1);
    for(const t of tf.keys())df.set(t,(df.get(t)??0)+1);
    lines.push({r,tf,size:ts.length});
  }
  if(!length)return [];
  const N=lines.length,mean=length/N;
  return lines.map(({r,tf,size})=>{
    let value=0;
    for(const t of query){
      const f=tf.get(t),d=df.get(t);
      if(!f)continue;
      const idf=Math.log(1+(N-d+.5)/(d+.5));
      value+=idf*f*(k1+1)/(f+k1*(1-b+b*size/mean));
    }
    return {r,value};
  }).filter(x=>x.value>0).sort((x,y)=>y.value-x.value||y.r[0]-x.r[0]).map(x=>x.r);
}
const method=n=>(old,tail,now,budget=300)=>{
  const best=order(old,now,n),selected=[];
  let used=0;
  for(const r of best){
    const cost=len(repr(r))+(selected.length?1:0);
    if(cost+used>budget)continue;
    selected.push(r);used+=cost;
  }
  selected.sort((a,b)=>a[0]-b[0]);
  return {ids:selected.map(r=>r[0]),brief:selected.map(repr).join('\n')};
};
function evaluate(){
  const methods={original:prior.pick,unigram:method(1),bigram:method(2)};
  const stories=require('../bridge/inputs.json').stories.concat(require('../echo/items.json').map(rows));
  const experiments=[];
  for(const story of stories)for(const q of story.asks){
    const cohort=story.study===17?'carry':story.study===19?(story.id.startsWith('home')&&q.q!=='other'?'address':'other'):'newStories';
    const name=story.id+'-'+(q.q??'ask');
    const {old,tail}=expand(story,[]);
    const trial={cohort,name,ask:q.ask,sources:q.ids};
    for(const [m,fn] of Object.entries(methods)){
      const v=choose(fn,old,tail,q.ask,300);
      trial[m]={ids:v.ids,chars:v.chars,full:q.ids.every(x=>v.ids.includes(x))};
    }
    experiments.push(trial);
  }
  assert.equal(experiments.length,28);
  const summary={};
  for(const c of ['address','other','carry','newStories']){
    const selected=experiments.filter(x=>x.cohort===c);
    assert.equal(selected.length,c==='address'?4:8);
    summary[c]={n:selected.length};
    for(const m of Object.keys(methods))summary[c][m]=selected.filter(x=>x[m].full).length;
    summary[c].gained=selected.filter(x=>x.unigram.full&&!x.original.full).map(x=>x.name);
    summary[c].lost=selected.filter(x=>!x.unigram.full&&x.original.full).map(x=>x.name);
  }
  const data=verify(require('../address/archive.json'),require('../address/records.json'),require('../address/verified.json'));
  const shadow=[];
  for(const x of data.rows.filter(r=>r.job.source==='absent')){
    const story=stories.find(s=>s.id===x.job.id);
    for(const read of x.metrics.reads.filter(v=>v.finding==='literal_mismatch'&&v.rows?.length===0)){
      const {from=1,to=story.history.length,contains}=read.args;
      const eligible=story.history.filter(r=>r[0]>=from&&r[0]<=to);
      assert(contains&&eligible.length>0&&!eligible.some(r=>r[3].includes(contains)));
      const observation={key:x.key,call:read.call,query:contains,from,to};
      for(const n of [1,2]){
        const ranked=order(eligible,contains,n).map(r=>r[0]);
        const rank=ranked.indexOf(1)+1;
        observation[n===1?'unigram':'bigram']={top:ranked.slice(0,20),rank:rank||null};
      }
      shadow.push(observation);
    }
  }
  const table=Object.fromEntries(['unigram','bigram'].map(m=>[m,[1,3,20].map(k=>shadow.filter(x=>x[m].top.slice(0,k).includes(1)).length)]));
  const follow=summary.address.unigram===4&&Object.values(summary).every(x=>x.unigram>=x.original);
  return {summary,experiments,shadow,table,follow};
}
function show(report){
  console.table(Object.fromEntries(Object.entries(report.summary).map(([name,{n,original,unigram,bigram}])=>[name,{n,original,unigram,bigram}])));
  console.log('Empty calls',report.shadow.length,'top 1/3/20',report.table,'candidate criterion',report.follow);
}
if(require.main===module){
  const result=evaluate();
  assert.deepEqual(result,require('./results.json'));
  if(process.argv[2]==='--shadow')console.log(JSON.stringify(result.shadow,null,2));
  else if(process.argv[2]==='--show'){
    const row=result.experiments.find(x=>x.name===process.argv[3]);assert(row);
    console.log(JSON.stringify(row,null,2));
  }else show(result);
}
module.exports={terms,order,method,evaluate,show};
