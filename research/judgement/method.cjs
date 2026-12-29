'use strict';

// Original first-party blinding and paired scoring rules, without capture adapters.
const assert = require('node:assert/strict');
const arms = ['local', 'raw', '000', '100'];
function shuffle(xs,s){
  const a=xs.slice();
  for(let i=a.length-1;i>0;i--){
    s=(Math.imul(1664525,s)+1013904223)>>>0;
    const j=Math.floor((i+1)*s/4294967296);
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}

function packets(originals, controlPairs, guide, seed) {
  const triplets=[...new Set(originals.map(v=>v.story))].sort().map((s,i)=>{
    const rows=originals.filter(o=>o.story===s).sort((a,b)=>a.id<b.id?-1:1);
    assert.equal(rows.length,3);return shuffle(rows,seed+i*37);
  });
  assert.equal(triplets.length,6);
  const blocks=[0,1,2].map(k=>triplets.map(t=>t[k]));
  const anchors=shuffle(controlPairs,seed+4743);
  assert.equal(anchors.length,12);
  for(const [i,v] of anchors.entries()){
    assert.equal(v.replies.length,4);assert.notEqual(...v.past);
    assert.equal(v.predicted.length,2);
    for(const branch of [0,1]){
      const group=(i+branch)%3;
      blocks[group].push({id:v.id+'-'+branch,story:v.id,past:v.past[branch],now:v.now,
        entries:v.replies.map((reply,j)=>({uid:v.id+'-'+branch+'-'+j,reply,expected:j?null:v.predicted[branch]}))});
    }
  }
  const bundles={},maps={};
  for(const [i,block] of blocks.entries()){
    assert.equal(new Set(block.map(t=>t.story)).size,14);
    for(let r=0;r<2;r++){
      const label=String.fromCharCode(97+2*i+r);
      const s=seed+14549*(1+2*i+r);
      const rows=shuffle(block,s);
      const map={};
      const data=rows.map((b,j)=>{
        const code=String(j+1).padStart(2,'0');
        const options=shuffle(b.entries,s+6197*(j+1));
        map[code]=options.map(t=>t.uid);
        return {code,past:b.past,now:b.now,replies:options.map(t=>t.reply)};
      });
      bundles[label]={guide,data};maps[label]=map;
    }
  }
  return {bundles,maps,anchors};
}

const count=(rows,condition)=>rows.filter(condition).length;
function cases(summary,marks){
  const labels=id=>marks[id].map(v=>v.vote).join('');
  const controls=summary.anchors.map(t=>{
    const versions=t.predicted.map((expected,b)=>{
      const actual=labels(t.id+'-'+b+'-0');
      return {expected,actual,pass:actual===expected.repeat(2)};
    });
    return {id:t.id,type:t.predicted.includes('H')?'switch':'invariant',versions,ok:versions.every(q=>q.pass)};
  });
  const points=summary.originals.map(t=>({
    id:t.id,story:t.story,arms:t.entries.map(e=>{
      const votes=labels(e.uid);
      const natural=e.scores.every(s=>s===2);
      const bad=e.scores.every(s=>s===0);
      const before=e.original?.every(s=>s===2)??null;
      return {id:e.uid,votes,both:votes==='HH',either:votes.includes('H'),uncertain:votes.includes('U'),
        different:votes[0]!==votes[1],bad,natural,before,oldScores:e.scores};
    })
  })).sort((a,b)=>a.id<b.id?-1:1);
  return {controls,points};
}
function contrast(points,a,b,property,good){
  const pairs=points.map(t=>{
    const x=t.arms[a][property],y=t.arms[b][property];
    assert(typeof x==='boolean'&&typeof y==='boolean');
    return {id:t.id,story:t.story,x,y,d:(+y-x)*(good?1:-1)};
  });
  const stories={};
  for(const item of pairs)stories[item.story]=(stories[item.story]??0)+item.d;
  return {from:arms[a],to:arms[b],n:pairs.length,flagFrom:count(pairs,t=>t.x),flagTo:count(pairs,t=>t.y),
    gain:pairs.filter(z=>z.d===1).map(v=>v.id),loss:pairs.filter(z=>z.d===-1).map(v=>v.id),
    unchanged:count(pairs,t=>!t.d),stories};
}
function results(summary,marks){
  const {controls,points}=cases(summary,marks),rows=points.flatMap(t=>t.arms);
  const properties=['both','either','natural','bad'];
  const compare=Object.fromEntries(properties.map(k=>{
    const pair=[[0,1],[2,3],[0,2],[1,3]].map(([a,b])=>contrast(points,a,b,k,k==='natural'));
    const states=(a,id)=>a.gain.includes(id)?'gain':a.loss.includes(id)?'loss':'tie';
    const repeats={};
    for(const t of points){
      const label=states(pair[0],t.id)+'-'+states(pair[1],t.id);
      (repeats[label]??=[]).push(t.id);
    }
    return [k,{first:pair[0],second:pair[1],sameInput:pair.slice(2),repeats}];
  }));
  const byVerdict={};
  for(const v of rows)byVerdict[v.votes]=(byVerdict[v.votes]??0)+1;
  function overlap(xs){
    return {n:xs.length,H:count(xs,t=>t.both),anyH:count(xs,t=>t.either),bothC:count(xs,t=>t.votes==='CC'),
      bothN:count(xs,t=>t.votes==='NN'),anyU:count(xs,t=>t.uncertain),split:count(xs,t=>t.different)};
  }
  const old=rows.filter(t=>t.before!==null);
  assert.equal(old.length,36);assert.equal(rows.length,72);
  const rescored={n:old.length,initial:count(old,z=>z.before),reassessed:count(old,z=>z.natural),
    up:old.filter(t=>!t.before&&t.natural).map(v=>v.id),down:old.filter(t=>t.before&&!t.natural).map(v=>v.id)};
  const versions=controls.flatMap(v=>v.versions);
  const calibration={paired:count(controls,v=>v.ok),positive:count(controls,v=>v.type==='switch'&&v.ok),
    invariant:count(controls,v=>v.type==='invariant'&&v.ok),
    missed:versions.filter(v=>v.expected==='H'&&v.actual!=='HH').length,
    falseBoth:versions.filter(v=>v.expected!=='H'&&v.actual==='HH').length,
    falseEither:versions.filter(v=>v.expected!=='H'&&v.actual.includes('H')).length};
  return {calibration,overlap:{all:overlap(rows),natural:overlap(rows.filter(t=>t.natural)),
    notBothNatural:overlap(rows.filter(t=>!t.natural)),bad:overlap(rows.filter(t=>t.bad))},
    byVerdict,rescored,compare,controls,points};
}

module.exports = {arms, packets, results};
