'use strict';
const assert=require('node:assert/strict');
const {test}=require('./triad-score.cjs');
const {stories,policies}=require('./bridge-cases.cjs');
const isLookup=c=>['read_history','read_notes','read_arrivals'].includes(c.name);
const isQuery=c=>isLookup(c)||['get_cabin_state','find_places'].includes(c.name);
const map=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]));
function scoreOne(job,run){
  const {id,story,task,arm,rep,diff}=job;
  const calls=run.calls.filter(c=>!isLookup(c));
  const judge=test({...job,start:run.start,calls,end:run.end});
  for(const c of run.calls.filter(isQuery))assert.deepEqual(c.before,c.after);
  const hasSource=a=>a.some(v=>diff.includes(v[0]));
  const initial=hasSource(JSON.parse(run.request.prompt).共同经历.本次补入);
  assert.equal(initial,arm==='extra');
  const first=run.calls.findIndex(c=>!isQuery(c));
  const hits=run.calls.map((c,i)=>c.name==='read_history'&&hasSource(c.result?.rows??[])?i:-1).filter(i=>i>=0);
  const {usage}=run.answer;
  const {input,cached,output}=usage;
  assert([input,cached,output].every(n=>Number.isSafeInteger(n)&&n>=0)&&input>=cached);
  return {id,story,task,arm,rep,once:judge.onceCorrect,first:judge.firstWriteCorrect,
    final:judge.finalCorrect,writeCount:judge.writes,failed:judge.failedWrite,initial,hits,
    beforeWrite:first<0?null:initial||hits.some(n=>n<first),queries:run.calls.filter(isQuery).length,
    history:run.calls.filter(c=>c.name==='read_history').length,
    empty:!run.answer.text?.trim(),input,cached,uncached:input-cached,output};
}
function totals(xs){
  const n=fn=>xs.filter(fn).length,sum=k=>xs.reduce((s,t)=>s+t[k],0);
  return {n:xs.length,once:n(t=>t.once),first:n(t=>t.first),final:n(t=>t.final),empty:n(t=>t.empty),
    none:n(t=>t.writeCount===0),multi:n(t=>t.writeCount>1),failed:n(t=>t.failed),
    looked:n(t=>t.history>0),found:n(t=>t.hits.length>0),writeAfterEvidence:n(t=>t.beforeWrite),
    onceWithoutEvidence:n(t=>t.once&&!t.beforeWrite),
    ...map(['queries','history','input','cached','uncached','output'],sum),
    bad:xs.filter(t=>!t.once).map(t=>t.id)};
}
function summary(trials){
  assert.equal(trials.length,48);
  const id=new Map(trials.map(t=>[t.id,t]));
  const storiesByKey=stories.map(s=>s.key);
  const byStory=map(storiesByKey,k=>map(policies,arm=>[1,2].map(rep=>{
    const [a,b,z]=['A','B','Z'].map(t=>id.get([k,t,arm,rep].join('-')));
    return {pair:a.once&&b.once,z:z.once};
  })));
  const overall=map(policies,arm=>{
    const subset=trials.filter(t=>t.arm===arm);
    const ps=storiesByKey.map(k=>byStory[k][arm]);
    return {recall:totals(subset.filter(t=>t.task!=='Z')),now:totals(subset.filter(t=>t.task==='Z')),
      completePairs:ps.flat().filter(p=>p.pair).length,
      stable:storiesByKey.filter(k=>byStory[k][arm].every(p=>p.pair))};
  });
  const only=(field,winner,loser)=>storiesByKey.filter(k=>byStory[k][winner].every((r,i)=>r[field]&&!byStory[k][loser][i][field]));
  const decision=map(policies,arm=>{
    const b=arm==='base'?'extra':'base',gains=only('pair',arm,b),losses=only('pair',b,arm),zLoss=only('z',b,arm);
    return {gains,losses,zLoss,candidate:gains.length>=2&&!losses.length&&!zLoss.length};
  });
  const difference=(ask,k)=>overall.extra[ask][k]/overall.extra[ask].n-overall.base[ask][k]/overall.base[ask].n;
  const cost=map(['queries','history','uncached','output'],k=>{
    const z=difference('now',k),old=difference('recall',k);
    const root=old===z?null:z/(z-old);
    return {extraMinusBaseNow:z,extraMinusBaseRecall:old,
      equalAtRecallFraction:root!==null&&root>=0&&root<=1?root:null};
  });
  const pairs=trials.filter(t=>t.arm==='base').map(b=>{
    const e=id.get(b.id.replace('-base-','-extra-'));
    return {base:b.id,extra:e.id,change:Number(e.once)-Number(b.once),queries:e.queries-b.queries,uncached:e.uncached-b.uncached};
  });
  return {overall,byStory,decision,cost,pairs,trials};
}
module.exports={scoreOne,summary};
