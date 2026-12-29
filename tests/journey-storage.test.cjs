'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Vault}=require('../duo/vault.cjs');
const {Road}=require('../journey/road.cjs');
const {compare}=require('../journey/footprint.cjs');
const {compare:backlog}=require('../journey/backlog.cjs');

test('inert work may leave a bounded view, be paged back after restart and resume exactly once',async()=>{
  const r=await backlog([1,4,12],2);
  assert.equal(r.identicalVehicle,true);
  const a=r.unpaged.checkpoints.at(-1),b=r.paged.checkpoints.at(-1);
  assert.equal(r.paged.pages,2);
  assert.equal(a.visible,12);
  assert.equal(b.visible,2);
  assert.equal(b.other,10);
  assert.ok(b.inputBytes<a.inputBytes);
  assert.deepEqual(r.paged.heard,['青禾餐厅','东桥食堂']);
});

test('old full snapshots open in the new log and append only new actions',t=>{
  const v=new Vault();t.after(()=>v.close());
  const first=new Road(v);
  first.feed('utterance',{text:'待处理的原话'});
  first.feed('navigate',{id:'office'});
  first.feed('drive',{});first.feed('advance',45000);
  v.put('cabin',first.sim.snapshot());
  v.put('journey',{engine:first.engine.snapshot(),state:first.state});
  const restored=new Road(v);
  assert.deepEqual(restored.sim.snapshot(),first.sim.snapshot());
  assert.deepEqual(restored.state.inbox,first.state.inbox);
  v.transaction(()=>restored.save());
  const rows=()=>v.db.prepare('SELECT count(*) AS n FROM vehicle_inputs').get().n;
  assert.equal(rows(),3);
  restored.feed('advance',3500);
  v.transaction(()=>restored.save());
  assert.equal(rows(),3);
  restored.feed('park',{});
  v.transaction(()=>restored.save());
  assert.equal(rows(),4);
  const before=v.last('林川');
  assert.deepEqual(new Road(v).sim.snapshot(),restored.sim.snapshot());
  assert.equal(v.last('林川'),before);
});

test('an incomplete journal fails before any new action is submitted',t=>{
  const v=new Vault();t.after(()=>v.close());
  const road=new Road(v);
  road.feed('utterance',{text:'下一句'});v.transaction(()=>road.save());
  v.db.exec('UPDATE vehicle_inputs SET seq=3 WHERE seq=1');
  assert.throws(()=>new Road(v),/记录缺失/);
});

test('the bounded simulator check compares payload sizes and restores both clocks at each cut',()=>{
  const [a,b]=compare([3,9]);
  assert.equal(a.actions,9);assert.equal(b.actions,27);
  assert.ok(a.restored&&b.restored);
  assert.ok(b.incrementalVehicleBytes<b.fullVehicleBytes);
  assert.ok(b.incrementalVehicleBytes/a.incrementalVehicleBytes<b.fullVehicleBytes/a.fullVehicleBytes);
});
