'use strict';
// Post hoc check of *why* the fixed method did or did not reach the marked line.
// The source IDs are used strictly for inspection. They are never used by pick().
const assert=require('node:assert/strict');
const input=require('./inputs.json'),result=require('./results.json');
const tokens=s=>{
  const chars=[...s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')];
  return new Set(chars.slice(1).map((x,i)=>chars[i]+x));
};
const common=(a,b)=>[...a].filter(x=>b.has(x));
const sim=(a,b)=>a.size&&b.size?common(a,b).length/Math.sqrt(a.size*b.size):0;
const line=r=>'#'+r[0]+' '+r[2]+' '+r[3];
function inspect(r){
  const s=input.stories.find(v=>r.name.startsWith(v.id+'-'));
  const ask=s.asks.find(q=>r.name===s.id+'-'+q.q).ask;
  const old=s.history.slice(0,-4),tail=s.history.slice(-4);
  const now=tokens(ask),recent=tokens(tail.map(x=>x[3]).join(' '));
  const ranked=old.map(row=>{
    const bag=tokens(row[3]);
    return {id:row[0],who:row[2],text:row[3],size:[...line(row)].length,bag,first:sim(bag,now),tail:sim(bag,recent)};
  }).sort((a,b)=>b.first-a.first||b.tail-a.tail||b.id-a.id);
  const a=ranked.find(x=>x.size<=r.budget&&x.first);
  assert.equal(a.id,r.bridge.anchor);
  function walk(anchor){
    const bridge=new Set([...anchor.bag].filter(v=>!now.has(v)));
    const options=ranked.filter(x=>x.id!==anchor.id&&anchor.size+1+x.size<=r.budget)
      .map(x=>({id:x.id,who:x.who,text:x.text,common:common(x.bag,bridge),score:sim(x.bag,bridge)}))
      .filter(x=>x.score>0).sort((x,y)=>y.score-x.score);
    const goal=r.sources.filter(id=>id!==anchor.id);
    return {id:anchor.id,who:anchor.who,text:anchor.text,selected:options[0]??null,
      sourceRanks:goal.map(id=>({id,rank:options.findIndex(x=>x.id===id)+1||null}))};
  }
  const actual=walk(a);
  assert.equal(actual.selected?.id??null,r.bridge.support);
  return {name:r.name,budget:r.budget,sources:r.sources,anchorIsMarked:r.sources.includes(a.id),
    secondIsMarked:r.sources.includes(r.bridge.support),sameSpeaker:actual.who===actual.selected?.who,
    anchor:actual,markedAsAnchor:r.sources.map(id=>walk(ranked.find(x=>x.id===id)))};
}
const diagnostics=result.rows.filter(r=>r.count===0&&(r.budget===300&&r.study===17||r.bridge.all!==r.without.all)).map(inspect);
if(process.argv[2]==='--show'){
  const d=diagnostics.find(e=>e.name===process.argv[3]);assert(d,'Unknown item');console.log(JSON.stringify(d,null,2));
}else{
  console.table(diagnostics.map(d=>({name:d.name,budget:d.budget,anchor:d.anchor.id,
    anchorMarked:d.anchorIsMarked,second:d.anchor.selected?.id,secondMarked:d.secondIsMarked,
    overlap:d.anchor.selected?.common.join('/'),otherMarkRank:d.anchor.sourceRanks.map(x=>x.rank??'-').join('/'),
    givenMarkTop1:d.markedAsAnchor.filter(x=>d.sources.includes(x.selected?.id)).length})));
  const main=diagnostics.filter(d=>d.budget===300);
  console.log('Marked anchors',main.filter(d=>d.anchorIsMarked).length,'of',main.length,
    'marked second choices',main.filter(d=>d.secondIsMarked).length);
  console.log('Selection differs when removing step',result.rows.filter(r=>r.bridge.ids.join()!==r.without.ids.join()).length,
    'of',result.rows.length,'correlated scenarios');
}
