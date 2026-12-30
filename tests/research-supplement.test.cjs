'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8').replaceAll('\r\n','\n');
function checkSelectors(){
  const B=require('../research/bridge/replay.cjs'),E=require('../research/echo/replay.cjs');
  const inputs=require('../research/bridge/inputs.json'),baseline=require('../research/bridge/baseline.cjs');
  const method=require('../research/bridge/index.cjs'),items=require('../research/echo/items.json');
  const first=B.evaluate(inputs,baseline,method);
  assert.deepEqual(first,require('../research/bridge/results.json'));
  const changed=first.rows.filter(r=>r.bridge.all!==r.without.all);
  assert.deepEqual(changed.map(r=>[r.name,r.budget,r.count,r.without.all]),
    [['aira-other',150,0,true],['airb-other',150,0,true]]);
  E.confirm(read('research/bridge/index.cjs'),read('research/echo/skip.cjs'));
  const second=E.evaluate(items,inputs,baseline,method);
  assert.deepEqual(second,require('../research/echo/results.json'));
  const probe=require('../research/retrieval/replay.cjs').evaluate();
  assert.deepEqual(probe,require('../research/retrieval/results.json'));
  return {exposures23:first.rows.length,exposures24:second.results.length,held24:second.summary[0].held.n,
    archivedQuestions:probe.experiments.length,emptyReads:probe.shadow.length};
}
function checkAddress(){
  const address=require('../research/address/replay.cjs');
  const expected=require('../research/address/verified.json');
  assert(expected.records,'Address responses not bundled');
  const review=address.verify(require('../research/address/archive.json'),require('../research/address/records.json'),expected);
  assert.equal(review.planned,32);assert.equal(review.unstarted.length,0);
  assert.equal(review.completed+review.unavailable.length,32);
  assert.equal(review.historicalControls.length,12);assert.equal(review.anchors.length,2);
  const merged=require('../research/address/compare.cjs').summarize(review);
  assert.equal(merged.total.n,review.completed);
  return {collected21:review.completed,missing21:review.unavailable.length,replayed19:review.historicalControls.length};
}
function checkCarry(){
  const C=require('../research/carry/replay.cjs'),notes=require('../research/carry/ratings.cjs');
  const data=require('../research/carry/evidence.json'),result=C.audit(data);
  const ratings=notes.check(result,require('../research/carry/ratings.json'));
  for(const group of ['17','22'])require('../research/carry/actions.cjs').check(result,require('../research/carry/actions.json'),group);
  const bridge=require('../research/bridge/inputs.json');
  const groups=C.report(result);
  assert.equal(groups.length,2);
  const ids=new Set(result.rows.filter(r=>r.group==='17'&&!r.again&&r.q==='past').map(r=>r.id));
  assert.equal(ids.size,8);
  const protocol=require('../research/carry/protocol.cjs');
  for(const id of ids){
    const v=result.stories[id],w=bridge.stories.find(x=>x.study===17&&x.id===id);
    assert.deepEqual(protocol.rows(v),w.history);assert.equal(w.asks[0].ask,v.ask);
    assert.deepEqual(w.asks[0].ids,protocol.sourceLines(v));
    for(const arm of protocol.arms){
      const open=result.by17.get(id+'-'+arm+'-past');
      const closed=result.rows.find(r=>r.group==='22'&&r.key===open.key);
      assert.deepEqual(protocol.withoutLookup(open.request),closed.request);
      assert.equal(closed.score.reads,0);
    }
  }
  return {collected17:result.rows.filter(x=>x.group==='17').length,collected22:result.rows.filter(x=>x.group==='22').length,
    cards:ratings.rows.length,sameLabel:ratings.exactAgreement};
}

require('../research/bridge/index.test.cjs');
test('rebuild sentence selection, echo suppression and the empty lookup probes',()=>{
  assert.deepEqual(checkSelectors(),{exposures23:108,exposures24:64,held24:8,archivedQuestions:28,emptyReads:9});
});
test('replay both address histories and their original handoffs',()=>{
  assert.deepEqual(checkAddress(),{collected21:32,missing21:0,replayed19:12});
});
test('removing lookup leaves the paired requests unchanged and the bridge reuses their source rows',()=>{
  assert.deepEqual(checkCarry(),{collected17:176,collected22:64,cards:32,sameLabel:32});
});
