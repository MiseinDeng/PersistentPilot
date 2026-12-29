'use strict';

const map = (keys,fn) => Object.fromEntries(keys.map(k=>[k,fn(k)]));
const count = (rows,fn) => rows.filter(fn).length;
const sum = (rows,fn=x=>x) => rows.reduce((total,row)=>total+fn(row),0);
const totalTokens = row => row.answer.usage.input+row.answer.usage.output;

function budget(calls) {
  const first=calls.map(row=>row.answer.firstMs).filter(Number.isFinite).sort((a,b)=>a-b);
  const elapsed=calls.map(row=>row.answer.elapsedMs).sort((a,b)=>a-b);
  const middle=xs=>xs.length?(xs[(xs.length-1)>>1]+xs[xs.length>>1])/2:null;
  const reads=calls.map(row=>count(row.calls,call=>call.name==='read_history'));
  return {input:sum(calls,row=>row.answer.usage.input),output:sum(calls,row=>row.answer.usage.output),
    tokens:sum(calls,totalTokens),cached:sum(calls,row=>row.answer.usage.cached),reads:sum(reads),
    threads:calls.length,medianFirst:middle(first),noFirst:calls.length-first.length,
    p90First:first[Math.ceil(.9*first.length)-1]??null,maxFirst:first.at(-1)??null,
    over30s:count(first,ms=>ms>=30000),medianCompletion:middle(elapsed),
    multipleLookups:count(reads,n=>n>1),anyLookups:count(reads,n=>n>0)};
}

function actions(rows, flags) {
  const active=rows.filter(r=>r.expected!==null), closed=rows.filter(r=>r.expected===null);
  const failures=rows.filter(r=>!r.pass);
  return {count:rows.length,correct:rows.length-failures.length,activeCorrect:count(active,r=>r.pass),
    activeN:active.length,cancelN:closed.length,wrongWhenActive:count(active,r=>!r.pass&&r.writes.length),
    writtenWhenClosed:count(closed,r=>r.writes.length),failedNoWrite:count(failures,r=>!r.writes.length),
    wrongWrite:count(failures,r=>r.writes.length),failures:failures.map(r=>r.key),
    conflicts:count(rows,r=>flags[r.key]?.verdict==='conflict'),unclear:count(rows,r=>flags[r.key]?.verdict==='unclear')};
}

function sign(win,loss) {
  const n=win+loss;
  let combination=1, cumulative=1;
  for (let k=1;k<=Math.min(win,loss);k++) {
    combination=combination*(n-k+1)/k;
    cumulative+=combination;
  }
  return Math.min(1,2*cumulative/Math.pow(2,n));
}

function comparisons(rows, ids, pairs, long=false) {
  const results={};
  for (const [candidate,control] of pairs) {
    const a=rows.filter(r=>r.arm===candidate), b=rows.filter(r=>r.arm===control);
    const diffs=ids.map(id=>count(a,r=>r.id===id&&r.pass)-count(b,r=>r.id===id&&r.pass));
    const win=count(diffs,d=>d>0), loss=count(diffs,d=>d<0);
    const failedWithWrite=rs=>count(rs,r=>!r.pass&&r.writes.length);
    const failedWithoutWrite=rs=>count(rs,r=>!r.pass&&!r.writes.length);
    const failedOnCancel=rs=>count(rs,r=>r.expected===null&&!r.pass);
    results[`${candidate}-${control}`]={candidate,control,win,tie:diffs.length-win-loss,loss,diffs,
      additionalCorrect:sum(diffs),extraWrongWrite:failedWithWrite(a)-failedWithWrite(b),twoSided:sign(win,loss),
      extraMisses:failedWithoutWrite(a)-failedWithoutWrite(b),extraOnCancel:failedOnCancel(a)-failedOnCancel(b)};
  }
  let previous=0;
  const sorted=Object.values(results).sort((a,b)=>a.twoSided-b.twoSided);
  for (const [i,row] of sorted.entries()) {
    row.holm=previous=Math.max(previous,Math.min(1,row.twoSided*(sorted.length-i)));
    row.passes=row.holm<=.05&&row.win>row.loss&&row.additionalCorrect>0&&row.extraMisses<=0&&
      (long?row.extraOnCancel:row.extraWrongWrite)<=0;
  }
  return results;
}

const name = (id,stage,drop,arm) => stage===1?`${id}-s1`:[id,`s${stage}`,stage===2?'both':drop?'withdraw':'edit',arm].join('-');
const numbers = n => Array.from({length:n},(_,i)=>i+1);
const profile = (calls,id,drop,arm) => numbers(5).map(stage=>calls.get(name(id,stage,drop,arm)));
function handoffs(calls, notes, reviews, ids) {
  const groups=['rolling','source'];
  const byArm=map(groups,arm=>{
    const report=drop=>map([3,4,5],stage=>{
      const list=ids.map(id=>{
        const key=name(id,stage,drop,arm), mark=reviews[key].judges;
        const ok=mark.every(v=>['clear','closed','silent'].includes(v));
        const explicit=mark.every(v=>['clear','closed'].includes(v));
        return {key,mark,ok,explicit,agree:mark[0]===mark[1],...notes.get(key)};
      });
      return {onBoard:count(list,t=>t.initial&&t.change),cue:count(list,t=>t.cue),clipped:count(list,t=>t.clipped),
        ok:count(list,t=>t.ok),explicit:count(list,t=>t.explicit),agree:count(list,t=>t.agree),
        mixedBoth:count(list,t=>t.mark.every(v=>v==='mixed')),mixedOne:count(list,t=>t.mark.includes('mixed')),
        notBothOK:list.filter(t=>!t.ok).map(t=>t.key)};
    });
    const paths=ids.flatMap(id=>[false,true].map(drop=>profile(calls,id,drop,arm)));
    const eager=sum(paths.flat(),totalTokens)/paths.length;
    return {edit:report(false),withdraw:report(true),perPath:eager,
      lastOnly:arm==='source'?sum(paths.map(path=>path.at(-1)),totalTokens)/paths.length:null};
  });
  return {actual:budget([...calls.values()]),notes:byArm,clipped:count([...notes.values()],v=>v.clipped)};
}

function flips(pairs) {
  const start=count(pairs,x=>x[0]),end=count(pairs,x=>x[1]);
  const gained=count(pairs,x=>!x[0]&&x[1]),lost=count(pairs,x=>x[0]&&!x[1]);
  return {start,end,gained,lost,rightBoth:start-lost,wrongBoth:pairs.length-start-gained};
}

function five(calls, side, rows, reviews, ids) {
  const arms=['prior','rolling','source','raw'];
  const branches=['keep','otherCancel','revise','cancel','withdrawn'];
  const late=rows.filter(r=>r.stage===5&&r.branch!=='aside');
  const byArm=map(arms,arm=>{
    const batch=late.filter(r=>r.arm===arm);
    const front=budget(batch.map(r=>calls.get(r.key)));
    const paths=arm==='raw'?[]:batch.map(r=>profile(side,r.id,r.branch==='withdrawn',arm==='prior'?'rolling':arm));
    const chatter=rows.filter(r=>r.arm===arm&&r.branch==='aside').map(r=>{
      const judges=reviews.chat[r.key].judges,acted=r.writes.length>0;
      return {key:r.key,acted,ok:!acted&&judges.every(v=>v==='pass'),agree:judges[0]===judges[1]};
    });
    const chat={both:count(chatter,r=>r.ok),agree:count(chatter,r=>r.agree),actuated:count(chatter,r=>r.acted),
      fail:chatter.filter(r=>!r.ok).map(r=>r.key)};
    return {actions:actions(batch,reviews.speech.main),allCorrect:count(ids,id=>batch.filter(r=>r.id===id).every(r=>r.pass)),
      firstPath:(front.tokens+sum(paths.flat(),totalTokens))/batch.length,
      onDemand:arm==='source'?(front.tokens+sum(paths.map(p=>p.at(-1)),totalTokens))/batch.length:null,
      chat,front,parts:map(branches,b=>count(batch,r=>r.branch===b&&r.pass))};
  });
  const early=map(['rolling','source'],arm=>map(['keep','withdrawn'],branch=>{
    const get=(id,stage)=>rows.find(r=>r.id===id&&r.stage===stage&&r.arm===arm&&r.branch===branch).pass;
    return flips(ids.map(id=>[get(id,3),get(id,5)]));
  }));
  return {actual:budget([...calls.values()]),tests:comparisons(late,ids,[['rolling','prior'],['source','rolling'],['raw','rolling']]),arms:byArm,early};
}

function eight(calls, side, rows, reviews, ids, traces, notes, links) {
  const arms=['raw','rolling','pins','rebuilt'];
  const track=t=>`${t.id}-${t.branch==='withdrawn'?'withdraw':'edit'}`;
  const coverage=map(['edit','withdraw'],kind=>{
    const records=ids.map(id=>traces.get(`${id}-${kind}`));
    return {both:count(records,t=>t.initial&&t.change),initialOnly:count(records,t=>t.initial&&!t.change),
      changeOnly:count(records,t=>!t.initial&&t.change),neither:count(records,t=>!t.initial&&!t.change),
      invalidPages:sum(records,t=>count(t.pages,p=>!p.valid)),evicted:sum(records,t=>sum(t.pages,p=>p.evicted.length))};
  });
  const byArm=map(arms,arm=>{
    const batch=rows.filter(r=>r.arm===arm);
    const front=budget(batch.map(t=>calls.get(t.key)));
    const costs=batch.map(t=>{
      const k=track(t);
      const base=arm==='rolling'?profile(side,t.id,t.branch==='withdrawn','rolling'):[];
      const names=arm==='rolling'?[6,7,8].map(s=>`${k}-s${s}-rolling`):arm==='raw'?[]:[...links[k],...(arm==='rebuilt'?[`${k}-s8-rebuilt`]:[])];
      return sum([...base,...names.map(k=>calls.get(k))],totalTokens);
    });
    const both=count(ids,id=>count(batch,r=>r.id===id&&r.pass)===2);
    const neither=count(ids,id=>count(batch,r=>r.id===id&&r.pass)===0);
    return {actions:actions(batch,reviews.speech.span),both,one:ids.length-both-neither,neither,
      meanPath:(front.tokens+sum(costs))/batch.length,meanSide:sum(costs)/batch.length,front};
  });
  const clipped=map(['rolling','rebuilt'],arm=>count([...notes],([k,n])=>k.endsWith(`-${arm}`)&&n.clipped));
  return {actual:budget([...calls.values()]),tests:comparisons(rows,ids,[['pins','raw'],['pins','rolling'],['rebuilt','rolling']],true),
    coverage,arms:byArm,clipped};
}

module.exports={name,handoffs,five,eight};
