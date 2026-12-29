'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {tailFit}=require('../research/buffer/replay.cjs');
const {evidence}=require('../research/aside/replay.cjs');
const {summarize}=require('../research/rubric/replay.cjs');

test('handoff keeps an unbroken suffix of whole turns, even with unused space',()=>{
  const turns=[54,74,86,95].map(n=>({meter:[n]}));
  assert.deepEqual(tailFit(turns,240),{left:59,omitted:2});
  assert.deepEqual(tailFit(turns,308),{left:53,omitted:1});
  assert.deepEqual(tailFit(turns,309),{left:0,omitted:0});
  assert.deepEqual(tailFit(turns,94),{left:94,omitted:4});
  assert.deepEqual(tailFit([],0),{left:0,omitted:0});
  assert.throws(()=>tailFit(turns,-1));
});

const arrival={id:1,name:'nav.route.arrived',seen:10,scope:'a',boot:1,data:{place:'park'}};
const speech={id:2,name:'speech.input.final',seen:30,scope:'a',boot:1,data:{text:'这里像水帘洞'}};
const question={...speech,id:3,seen:100,boot:2,data:{text:'上次的水帘洞在哪儿？'}};
const link=(...prior)=>evidence([...prior,question],'水帘洞');
test('an aside can link to the place at the time of speaking, never to a later arrival',()=>{
  const after={...arrival,id:4,seen:40,data:{place:'museum'}};
  assert.equal(link(arrival,speech,after).answer,'月湖公园');
  assert.equal(link(speech,after).answer,null);
  assert.equal(link(arrival).answer,null);
  const both=link(arrival,speech,after,{...speech,id:5,seen:50});
  assert.deepEqual(both.points.map(p=>p.place),['park','museum']);
  assert.equal(both.answer,null);
});

test('the place cannot be inferred across power cycles, scopes or a return to drive',()=>{
  for(const delta of [{scope:'b'},{boot:0},{data:{place:'park',waypoint:true}}]){
    assert.equal(link({...arrival,...delta},speech).answer,null);
  }
  const move={name:'hw.motion.gear',seen:20,scope:'a',boot:1,data:{gear:'D'}};
  assert.equal(link(arrival,move,speech).answer,null);
});

test('equal numbers of approved answers can conceal a change in both directions',()=>{
  const all=[2,2],split=[2,1],none=[0,0];
  const rows=[[all,split],[split,all],[none,none]].map(scores=>({scores}));
  const r=summarize(rows);
  assert.deepEqual(r.accepted,[1,1]);
  assert.deepEqual([r.lost,r.gained],[1,1]);
  assert.deepEqual(r.bothZero,[1,1]);
});
