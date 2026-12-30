'use strict';
const assert=require('node:assert/strict');
const {audit}=require('./replay.cjs');
const enough=label=>label==='linked'||label==='direct';
const n=(xs,fn)=>xs.filter(fn).length;
function check(run,review){
  assert.equal(review.length,32);
  const rows=review.map(r=>{
    const a=run.by17.get(r.key);
    assert(a&&a.q==='past'&&!a.again&&['kept','fresh','once','match'].includes(a.arm));
    const b=run.rows.find(v=>v.group==='22'&&v.key===r.key);
    assert(b);
    const input=JSON.parse(a.request.prompt),without=JSON.parse(b.request.prompt);
    assert.equal(input.交接材料,without.交接材料);assert.deepEqual(input.共同经历,without.共同经历);
    const source=[input.交接材料,...input.共同经历.map(t=>t[3])];
    for(const side of [r.primary,r.independent]){
      assert(['direct','linked','candidate','missing','conflict'].includes(side.label));
      assert(side.why.trim());
      if(side.label!=='missing')assert(side.quotes.length);
      for(const q of side.quotes)assert(q.trim()&&source.some(m=>m.includes(q)),r.code);
    }
    return {code:r.code,key:r.key,arm:a.arm,primary:r.primary.label,independent:r.independent.label,
      both:enough(r.primary.label)&&enough(r.independent.label),
      neither:!enough(r.primary.label)&&!enough(r.independent.label),
      ok17:a.score.ok,reads17:a.score.readsBefore,ok22:b.score.ok,wrong22:b.score.wrong,none22:b.score.none};
  });
  assert.equal(new Set(rows.map(r=>r.key)).size,32);
  assert.equal(new Set(rows.map(r=>r.code)).size,32);
  const section=xs=>({n:xs.length,okOpen:n(xs,r=>r.ok17),opened:n(xs,r=>r.reads17>0),
    okClosed:n(xs,r=>r.ok22),wrongClosed:n(xs,r=>r.wrong22),noWriteClosed:n(xs,r=>r.none22)});
  const summary=xs=>({sufficient:section(xs.filter(r=>r.both)),insufficient:section(xs.filter(r=>r.neither)),
    disputed:section(xs.filter(r=>!r.both&&!r.neither))});
  const byArm=Object.fromEntries(['kept','fresh','once','match'].map(a=>[a,summary(rows.filter(r=>r.arm===a))]));
  return {exactAgreement:n(rows,r=>r.primary===r.independent),byArm,pooled:summary(rows),rows};
}
if(require.main===module){
  const data=require('./ratings.json'),run=audit(require('./evidence.json'));
  const output=check(run,data);
  if(process.argv[2]==='--show'){
    const r=data.find(x=>x.code===process.argv[3]||x.key===process.argv[3]);
    assert(r,'Use --show C01 or --show d1b-kept-past');
    console.log(JSON.stringify({review:r,visible:JSON.parse(run.by17.get(r.key).request.prompt),
      outcome:output.rows.find(x=>x.key===r.key)},null,2));
  }else{
    console.log('Same labels',output.exactAgreement,'of 32');console.table(output.pooled);
    for(const [method,stats] of Object.entries(output.byArm)){console.log(method);console.table(stats);}
  }
}
module.exports={check};
