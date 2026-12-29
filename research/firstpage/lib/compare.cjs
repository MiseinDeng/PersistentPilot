'use strict';
const assert=require('node:assert/strict');

function summarize(rows){
  const group=items=>{
    const n=f=>items.filter(f).length;
    const sets=mode=>n(r=>!r.missing[mode].length);
    const total=(m,key)=>items.reduce((v,x)=>v+(key?x[m][key]:x[m].ids.length),0);
    return {n:items.length,asked:n(r=>r.first!==null),tail:sets('tail'),limited:sets('limited'),
      actual:sets('actual'),full:sets('full'),gained:n(r=>r.gained.length),lost:n(r=>r.lost.length),
      completeGain:n(r=>r.missing.limited.length&&!r.missing.full.length),
      completeLoss:n(r=>!r.missing.limited.length&&r.missing.full.length),
      missesWithoutRequest:n(r=>r.missing.full.length&&!r.first),
      missesWithRequest:n(r=>r.missing.full.length&&r.first),
      differentPages:n(r=>r.limited.ids.join(',')!==r.full.ids.join(',')),
      pages:Object.fromEntries(['limited','full'].map(m=>[m,{rows:total(m),bytes:total(m,'bytes'),responseBytes:total(m,'responseBytes')}]))};
  };
  return {all:group(rows),failed:group(rows.filter(r=>!r.pass))};
}
const asc=(x,y)=>x-y;
function compose(permitted,limited,full,args,cap,near){
  assert(Number.isSafeInteger(cap)&&cap>0);
  assert(limited.length<=cap&&full.length<=cap);
  const eligible=new Set(permitted),seen=new Set(limited);
  const lo=args.from??1,hi=args.to??Infinity;
  function allowed(i){return i>=lo&&i<=hi&&eligible.has(i);}
  assert(limited.every(allowed)&&full.every(allowed));
  const direction=a=>args.from===undefined?a.slice().reverse():a;
  const add=(i,list)=>{
    if(seen.size<cap&&allowed(i)&&!seen.has(i)){list.push(i);seen.add(i);}
  };
  const extra=[],around=[];
  for(const i of direction(full))add(i,extra);
  if(near&&args.contains&&seen.size<cap){
    // Branches are made from the matches only. No recursive neighbourhood.
    for(const i of direction([...seen].sort(asc))){
      for(const v of direction([i-1,i+1]))add(v,around);
    }
  }
  assert(seen.size<=cap&&limited.every(i=>seen.has(i)));
  return {ids:[...seen].sort(asc),extra:extra.sort(asc),around:around.sort(asc)};
}
function combinations(){
  // All hot subsets and match patterns on five eligible lines. Includes a
  // missing line and a line beyond the requested upper edge.
  const all=[1,2,4,5,6,7];let count=0;
  for(let bits=0;bits<1024;bits++){
    const matches=all.slice(0,5).filter((_,i)=>bits&(1<<i));
    const hot=matches.filter(i=>bits&(1<<(5+all.indexOf(i))));
    for(const cap of [1,2,3,4,5])for(const forward of [true,false]){
      const first=a=>forward?a.slice(0,cap):a.slice(-cap);
      const args={contains:'x',to:6,...(forward?{from:1}:{})};
      const priority=[...hot,...matches.filter(i=>!hot.includes(i))];
      const cold=matches.filter(i=>!hot.includes(i));
      const seq=forward?priority:hot.slice().reverse().concat(cold.slice().reverse());
      const r=compose(all,first(hot),first(matches),args,cap,false);
      assert.deepEqual(r.ids,seq.slice(0,cap).sort(asc));
      const n=compose(all,first(hot),first(matches),args,cap,true);
      assert(r.ids.every(i=>n.ids.includes(i)));
      assert(n.around.every(i=>!matches.includes(i)&&matches.some(k=>Math.abs(k-i)===1)));
      assert(!n.ids.includes(3)&&!n.ids.includes(7));
      count++;
    }
  }
  // Numeric ranges stay bounded even when there are no matches at the ends.
  assert.deepEqual(compose(all,[5],[5],{contains:'x',from:5,to:5},4,true).ids,[5]);
  assert.deepEqual(compose(all,[5],[5],{from:1,to:6},4,true).ids,[5]);
  assert.deepEqual(compose(all,[],[],{contains:'x'},4,true).ids,[]);
  return count;
}
function stats(rows){
  const modes={};
  for(const mode of ['limited','full','mix','near']){
    const list=rows.map(r=>r.results[mode]);
    const before=rows.map(r=>r.results.limited);
    const n=fn=>list.filter(fn).length;
    modes[mode]={covered:n(r=>!r.missing.length),
      gain:n((r,i)=>before[i].missing.length&&!r.missing.length),
      lose:n((r,i)=>!before[i].missing.length&&r.missing.length),
      moreRefs:n((r,i)=>before[i].missing.some(v=>!r.missing.includes(v))),
      lostRefs:n((r,i)=>r.missing.some(v=>!before[i].missing.includes(v))),
      different:n((r,i)=>r.ids.join(',')!==before[i].ids.join(',')),
      lines:list.reduce((s,v)=>s+v.ids.length,0),bytes:list.reduce((s,v)=>s+v.bytes,0),
      maxBytes:Math.max(...list.map(r=>r.bytes))};
  }
  return {n:rows.length,asked:rows.filter(r=>r.first).length,
    restricted:rows.filter(r=>r.restricted).length,
    restrictedAndAsked:rows.filter(r=>r.restricted&&r.first).length,modes};
}
module.exports={compose,combinations,summarize,stats};
