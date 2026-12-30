'use strict';
// These functions know only a driver's numbered utterances, the prior work pages,
// the query when it arrives, and ordinary indexes. Links are undirected pairs.
const assert=require('node:assert/strict');
const {scores,dictionary,space}=require('../shared/rank.cjs');
const {arrange,bySource,supplement,fill}=require('./pages.cjs');
const controls=['extend','flat','ask','lexical'],stored=['one','all'];
const words=row=>row.slice(2).join('\n');
const positive=xs=>xs.filter(x=>x.v>0).map(x=>x.n);
const dedup=xs=>[...new Set(xs)];
function record(seen,today,visible){
  assert.ok(today.length&&today.every(t=>t[1]===today[0][1]));
  assert.ok(seen.every(t=>t[1]<today[0][1]));
  const available=new Set(visible),allowed=new Set(seen.map(t=>t[0]));
  assert.deepEqual([...available],visible);
  assert.ok(visible.every(n=>allowed.has(n)));
  const result={all:[],one:[]};
  if(!visible.length)return result;
  const prior=dictionary(seen);
  for(const row of today){
    const n=row[0],matches=positive(scores(prior,'',words(row)).ranks.bm);
    const best=matches.find(j=>available.has(j));
    for(const j of visible)result.all.push([j,n]);
    if(best!==undefined)result.one.push([best,n]);
  }
  return result;
}
function maintain(rows,events){
  const links={all:[],one:[]};
  let cursor=0;
  for(const e of events){
    const today=rows.slice(cursor,cursor+e.now.length);
    assert.deepEqual(today.map(t=>t[0]),e.now);
    assert.ok(today.every(t=>t[1]===e.day));
    const plan=record(rows.slice(0,cursor),today,e.pages.separate[256].ids);
    for(const k of stored)links[k].push(...plan[k]);
    cursor+=today.length;
  }
  assert.equal(cursor,rows.length);
  return links;
}
const graph=pairs=>bySource(pairs.map(refs=>({refs})));
function setup(rows,cost,links){
  const rate=[0,...cost],db=dictionary(rows),vocab=space(rows),inverse=new Map();
  const graphs=Object.fromEntries(stored.map(k=>[k,graph(links[k])]));
  const day=n=>rows[n-1][1];
  const sim=(a,b)=>Math.max(...vocab.source.get(a).flatMap(p=>vocab.source.get(b).map(q=>vocab.similarity(p,q,1))));
  function from(n){
    if(!inverse.has(n)){
      const past=rows.filter(t=>t[1]!==day(n));
      inverse.set(n,positive(scores(dictionary(past),'',words(rows[n-1])).ranks.bm));
    }
    return inverse.get(n);
  }
  function search(query){
    const raw=scores(db,'',query).ranks.bm,order=positive(raw),top=order.slice(0,8);
    const first=arrange(rows,top,rate,true),lead=top[0];
    const around=lead?[lead-1,lead+1].filter(n=>rows[n-1]&&day(n)===day(lead)):[];
    const roots=dedup([...top,...around]),rank=raw.map(t=>t.n);
    const give=select=>supplement(first,roots.map(n=>({n,alternatives:select(n)})),order,rate);
    const pages={extend:supplement(first,[],order,rate),flat:fill(rate,order,512),
      ask:give(from),lexical:give(n=>rank.filter(i=>n!==i&&sim(n,i)>0).sort((a,b)=>sim(n,b)-sim(n,a)))};
    for(const name of stored)pages[name]=give(n=>rank.filter(i=>graphs[name].get(n)?.has(i)));
    return {first,roots,rank,order,pages};
  }
  return search;
}
// Kept separate so deployable routes finish before the intervention sees author labels.
function openedByKnownPairs({first,roots,rank,order},cost,pairs){
  const index=graph(pairs);
  return supplement(first,roots.map(n=>({n,alternatives:rank.filter(i=>index.get(n)?.has(i))})),order,[0,...cost]);
}
module.exports={controls,stored,record,maintain,setup,openedByKnownPairs};
