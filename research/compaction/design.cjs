'use strict';
const assert=require('node:assert/strict');
const M=require('./model.cjs'),stories=require('./story.cjs').cases();
const id=j=>[j.id,j.arm,j.q??('s'+j.day)].join('-')+(j.again?'-again':'');
const seed=2026122919;
function mix(rows,random){
  rows=rows.slice();
  for(let i=rows.length-1;i>0;i--){
    random=(Math.imul(random,1664525)+1013904223)>>>0;
    const j=Math.floor((i+1)*random/4294967296);
    [rows[i],rows[j]]=[rows[j],rows[i]];
  }
  return rows;
}
function plan(){
  const side=[],front=[];
  for(let day=1;day<=16;day++){
    const dayJobs=[];
    for(const s of stories)for(const [arm,step] of Object.entries(M.steps))
      if(day%step===0)dayJobs.push({id:s.id,arm,day});
    side.push(...mix(dayJobs,seed+day));
  }
  for(const s of stories)for(const arm of M.arms)for(const q of Object.keys(s.asks))front.push({id:s.id,arm,q});
  assert.equal(side.length,148);assert.equal(front.length,140);
  const jobs=side.concat(mix(front,seed));
  assert.equal(new Set(jobs.map(id)).size,288);
  return jobs;
}
function repeat(rows){
  const jobs=[];
  for(const s of stories)for(const q of ['now','past']){
    const pair=['R1','R16'].map(arm=>rows.find(r=>r.id===s.id&&r.arm===arm&&r.q===q));
    if(pair[0].score.ok!==pair[1].score.ok)for(const r of pair)jobs.push({id:s.id,q,arm:r.arm,again:true});
  }
  assert(jobs.length<=16);
  return mix(jobs,seed+100);
}
function prior(j){
  if(!M.steps[j.arm])return null;
  const n=j.q?16:j.day-M.steps[j.arm];
  return n?id({id:j.id,day:n,arm:j.arm}):null;
}
module.exports={id,stories,plan,repeat,prior,seed};
