'use strict';
const assert=require('node:assert/strict');
const {drivers,catalogue,clocks,serialize,digest}=require('./roads.cjs');
const {methods,budgets,sunset}=require('./read.cjs');
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const matrix=f=>Object.fromEntries(methods.map(m=>[m,Object.fromEntries(budgets.map(b=>[b,f(m,b)]))]));
function generate(rows,tokens,one=false){
  assert.ok(rows.length&&tokens.length===rows.length);
  const pages=[];
  let end=0,last=0;
  while(end<rows.length){
    const start=end,day=rows[start][1];assert.equal(day,++last);
    while(end<rows.length&&rows[end][1]===day){
      assert.equal(rows[end][0],end+1);end++;
    }
    if(one&&end<rows.length)continue;  // history-matched controls: only last day is evaluated
    const today=rows.slice(start,end);
    const event=sunset(rows.slice(0,start),today,tokens.slice(0,start));
    pages.push({day,now:today.map(t=>t[0]),newCost:sum(tokens.slice(start,end)),oldCost:sum(tokens.slice(0,start)),...event});
  }
  return pages;
}
function checkPages(v,events,prices,all){
  const accept=(ids,cost)=>{
    const key=JSON.stringify([v.key,ids]);
    assert.ok(ids.every((n,i)=>n>0&&n<=v.rows.length&&(!i||n>ids[i-1])));
    assert.equal(sum(ids.map(n=>prices[n-1])),cost);
    all.set(key,[v.key,ids,cost]);
  };
  for(const e of events){
    assert.deepEqual(e.now,v.days[e.day-1]);
    accept(e.now,e.newCost);
    assert.ok(e.positive.every(n=>n<e.now[0]));
    for(const m of methods){
      let prior=[];
      for(const b of budgets){
        const p=e.pages[m][b];
        assert.ok(p.cost<=b&&p.ids.every(n=>n<e.now[0])&&prior.every(n=>p.ids.includes(n)));
        accept(p.ids,p.cost);prior=p.ids;
      }
    }
  }
}
function assess(v,events){
  return v.targets.map(t=>{
    const [a,c]=t.ids,day=t.ds[2],e=events.find(x=>x.day===day);
    assert.ok(e.now.includes(c)&&a<e.now[0]);
    const join=matrix((m,b)=>{
      const later=events.find(x=>x.day>day&&[a,c].every(n=>x.pages[m][b].ids.includes(n)));
      return {now:e.pages[m][b].ids.includes(a),later:later?.day||null};
    });
    return {id:v.driver+t.story,driver:v.driver,layout:v.name.startsWith('matched')?'matched':v.name,
      days:t.ds,gap:day-t.ds[0]-1,refs:t.ids,visibleHistory:e.oldCost,
      match:e.positive.includes(a),jointRank:e.positive.indexOf(a)+1,join};
  });
}
function report(evaluation,history){
  const conditions={};
  for(const layout of ['together','mixed','matched']){
    const cohort=evaluation.filter(t=>t.layout===layout);
    assert.equal(cohort.length,24);assert.equal(new Set(cohort.map(t=>t.id)).size,24);
    const active=history.filter(s=>layout==='matched'?s.name.startsWith('matched'):s.name===layout).flatMap(s=>s.events);
    const summary=matrix((m,b)=>{
      const hits=cohort.filter(t=>t.join[m][b].now);
      const recovery=cohort.filter(t=>!t.join[m][b].now&&t.join[m][b].later!==null);
      const per=drivers.map(d=>hits.filter(t=>t.driver===d).length);
      return {n:hits.length,byDriver:per,meets:per.every(n=>n>=6),ok:hits.map(t=>t.id),
        after:layout==='matched'?null:recovery.map(t=>t.id),
        oldTokens:sum(active.map(e=>e.pages[m][b].cost)),oldCount:sum(active.map(e=>e.pages[m][b].ids.length))};
    });
    conditions[layout]={drives:active.length,seen:sum(active.map(e=>e.newCost)),
      full:sum(active.map(e=>e.oldCost)),max:Math.max(...active.map(e=>e.oldCost)),
      gaps:[Math.min(...cohort.map(x=>x.gap)),Math.max(...cohort.map(x=>x.gap))],
      overlap:cohort.filter(t=>t.match).map(x=>x.id),summary};
  }
  const compared=matrix((m,b)=>{
    const {matched,mixed}=conditions;
    const a=matched.summary[m][b].ok,c=mixed.summary[m][b].ok;
    return {onlyNear:a.filter(t=>!c.includes(t)),onlyFar:c.filter(t=>!a.includes(t))};
  });
  return {conditions,compared};
}
function trial(){
  const inputs=catalogue(),history=[],evaluation=[],all=new Map();
  assert.deepEqual(Object.keys(clocks).filter(k=>!k.endsWith("/natural")),inputs.map(x=>x.key));
  for(const v of inputs){
    const prices=clocks[v.key];
    assert.equal(prices.sha256,digest(serialize(v).join('')));
    const events=generate(v.rows,prices.tokens,v.name.startsWith('matched'));
    checkPages(v,events,prices.tokens,all);
    history.push({key:v.key,driver:v.driver,name:v.name,events});
    evaluation.push(...assess(v,events));
  }
  for(const t of evaluation.filter(t=>t.layout==='mixed')){
    const copy=evaluation.find(x=>x.layout==='matched'&&x.id===t.id);
    assert.equal(t.visibleHistory,copy.visibleHistory);
    assert.equal(t.match,copy.match);
  }
  const pages=[...all.values()];
  const result={pages:{count:pages.length,sha256:digest(JSON.stringify(pages))},
    historyHash:digest(JSON.stringify(history)),...report(evaluation,history),evaluation};
  return {pages,result,history};
}
module.exports={generate,assess,trial};
