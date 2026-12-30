'use strict';
const assert=require('node:assert/strict');
const {drivers,load,clocks,catalogue,digest}=require('./roads.cjs');
const {dictionary,scores}=require('../shared/rank.cjs');
const {maintain,setup,openedByKnownPairs:linkedSupplement}=require('./remember.cjs');
const modes=['highest','sameDays','chosen','changed'];
function strongest(past,today,shown){
  const db=dictionary(past),available=new Set(shown),rank=[];
  assert.ok(today.every(r=>r[1]>past.at(-1)[1]));
  for(const t of today){
    const terms=t.slice(2).join('\n'),top=scores(db,'',terms).ranks.bm.find(q=>q.v>0&&available.has(q.n));
    if(top)rank.push({charge:top.v,a:top.n,b:t[0]});
  }
  const pick=rank.sort((l,r)=>r.charge-l.charge||r.a-l.a||r.b-l.b)[0];
  return pick?[pick.a,pick.b]:[];
}
function perturb(ids,[a,b]){
  if(!a)return [];
  const i=ids.indexOf(a);assert.ok(i>=0);
  return [ids[(i+1)%ids.length],b];
}
function makePairs(stream,events,selection){
  const groups=Object.fromEntries(modes.map(k=>[k,[]])),days=[];
  for(const event of events.slice(1)){
    const here=event.now.map(n=>stream.rows[n-1]),old=stream.rows.slice(0,event.now[0]-1);
    const shown=event.pages.separate[256].ids,highest=strongest(old,here,shown);
    const key=stream.driver+'-'+String(event.day).padStart(2,'0');
    const r=selection.find(t=>t.key===key);
    assert.ok(r);
    const choices={highest,sameDays:r.pair.length?highest:[],chosen:r.pair,changed:perturb(shown,r.pair)};
    for(const mode of modes){
      const p=choices[mode];
      if(!p.length)continue;
      assert.ok(shown.includes(p[0])&&event.now.includes(p[1]));
      groups[mode].push(p);
    }
    days.push({key,old:shown,today:event.now,status:r.status,...choices});
  }
  return {driver:stream.driver,days,groups};
}
function compare(list,prior,groups){
  const summary={};
  const byKey=Object.fromEntries(list.map(t=>[t.id,t]));
  for(const mode of modes){
    const select=fn=>list.filter(t=>fn(t.pages[mode])).map(t=>t.id);
    const kept=select(p=>p.linked),ok=select(p=>p.both);
    summary[mode]={n:groups.reduce((s,t)=>s+t.groups[mode].length,0),kept,ok,
      byDriver:drivers.map(d=>ok.filter(k=>byKey[k].driver===d).length),
      tokens:list.reduce((s,t)=>s+t.pages[mode].tokens,0),
      missedDespiteLink:kept.filter(id=>!ok.includes(id)),withoutLink:ok.filter(id=>!kept.includes(id))};
  }
  const baseline=Object.fromEntries([...new Set([...prior.top,'one','all'])].map(m=>[m,prior.result[m].ok]));
  baseline.highest=summary.highest.ok;
  const best=Math.max(...Object.values(baseline).map(x=>x.length));
  const top=Object.keys(baseline).filter(k=>baseline[k].length===best),own=summary.chosen.ok;
  const comparisons={};
  for(const [name,b] of Object.entries({...baseline,sameDays:summary.sameDays.ok,changed:summary.changed.ok})){
    const gain=own.filter(k=>!b.includes(k)),loss=b.filter(k=>!own.includes(k));
    comparisons[name]={gain,loss,net:own.length-b.length,drivers:new Set(gain.map(t=>byKey[t].driver)).size};
  }
  const advance=top.every(k=>comparisons[k].net>=2&&comparisons[k].drivers>=2);
  return {summary,top,best,comparisons,advance};
}
function route(selections,history,info){
  const meters=clocks;
  const sets=[],cases=[],meter=new Map();
  for(const v of catalogue().filter(t=>t.name==='mixed')){
    const cost=meters[v.key].tokens,events=history.find(t=>t.key===v.key).events;
    const saved=makePairs(v,events,selections);sets.push(saved);
    const query=setup(v.rows,cost,maintain(v.rows,events));
    const input=load(v.driver).stories.map(t=>t.query);
    const deliveries=input.map(q=>{
      const item=query(q);
      return {first:item.first,roots:item.roots,extra:Object.fromEntries(modes.map(m=>
        [m,linkedSupplement(item,cost,saved.groups[m])]))};
    });
    for(const [i,d] of deliveries.entries()){
      const t=v.targets[i],id=v.driver+t.story,base=info.cases.find(t=>t.id===id);
      assert.deepEqual(d.roots,base.roots);assert.deepEqual(d.first.ids,base.pages.first.ids);
      const pages={};
      for(const m of modes){
        const p=d.extra[m],ids=[...d.first.ids,...p.ids];
        assert.ok(p.tokens<=256&&new Set(ids).size===ids.length);
        assert.equal(p.tokens,p.ids.reduce((s,n)=>s+cost[n-1],0));
        for(const [a,b] of p.opened){
          assert.ok(d.roots.includes(a)&&ids.includes(a)&&p.ids.includes(b));
          assert.ok(saved.groups[m].some(pair=>pair.includes(a)&&pair.includes(b)));
        }
        const linked=saved.groups[m].some(([a,b])=>t.ids[0]===a&&t.ids[1]===b);
        const both=t.ids.every(n=>ids.includes(n));
        pages[m]={ids,both,linked,supplement:p,tokens:p.tokens+d.first.tokens};
        meter.set(JSON.stringify([v.key,p.ids]),[v.key,p.ids,p.tokens]);
      }
      cases.push({id,driver:v.driver,targets:t.ids,first:d.first,roots:d.roots,pages});
    }
  }
  const pages=[...meter.values()];
  return {pages,data:{...compare(cases,info,sets),meter:{count:pages.length,sha256:digest(JSON.stringify(pages))},sets,cases}};
}
module.exports={strongest,makePairs,route};
