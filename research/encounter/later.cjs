'use strict';
const assert=require('node:assert/strict');
const {drivers,load,clocks,catalogue,digest}=require('./roads.cjs');
const {controls,stored,maintain,setup,openedByKnownPairs}=require('./remember.cjs');
const methods=['first',...controls,...stored,'privileged'];
const has=(links,pair)=>links.some(([a,b])=>a===pair[0]&&b===pair[1]);
function summarize(cases){
  const result={};
  for(const name of methods){
    const hits=cases.filter(t=>t.pages[name].both);
    const ok=hits.map(t=>t.id),byDriver=drivers.map(d=>hits.filter(t=>t.driver===d).length);
    result[name]={ok,byDriver,tokens:cases.reduce((s,t)=>s+t.pages[name].tokens,0)};
  }
  const best=Math.max(...controls.map(k=>result[k].ok.length));
  const top=controls.filter(k=>result[k].ok.length===best);
  const vs={};
  for(const k of [...stored,'privileged']){
    vs[k]={};
    for(const key of top){
      const a=result[k].ok,b=result[key].ok,extra=a.filter(v=>!b.includes(v)),lose=b.filter(v=>!a.includes(v));
      const people=new Set(cases.filter(t=>extra.includes(t.id)).map(t=>t.driver)).size;
      vs[k][key]={extra,lose,delta:a.length-b.length,people,reachesGate:a.length-b.length>=3&&people>=2};
    }
  }
  const rootSplit=[0,1,2].map(n=>cases.filter(t=>t.visibleRoots===n).map(t=>t.id));
  return {result,rootSplit,best,top,vs};
}
function supply(history){
  const rates=clocks,units=catalogue().filter(t=>t.name==='mixed');
  const outputs=[],cases=[],meter=new Map();
  for(const u of units){
    const events=history.find(t=>t.key===u.key).events;
    const cost=rates[u.key].tokens,links=maintain(u.rows,events);
    const ask=setup(u.rows,cost,links);
    const queries=load(u.driver).stories.map(t=>t.query);
    const regular=queries.map(ask);
    // This knowledge was unavailable to the preceding search.
    const privileged=u.targets.map(t=>t.ids).filter(t=>has(links.all,t));
    assert.deepEqual(privileged,u.targets.filter(t=>events[t.ds[2]-1].pages.separate[256].ids.includes(t.ids[0])).map(t=>t.ids));
    outputs.push({key:u.key,links,privileged});
    for(const [i,r] of regular.entries()){
      const targets=u.targets[i].ids;
      const helped=openedByKnownPairs(r,cost,privileged);
      const raw={first:r.first,...r.pages,privileged:helped};
      const pages={};
      for(const name of methods){
        const p=raw[name],single=name==='first'||name==='flat';
        assert.ok(p.tokens<=(name==='flat'?512:256));
        assert.ok(p.ids.every((n,j)=>n>0&&n<=u.rows.length&&(!j||n>p.ids[j-1])));
        assert.equal(p.tokens,p.ids.reduce((s,n)=>s+cost[n-1],0));
        meter.set(JSON.stringify([u.key,p.ids]),[u.key,p.ids,p.tokens]);
        const ids=single?p.ids:[...r.first.ids,...p.ids];
        assert.equal(ids.length,new Set(ids).size);
        for(const [a,b] of p.opened??[]){
          assert.ok(r.roots.includes(a)&&ids.includes(a)&&p.ids.includes(b));
          if(stored.includes(name)||name==='privileged'){
            const data=name==='privileged'?privileged:links[name];
            assert.ok(has(data,[Math.min(a,b),Math.max(a,b)]));
          }
        }
        pages[name]={ids,both:targets.every(n=>ids.includes(n)),tokens:p.tokens+(single?0:r.first.tokens),
          supplement:single?null:p};
      }
      const paired=Object.fromEntries(stored.map(n=>[n,has(links[n],targets)]));
      cases.push({id:u.driver+(i+1),driver:u.driver,query:queries[i],targets,paired,roots:r.roots,
        visibleRoots:targets.filter(n=>r.roots.includes(n)).length,pages});
    }
  }
  const pages=[...meter.values()];
  const count=Object.fromEntries([...stored,'privileged'].map(k=>[k,outputs.reduce((s,t)=>s+(k==='privileged'?t.privileged:t.links[k]).length,0)]));
  const info={
    meter:{count:pages.length,digest:digest(JSON.stringify(pages))},count,lines:digest(JSON.stringify(outputs)),
    ...summarize(cases),cases};
  return {pages,info,outputs};
}
module.exports={supply};
