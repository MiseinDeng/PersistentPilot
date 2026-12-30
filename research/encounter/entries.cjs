'use strict';
const assert=require('node:assert/strict');
const {load,digest,clocks,line,drivers,catalogue}=require('./roads.cjs');
const {setup}=require('./remember.cjs');
const {scores,dictionary}=require('../shared/rank.cjs');
const {supplement}=require('./pages.cjs');
const names=['fan','jin','mu'];
const variants=['ask','visible','lead','flat','extend','lexical'];
function arrange(bank){
  assert.equal(bank.drives.length,32);
  const rows=[],days=[];
  for(const [i,trip] of bank.drives.entries()){
    assert.ok(Array.isArray(trip)&&trip.length>=3&&trip.length<=5);
    const ids=[];
    for(const pair of trip){
      assert.ok(pair.length===2&&pair.every(t=>typeof t==='string'&&t.trim()&&!/[\r\n]/u.test(t)));
      const n=rows.length+1;
      ids.push(n);rows.push([n,i+1,...pair]);
    }
    days.push(ids);
  }
  assert.equal(bank.later.length,8);
  const qs=bank.later.map(t=>{
    assert.ok(typeof t.query==='string'&&t.query.trim()&&typeof t.why==='string'&&t.why.trim());
    assert.ok(t.pair.length===2&&t.pair[0][0]<t.pair[1][0]);
    return {q:t.query,pair:t.pair.map(([d,n])=>{
      assert.ok(Number.isInteger(d)&&Number.isInteger(n)&&days[d-1]?.[n-1]);
      return days[d-1][n-1];
    })};
  });
  return {rows,qs};
}
function fresh(){
  return names.map(id=>({id,key:id+'/natural',...arrange(load(id))}));
}
function choose(rows,cost,query){
  const item=setup(rows,cost,{one:[],all:[]})(query);
  const {first,roots,order,pages}=item;
  const visible=roots.filter(n=>first.ids.includes(n));
  assert.equal(visible.length,first.ids.length);
  function expand(anchors){
    const tasks=anchors.map(n=>{
      const r=rows[n-1],other=rows.filter(t=>t[1]!==r[1]);
      const alternatives=scores(dictionary(other),'',r.slice(2).join('\n')).ranks.bm.filter(t=>t.v>0).map(t=>t.n);
      return {n,alternatives};
    });
    return supplement(first,tasks,order,[0,...cost]);
  }
  assert.deepEqual(expand(roots),pages.ask);
  const result={ask:pages.ask,visible:expand(visible),lead:expand(roots.slice(0,1)),flat:pages.flat,
    extend:pages.extend,lexical:pages.lexical};
  return {first,roots,order,rank:item.rank,visible,result};
}
function labels(driver,i,delivered,{q,pair}){
  const {first,roots,visible,result}=delivered;
  const pages={};
  for(const k of variants){
    const page=result[k],flat=k==='flat';
    const set=flat?page.ids:first.ids.concat(page.ids);
    assert.equal(set.length,new Set(set).size);
    assert.ok(first.tokens<=256&&page.tokens<=(flat?512:256));
    pages[k]={both:pair.every(n=>set.includes(n)),ids:set,tokens:page.tokens+(flat?0:first.tokens),read:page};
  }
  const howMany=xs=>pair.filter(n=>xs.includes(n)).length;
  return {id:driver+(i+1),driver,query:q,pair,first,roots,visible,inRoots:howMany(roots),inFirst:howMany(visible),pages};
}
function stats(cases,ids){
  const idIf=fn=>cases.filter(fn).map(t=>t.id);
  const counts={};
  for(const k of variants){
    const hit=t=>t.pages[k].both;
    const ok=idIf(hit),by=ids.map(id=>cases.filter(t=>t.driver===id&&hit(t)).length);
    counts[k]={ok,by,tokens:cases.reduce((s,t)=>s+t.pages[k].tokens,0),
      gain:idIf(t=>hit(t)&&!t.pages.ask.both),loss:idIf(t=>!hit(t)&&t.pages.ask.both)};
  }
  const v=counts.visible,net=v.gain.length-v.loss.length;
  const people=ids.filter(id=>v.gain.some(s=>s.startsWith(id))).length;
  const best=Math.max(...Object.values(counts).map(n=>n.ok.length));
  const screen={net,people,best,advance:net>=2&&people>=2&&v.ok.length===best};
  const stage={none:idIf(t=>!t.inRoots),pastFirst:idIf(t=>t.inRoots>0&&!t.inFirst),
    firstIncomplete:idIf(t=>t.inFirst===1),firstEnough:idIf(t=>t.inFirst===2),
    missedAfterAsk:idIf(t=>t.inFirst===1&&!t.pages.ask.both),
    missedAfterVisible:idIf(t=>t.inFirst===1&&!t.pages.visible.both)};
  return {counts,screen,stage};
}
function accumulate(pages,k,cost,delivered){
  for(const x of [delivered.first,...Object.values(delivered.result)]){
    const ids=x.ids;
    assert.equal(x.tokens,ids.reduce((s,n)=>s+cost[n-1],0));
    pages.set(JSON.stringify([k,ids]),[k,ids,x.tokens]);
  }
}
// Run this control both with the published prompts and with the archived initial wording.
function previous(useInitial=false){
  const cases=[],pages=new Map();
  for(const v of catalogue().filter(t=>t.name==='mixed')){
    const queries=load(v.driver).stories.map(t=>t.query);
    if(useInitial&&v.driver==='yu')queries[4]=load('wording').query5;
    const cost=clocks[v.key].tokens;
    const items=queries.map(q=>choose(v.rows,cost,q));
    for(const [i,t] of items.entries()){
      const pair=v.targets[i].ids;
      accumulate(pages,v.key,cost,t);
      cases.push(labels(v.driver,i,t,{q:queries[i],pair}));
    }
  }
  return {pages:[...pages.values()],data:{...stats(cases,drivers),cases}};
}
function held(){
  const cases=[],seen=new Map(),input=fresh();
  for(const {id,key,rows,qs} of input){
    const cost=clocks[key].tokens;
    assert.equal(digest(rows.map(line).join('')),clocks[key].sha256);
    assert.equal(rows.length,cost.length);
    const deliveries=qs.map(t=>choose(rows,cost,t.q));
    for(const [i,d] of deliveries.entries()){
      accumulate(seen,key,cost,d);
      cases.push(labels(id,i,d,qs[i]));
    }
  }
  const pages=[...seen.values()];
  return {pages,data:{...stats(cases,names),cases}};
}
module.exports={choose,arrange,stats,held,previous,fresh,labels};
