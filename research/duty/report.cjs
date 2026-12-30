'use strict';

const assert=require('node:assert/strict');

const P=require('./protocol.cjs'),{key}=P;

const scope={arms:['base','blind','seen','revise','raw'],ids:P.schedule().side.slice(0,6).map(j=>j.id).sort()};

const count=(rows,fn)=>rows.filter(fn).length;
const sum=vs=>vs.reduce((a,b)=>a+b,0);
const costs=xs=>cost(xs.map(x=>({...x,reads:0})));
const uncertain=new Set(['u3-past','u5-other','u6-other']);
const qid=j=>j.id+'-'+j.q;
function tally(xs){
  const score=xs.map(v=>v.score);
  return {n:xs.length,right:count(score,s=>s.ok),wrong:count(score,s=>s.wrong),
    none:count(score,s=>s.none),repeat:count(score,s=>s.repeated),rejected:count(score,s=>s.rejected),
    visible:count(score,s=>s.visible),okVisible:count(score,s=>s.ok&&s.visible),
    okMissing:count(score,s=>s.ok&&!s.visible),other:xs.filter(v=>!v.score.ok).map(qid)};
}
function summarize(entries){
  const side=entries.filter(x=>x.day);
  const front=entries.filter(x=>!x.day&&!x.again);
  const repeat=entries.filter(x=>x.again);
  assert.equal(side.length,24);assert.equal(front.length,60);
  const all=Object.fromEntries(entries.map(r=>[r.key,r]));
  assert.equal(Object.keys(all).length,entries.length);
  const byArm={};
  for(const arm of scope.arms){
    const xs=front.filter(j=>j.arm===arm);
    const bg=side.filter(j=>arm!=='raw'&&(j.arm==='base'||j.arm===arm));
    const ids=scope.ids.map(id=>({id,hits:count(xs,x=>x.id===id&&x.score.ok)}));
    const sideCost=costs(bg),mainCost=costs(xs);
    byArm[arm]={...tally(xs),both:ids.filter(o=>o.hits===2).map(o=>o.id),neither:ids.filter(o=>!o.hits).map(o=>o.id),
      excludedThree:tally(xs.filter(x=>!uncertain.has(qid(x)))),
      first:tally(xs.filter(x=>x.q==='past')),second:tally(xs.filter(x=>x.q==='other')),
      chars:sum(xs.map(x=>x.score.materialChars))/xs.length,
      truncated:count(bg,r=>r.page.truncated),empty:count(bg,r=>r.page.empty),
      sideCost,mainCost,oneFuturePerHistory:Object.fromEntries(['input','cached','uncached','output'].map(k=>[k,sideCost[k]+mainCost[k]/2]))};
  }
  const compare=(ref,candidate)=>{
    const groups={both:[],neither:[],gain:[],loss:[]};
    for(const j of front.filter(j=>j.arm===ref)){
      const before=j.score.ok,after=all[key({...j,arm:candidate})].score.ok;
      groups[before?(after?'both':'loss'):(after?'gain':'neither')].push(qid(j));
    }
    return {ref,candidate,...groups};
  };
  const change=compare('blind','seen');
  const repeats=[];
  for(const j of front.filter(x=>x.arm==='blind')){
    const k=qid(j),changed=change.gain.includes(k)||change.loss.includes(k);
    const results=['blind','seen'].map(arm=>[false,true].map(again=>all[key({...j,arm,again})]?.score?.ok));
    assert(results.every(([first,next])=>typeof first==='boolean'&&changed===(typeof next==='boolean')));
    if(changed){
      const stable=results.every(pair=>pair[0]===pair[1]);
      repeats.push({item:k,blind:results[0],seen:results[1],stable,winner:stable?(results[0][0]?'blind':'seen'):null});
    }
  }
  assert.equal(repeats.length*2,repeat.length);
  const stable=Object.fromEntries(['blind','seen'].map(arm=>[arm,[...new Set(repeats.filter(r=>r.winner===arm).map(r=>r.item.split('-')[0]))].sort()]));
  const expand=stable.blind.length>=2&&!stable.seen.length?'blind':stable.seen.length>=2&&!stable.blind.length?'seen':null;
  return {total:costs(entries),side:costs(side),front:costs(front),repeat:costs(repeat),
    byArm,change,repeats,stable,expand,contrasts:[compare('base','blind'),compare('base','seen'),compare('base','revise'),
      compare('revise','seen'),compare('raw','seen')],excludedThree:[...uncertain]};
}

function times(values){
  const good=values.filter(v=>Number.isFinite(v)).sort((a,b)=>a-b);
  const n=good.length;
  if(!n)return {n:0,missing:values.length,total:0,median:null,p90:null,max:null};
  assert(good.every(ms=>ms>=0));
  return {n,missing:values.length-n,total:sum(good),median:(good[(n-1)>>1]+good[n>>1])/2,
    p90:good[Math.ceil(n*.9)-1],max:good.at(-1)};
}
function cost(rows){
  const observed=rows.filter(r=>r.usage&&['input','output','cached'].every(k=>Number.isSafeInteger(r.usage[k])));
  for(const {usage:u} of observed)assert(u.cached>=0&&u.input>=u.cached&&u.output>=0);
  const total=k=>sum(observed.map(r=>r.usage[k]));
  const input=total('input'),cached=total('cached'),output=total('output');
  return {n:rows.length,reported:observed.length,missing:rows.length-observed.length,
    input,cached,uncached:input-cached,output,total:input+output,
    reads:sum(rows.map(r=>r.reads)),readTurns:count(rows,r=>r.reads>0),
    elapsedMs:times(rows.map(r=>r.ms)),wallMs:times(rows.map(r=>r.wallMs)),firstMs:times(rows.map(r=>r.firstMs))};
}

module.exports={summarize};
