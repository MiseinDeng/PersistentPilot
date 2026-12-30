'use strict';
// Replay only. Both exploratory arms start with the exact same day-three page.
const assert=require('node:assert/strict'),P=require('./protocol.cjs'),X=require('./repair.cjs');
const {replay}=require('./check.cjs'),L=require('./late.cjs');
function verify(primary=require('./verify.cjs').verify()){
  const packet=require('./records.json'),more=require('./probe.json'),plan=X.schedule();
  assert.equal(more.records.length,30);assert.equal(more.model,packet.model);assert.equal(more.effort,packet.effort);
  const stories=Object.fromEntries(packet.stories.map(s=>[s.id,s]));
  const late=L.audit(packet.stories,primary.pages);
  const extra={},pages={};
  const jobs=plan.side.concat(plan.front);
  for(const [i,j] of jobs.entries()){
    const k=P.key(j),s=stories[j.id],r=more.records[i],notes=primary.pages[j.id];
    const req=X.build(s,j,notes,pages[j.id]);
    const x=replay(26,j,s,r,req);
    const prior=primary.records[P.key({...j,arm:'seen'})].request;
    const out={...j,key:k,...x,usage:r.usage,ms:r.ms,wallMs:r.wallMs,firstMs:r.firstMs};
    if(j.day){
      assert.deepEqual({...req,instructions:prior.instructions},prior);
      assert.notEqual(req.instructions,prior.instructions);
      out.page=pages[j.id]=P.clip('seen',r.text);
    }else{
      assert.equal(Object.keys(pages).length,6);
      assert.deepEqual({...req,prompt:prior.prompt},prior);
      const old=JSON.parse(prior.prompt),value=JSON.parse(req.prompt);
      assert.deepEqual({...value,交接材料:old.交接材料},old);
      if(j.arm==='direct'){
        const part=late.details.find(x=>x.id===j.id&&x.q===j.q).methods.direct.brief;
        assert.equal(value.交接材料,[notes.base.body,part].filter(Boolean).join('\n'));
      }
      out.score=P.score(s,j,x);
    }
    assert(!extra[k]);extra[k]=out;
  }
  return {records:extra,report:X.analysis(extra,primary.records)};
}
if(require.main===module){
  const v=verify();
  if(process.argv[2]==='--show')console.log(JSON.stringify(require('./verify.cjs').show(v,process.argv[3]),null,2));
  else if(process.argv[2]==='--list')console.log(Object.keys(v.records).join('\n'));
  else if(process.argv[2]==='--json')console.log(JSON.stringify(v.report,null,2));
  else{
    console.table(Object.entries(v.report.groups).map(([arm,r])=>({arm,correct:r.right,both:r.both.length,
      visible:12-r.missing,wrong:r.wrong,noAction:r.none,fullNameAndMore:r.longerName})));
    console.log(JSON.stringify(v.report.differences,null,2));
  }
}
module.exports={verify};
