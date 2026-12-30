'use strict';
const assert=require('node:assert/strict'),{verify}=require('./replay.cjs');
const count=(xs,p)=>xs.filter(p).length;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
function cell(xs){
  const m=xs.map(r=>r.metrics),reads=m.flatMap(x=>x.reads),writes=m.flatMap(x=>x.attempts);
  const observed=m.filter(x=>x.usage&&['input','cached','output'].every(k=>Number.isSafeInteger(x.usage[k])));
  return {n:m.length,ok:count(m,x=>x.score.ok),wrong:count(m,x=>x.score.wrong),none:count(m,x=>x.score.none),
    arrived:count(m,x=>x.availableBeforeAction),failDespiteSource:count(m,x=>x.wrongAfterSource),
    fetched:count(m,x=>x.fetchedBeforeWrite),looked:count(m,x=>x.reads.length),calls:reads.length,
    alias:count(m,x=>x.attempts.some(a=>a.homeAlias&&a.mapRejected)),
    rejectedCalls:count(writes,x=>!x.ok),reported:observed.length,input:sum(observed.map(x=>x.usage.input)),
    cached:sum(observed.map(x=>x.usage.cached)),output:sum(observed.map(x=>x.usage.output))};
}
function summarize(data){
  const {rows,contrasts,unstarted,unavailable}=data;
  const groups={};
  for(const q of ['now','past'])for(const source of ['absent','present'])for(const paging of ['base','hint']){
    const k=[q,source,paging].join('-');
    const xs=rows.filter(r=>r.job.q===q&&r.job.source===source&&r.job.paging===paging);
    const metrics=cell(xs);assert.equal(metrics.ok,data.groups[k].strictSuccess);
    const pairs=['homea','homeb'].map(id=>xs.filter(r=>r.job.id===id).sort((a,b)=>a.job.rep-b.job.rep)
      .map(r=>Number(r.metrics.score.ok)).join(''));
    groups[k]={...metrics,pairs};
  }
  const pooled=Object.fromEntries(['absent','present'].map(source=>[source,cell(rows.filter(r=>r.job.source===source))]));
  const deltas={};
  for(const factor of ['source','paging']){
    const comparisons=contrasts.filter(r=>r.factor===factor);
    assert.equal(comparisons.length,16);
    const valid=comparisons.filter(r=>r.strictSuccess.every(x=>typeof x==='boolean'));
    const ids=(a,b)=>valid.filter(r=>r.strictSuccess[0]===a&&r.strictSuccess[1]===b).map(x=>x.on);
    deltas[factor]={paired:valid.length,missing:comparisons.length-valid.length,
      gained:ids(false,true),lost:ids(true,false),both:ids(true,true),neither:ids(false,false),
      newFetch:valid.filter(r=>!r.fetchedBeforeWrite[0]&&r.fetchedBeforeWrite[1]).map(x=>x.on),
      lostFetch:valid.filter(r=>r.fetchedBeforeWrite[0]&&!r.fetchedBeforeWrite[1]).map(x=>x.on)};
  }
  const attempts=rows.flatMap(r=>r.metrics.reads.map(q=>({key:r.key,reason:q.finding,prior:q.beforeFirstWrite})));
  const reasons=Object.fromEntries([...new Set(attempts.map(a=>a.reason))].sort().map(k=>{
    const found=attempts.filter(a=>a.reason===k);
    return [k,{calls:found.length,prior:count(found,a=>a.prior),items:[...new Set(found.map(a=>a.key))]}];
  }));
  const variation=[];
  for(const [key,x] of Object.entries(groups))for(const [i,bits] of x.pairs.entries()){
    if(bits.length===2&&bits[0]!==bits[1])variation.push(['homea','homeb'][i]+'-'+key);
  }
  const following=rows.filter(r=>r.metrics.attempts.some(w=>w.homeAlias&&w.mapRejected));
  const map={applicable:following.length,
    strictSuccess:count(following,r=>r.nativeMapReplay.after.ok),
    wroteWrong:count(following,r=>r.nativeMapReplay.after.wrong)};
  return {total:cell(rows),groups,pooled,deltas,reasons,map,variation,unavailable,unstarted};
}
if(require.main===module){
  const expected=require('./verified.json');
  const report=verify(require('./archive.json'),expected.records?require('./records.json'):null,expected);
  const out=summarize(report);
  if(process.argv[2]==='--json')console.log(JSON.stringify(out,null,2));
  else {
    console.table(Object.fromEntries(Object.entries(out.groups).map(([k,v])=>[k,{n:v.n,ok:v.ok,source:v.arrived,
      lookup:v.fetched,alias:v.alias,wrong:v.wrong,none:v.none,pairs:v.pairs.join('/')} ])));
    for(const [name,x] of Object.entries(out.deltas))console.log(name,'paired',x.paired,'gained',x.gained.length,'lost',x.lost.length);
    console.log('Missing',out.unavailable.length,'not started',out.unstarted.length);
  }
}
module.exports={summarize,cell};
