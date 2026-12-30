'use strict';
// Exploratory follow-up. A different objective at the same idle point, or the
// previously frozen question-time lexical selector. No controller changes.
const assert=require('node:assert/strict');
const P=require('./protocol.cjs'),T=require('./vehicle.cjs');
const original='找出容易遗漏或误用、值得补清的地方，尤其是后来才与前面连起来的事。有交接正文时对照实际内容，避免重复。';
const replacement='只看下一窗能读到的内容，检查哪些地方看似讲清了，实际却认不出原来是哪一个、分不清彼此或不知道在什么条件下才成立。逐一对照旧原话，优先补能消除这些混淆的具体依据。能直接辨认的不用再讲。关键表述照原话保留。';
function writer(days,base){
  const req=P.request({days},{arm:'seen',day:4},{base});
  assert.equal(req.instructions.split(original).length,2);
  return {...req,instructions:req.instructions.replace(original,replacement)};
}
function supplement(old,tail,word){
  // All candidates are earlier raw lines, not previous outputs of the LLM.
  return T.pick(old,tail,word,119);
}
function build(s,j,pages,addition){
  if(j.day){assert.equal(j.arm,'repair');return writer(s.days,pages.base);}
  const current=j.q==='past'?s.ask:s.other;
  let part;
  if(j.arm==='direct'){
    const old=T.rows(s,3),remaining=T.rows(s).slice(old.length);
    part={body:supplement(old,remaining,current).brief};
  }else{
    assert.equal(j.arm,'repair');assert(addition);part=addition;
  }
  return P.request(s,{arm:'seen',q:j.q},{base:pages.base,seen:part});
}
function schedule(){
  let state=2026122926;
  function shuffle(xs){
    const a=xs.slice();
    for(let i=a.length-1;i>0;i--){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const n=Math.floor((state/4294967296)*(i+1));
      [a[i],a[n]]=[a[n],a[i]];
    }
    return a;
  }
  const ids=P.schedule().side.slice(0,6).map(j=>j.id).sort();
  const side=shuffle(ids.map(id=>({id,arm:'repair',day:4})));
  const front=shuffle(ids.flatMap(id=>['repair','direct'].flatMap(arm=>['past','other'].map(q=>({id,arm,q})))));
  assert.equal(side.length,6);assert.equal(front.length,24);
  return {side,front};
}
function analysis(extra,primary){
  const groups={},matrix=[];
  const sum=(rows,k)=>rows.reduce((s,r)=>s+r.usage[k],0);
  const cost=rows=>({n:rows.length,input:sum(rows,'input'),cached:sum(rows,'cached'),output:sum(rows,'output')});
  const ids=schedule().side.map(j=>j.id).sort();
  const arms=['base','blind','seen','revise','repair','direct','raw'];
  for(const arm of arms){
    const src=['repair','direct'].includes(arm)?extra:primary;
    const xs=Object.values(src).filter(r=>r.arm===arm&&!r.again&&!r.day);
    const side=Object.values(src).filter(r=>r.arm===arm&&r.day);
    assert.equal(xs.length,12);
    const metric=f=>xs.filter(x=>f(x.score)).length;
    const success=ids.filter(id=>xs.filter(r=>r.id===id&&r.score.ok).length===2);
    const g={right:metric(s=>s.ok),both:success,missing:metric(s=>!s.visible),correctWithValue:metric(s=>s.visible&&s.ok),
      wrong:metric(s=>s.wrong),none:metric(s=>s.none),longerName:metric(s=>!s.ok&&s.target.kind==='place'&&!!s.firstTarget?.name?.includes(s.target.value)),
      clipped:side.filter(j=>j.page.truncated).length,side:cost(side),front:cost(xs)};
    groups[arm]=g;
  }
  for(const id of ids)for(const q of ['past','other']){
    const row={id,q};
    for(const arm of arms){
      const k=T.key({id,arm,q}),r=extra[k]||primary[k];
      row[arm]={ok:r.score.ok,visible:r.score.visible,wrote:r.score.firstTarget};
    }
    matrix.push(row);
  }
  const compare=(a,b)=>{
    const keys=f=>matrix.filter(x=>f(x[a],x[b])).map(v=>v.id+'-'+v.q);
    return {a,b,up:keys((x,y)=>!x.ok&&y.ok),down:keys((x,y)=>x.ok&&!y.ok),
      gainedText:keys((x,y)=>!x.visible&&y.visible),lostText:keys((x,y)=>x.visible&&!y.visible)};
  };
  return {total:cost(Object.values(extra)),groups,matrix,
    differences:[compare('seen','repair'),compare('revise','repair'),compare('base','direct'),compare('repair','direct')]};
}
module.exports={build,writer,schedule,analysis,supplement};
