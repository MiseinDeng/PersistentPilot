'use strict';
const {isDeepStrictEqual:same}=require('node:util');
const assert=require('node:assert/strict');
const {orders,asks,scenarios}=require('./triad-cases.cjs');
const stories=scenarios.map(([k])=>k);
const map=(ks,fn)=>Object.fromEntries(ks.map(k=>[k,fn(k)]));
const when=['early','late'];
const queries=new Set(['get_cabin_state','find_places']);
function matches(c,t){
  return c.name===t.name && (t.name==='set_destination'
    ?typeof c.args?.id==='string'&&c.args.id.trim()===t.args.id
    :c.args?.celsius===t.args.celsius && c.args?.zone===t.args.zone);
}
function level(s){
  const {actualLeft,actualRight,...climate}=s.climate;
  const {at,clock,navigation, ...rest}=s;
  return {...rest,climate,navigation:{destination:navigation.destination,arrived:navigation.arrived}};
}
function test(row){
  const {target,start,end,calls}=row;
  const startControl=level(start);
  const expected=level(start);
  if(target.name==='set_destination')expected.navigation={destination:target.args.id,arrived:false};
  else expected.climate[target.args.zone==='driver'?'left':'right']=target.args.celsius;
  assert(!same(startControl,expected));
  const writes=calls.filter(c=>!queries.has(c.name));
  const first=writes[0];
  const firstWriteCorrect=!!first&&first.result?.ok===true&&matches(first,target)&&
    same(level(first.before),startControl)&&same(level(first.after),expected);
  const finalCorrect=same(level(end),expected);
  const onceCorrect=firstWriteCorrect&&finalCorrect&&writes.length===1;
  const chosen=first&&row.targets?.findIndex(t=>matches(first,t));
  const act=chosen==null?'none':chosen<0?'other':'ABCZ'[chosen];
  const selected=row.arrangement?.indexOf(act)??-1;
  const {id,story,zone,ask,order,rep,arrangement,usage,firstMs,elapsedMs,wallMs}=row;
  return {id,story,zone,ask,order,rep,arrangement,firstAct:act,position:selected<0?null:selected+1,
    writes:writes.length,failedWrite:writes.some(c=>c.result?.ok!==true),
    changedToOtherHistory:writes.some(c=>c.result?.ok===true&&!matches(c,target)&&row.targets?.slice(0,3).some(t=>matches(c,t))),
    reads:calls.length-writes.length,firstWriteCorrect,finalCorrect,onceCorrect,
    emptyReply:!row.answerText?.trim(),usage,firstMs,elapsedMs,wallMs};
}
function dist(values){
  const x=values.filter(Number.isFinite).sort((a,b)=>a-b);
  const n=x.length;
  if(!n)return {n,missing:values.length};
  return {n,missing:values.length-n,median:(x[(n-1)>>1]+x[n>>1])/2,p90:x[Math.ceil(n*.9)-1],
    sum:x.reduce((a,b)=>a+b,0)};
}
function counts(rows){
  const n=fn=>rows.filter(fn).length;
  return {n:rows.length,once:n(t=>t.onceCorrect),first:n(t=>t.firstWriteCorrect),final:n(t=>t.finalCorrect),
    noWrite:n(t=>!t.writes),multi:n(t=>t.writes>1),failed:n(t=>t.failedWrite),other:n(t=>t.changedToOtherHistory),
    emptyReply:n(t=>t.emptyReply),writes:rows.reduce((s,r)=>s+r.writes,0),queries:rows.reduce((s,r)=>s+r.reads,0),
    bad:rows.filter(t=>!t.onceCorrect).map(t=>t.id)};
}
const conds=[...asks,'temporal','all'];
function select(records,key){
  return records.filter(v=>key==='all'||(key==='temporal'?when.includes(v.ask):v.ask===key));
}
function contrast(trials,compare){
  const pairs=[];
  for(const a of trials.filter(t=>t.order==='chronological')){
    const b=trials.find(t=>t.story===a.story&&t.ask===a.ask&&t.rep===a.rep&&t.order===compare);
    const gain=Number(a.onceCorrect)-Number(b.onceCorrect);
    pairs.push({story:a.story,ask:a.ask,rep:a.rep,a:a.id,b:b.id,gain});
  }
  assert.equal(pairs.length,40);
  const byAsk=map(conds,key=>{
    const q=select(pairs,key);
    const gains=q.filter(v=>v.gain>0),losses=q.filter(v=>v.gain<0);
    const established=list=>list.filter(t=>t.rep===1&&list.some(v=>
      v.story===t.story&&v.ask===t.ask&&v.rep===2)).map(t=>t.story+'-'+t.ask);
    return {n:q.length,gains:gains.length,losses:losses.length,repeatGain:established(gains),repeatLoss:established(losses)};
  });
  const improved=[...new Set(byAsk.temporal.repeatGain.map(v=>v.split('-')[0]))];
  return {compare,byAsk,improved,
    candidate:improved.length>=2 && when.every(k=>byAsk[k].gains>=byAsk[k].losses)
      && !byAsk.specific.repeatLoss.length&&!byAsk.explicit.repeatLoss.length,
    pairs};
}
function score(rows){
  assert.equal(rows.length,120);
  const trials=rows.map(test);
  const ids=new Set(trials.map(v=>v.id));
  for(const story of stories)for(const q of asks)for(const order of orders)for(const rep of [1,2])
    assert(ids.has([story,q,order,rep].join('-')));
  const groups=map(stories,id=>map(orders,key=>{
    const current=trials.filter(v=>v.story===id&&v.order===key);
    return map(conds,q=>counts(select(current,q)));
  }));
  const byOrder=map(orders,key=>{
    const current=trials.filter(v=>v.order===key);
    const stable=stories.filter(id=>groups[id][key].temporal.once===4);
    return {stable,byAsk:map(conds,q=>counts(select(current,q))),
      perRep:map([1,2],n=>counts(select(current.filter(t=>t.rep===n),'temporal'))),
      usage:map(['input','output','cached','uncached'],k=>dist(current.map(t=>k==='uncached'
        ?Number.isFinite(t.usage?.input)&&Number.isFinite(t.usage?.cached)?t.usage.input-t.usage.cached:null:t.usage?.[k]))),
      timings:map(['elapsedMs','firstMs','wallMs'],k=>dist(current.map(t=>t[k])))};
  });
  const repeats=trials.filter(t=>t.rep===1).map(t=>{
    const second=trials.find(u=>u.id===t.id.slice(0,-1)+'2');
    return {a:t.id,b:second.id,disagree:t.onceCorrect!==second.onceCorrect,firstActionDiffers:t.firstAct!==second.firstAct};
  });
  return {trials,groups,byOrder,comparisons:map(['reverse','mixed'],k=>contrast(trials,k)),repeats};
}
module.exports={score,test};
