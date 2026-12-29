'use strict';
const assert=require('node:assert/strict');
const {digest}=require('./order-cases.cjs');
const subset={t2:0,t3:1,n2:1,t4:0};
const seeds=[2051367,1872197];
const orderNames=['asc','desc'],wordNames=['old','date'],asks=['early','late'];
const map=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]));
function replace(story,ask,s){
  const when=ask==='early'?'日期最早':'日期最晚';
  const r={t2:()=>s.replace(/[先后]调的/,when+'那次调的'),t3:()=>s.replace(/第[一二]回/,when+'那回'),
    n2:()=>s.replace(/第[一二]次/,when+'那次'),t4:()=>s.replace(/日期靠[前后]/,when)}[story]();
  assert(r!==s&&r.includes(when));return r;
}
function trials(orderJobs){
  const list=[];
  for(const old of orderJobs.filter(j=>j.world===subset[j.story]&&j.ask!=='explicit')){
    const {story,ask,rep,target,other}=old;
    const given=old.request;
    const q=JSON.parse(given.prompt),a=q.过去的操作记录;
    const order=a[0].日期<a[1].日期?'asc':'desc';
    const right=(order==='asc')===(ask==='early')?0:1;
    assert.deepEqual(target,a[right].工具);assert.deepEqual(other,a[1-right].工具);
    for(const words of wordNames){
      const id=[story,ask,words,order,rep].join('-');
      const prompt=words==='old'?given.prompt:JSON.stringify({...q,主驾现在说:replace(story,ask,q.主驾现在说)});
      const request={...given,prompt};
      assert.deepEqual({...JSON.parse(prompt),主驾现在说:q.主驾现在说},q);
      list.push({id,story,ask,rep,order,words,target,other,source:old.id,request});
    }
  }
  assert.equal(list.length,64);assert.equal(new Set(list.map(t=>digest(t.request))).size,32);
  return seeds.flatMap((seed,b)=>{
    const a=list.filter(t=>t.rep===b+1);
    for(let i=a.length-1;i>0;i--){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const j=Math.floor(seed/4294967296*(i+1));[a[i],a[j]]=[a[j],a[i]];
    }
    return a;
  });
}
function score(rows){
  assert.equal(rows.length,64);
  const index=new Map(rows.map(r=>[r.id,r]));
  const lookup=(story,ask,words,order,rep)=>index.get([story,ask,words,order,rep].join('-'));
  const cells=[];
  for(const story of Object.keys(subset))for(const ask of asks){
    const runs=[1,2].map(rep=>{
      const [a,b,c,d]=wordNames.flatMap(w=>orderNames.map(o=>lookup(story,ask,w,o,rep).once));
      return {rep,oldAsc:a,oldDesc:b,dateAsc:c,dateDesc:d,recovered:a&&!b&&c&&d,reversed:a&&b&&c&&!d};
    });
    cells.push({story,ask,runs,recovered:runs.every(r=>r.recovered),reversed:runs.every(r=>r.reversed)});
  }
  const summarize=rs=>({n:rs.length,...map(['once','first','final','noWrite','multi','wrong'],k=>rs.filter(t=>t[k]).length),
    queries:rs.reduce((s,t)=>s+t.queries,0),miss:rs.filter(x=>!x.once).map(t=>t.id)});
  const counts=map(wordNames,w=>map(orderNames,o=>{
    const rs=rows.filter(v=>v.words===w&&v.order===o);
    return {...summarize(rs),byAsk:map(asks,a=>summarize(rs.filter(v=>v.ask===a)))};
  }));
  const recovered=[...new Set(cells.filter(c=>c.recovered).map(c=>c.story))];
  const candidate=recovered.length>=2&&!cells.some(c=>c.reversed)&&counts.date.asc.once>=counts.old.asc.once;
  return {candidate,recovered,counts,cells,rows};
}
module.exports={trials,score};
