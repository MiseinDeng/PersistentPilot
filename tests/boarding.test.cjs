(()=>{
  'use strict';
  const test=require('node:test'),assert=require('node:assert/strict');
  require('../sim/city.js');
  const VehicleSim=require('../sim/vehicle.js'),createPorts=require('../sim/ports.js');
  const {readSave}=require('../sim/experiments.js');
  const HOUR=3600000;
  function lab(){
    const sim=new VehicleSim(),ports=createPorts(sim);
    function board(person,elapsed){
      assert.ok(sim.dispatch('power',{mode:'off'}).ok);
      assert.ok(sim.dispatch('occupant',{seat:0,person:null}).ok);
      sim.advance(elapsed);
      assert.ok(sim.dispatch('occupant',{seat:0,person}).ok);
      assert.ok(sim.dispatch('power',{mode:'on'}).ok);
    }
    return {sim,ports,board};
  }
  test('自然日的首次上车与延时 24 小时是两个独立条件，主驾变化不会提前触发',()=>{
    const {sim,ports,board}=lab();
    assert.ok(ports.act('remind',{onBoardInDays:1,text:'本人去取票'}).ok);
    assert.ok(ports.act('remind',{afterMs:24*HOUR,text:'24 小时后'}).ok);
    board('林川',HOUR);
    assert.deepEqual(ports.read().reminders.map(r=>r.status),['pending','pending']);
    board('许宁',20*HOUR);
    assert.deepEqual(ports.read().reminders,[]);
    assert(!JSON.stringify(ports.observe()).includes('取票'));
    board('林川',HOUR);
    assert.deepEqual(ports.read().reminders.map(r=>r.status),['due','pending']);
    assert.equal(ports.read().reminders[0].onBoardDay,2);
    assert.ok(ports.act('dismissReminder',{id:'r1'}).ok);
    board('林川',3*HOUR);
    assert.deepEqual(ports.read().reminders.map(r=>r.status),['done','due']);
    assert.equal(sim.events.filter(e=>e.name==='time.reminder.due'&&e.data.id==='r1').length,1);
    assert.deepEqual(readSave(sim.snapshot()).snapshot(),sim.snapshot());
  });
  test('单独重启不算上车，错过指定日的待办不会在更晚日期触发',()=>{
    const {sim,ports,board}=lab();
    assert.ok(ports.act('remind',{onBoardInDays:1,text:'现场取票'}).ok);
    sim.dispatch('power',{mode:'off'});sim.advance(23*HOUR);sim.dispatch('power',{mode:'on'});
    assert.equal(ports.read().reminders[0].status,'pending');
    board('林川',24*HOUR);
    assert.equal(ports.read().reminders[0].status,'expired');
    assert.equal(ports.act('cancelReminder',{id:'r1'}).ok,false);
    assert(!ports.observe().events.some(e=>e.name==='time.reminder.due'));
    assert.deepEqual(readSave(sim.snapshot()).snapshot(),sim.snapshot());
  });
  test('当前主驾可以撤回上车提醒，不能绑定其他人、共享、延时、位置或零天',()=>{
    const {sim,ports,board}=lab();
    for(const p of [{person:'许宁'},{person:null},{afterMs:20},{place:'school'},{onBoardInDays:1.25},{onBoardInDays:0},{onBoardInDays:366}]){
      assert.equal(ports.act('remind',{text:'私人内容',onBoardInDays:1,...p}).ok,false);
    }
    assert.ok(ports.act('remind',{text:'已撤回的事项',onBoardInDays:1}).ok);
    assert.ok(ports.act('cancelReminder',{id:'r1'}).ok);
    board('林川',23*HOUR);
    assert.equal(ports.read().reminders[0].status,'cancelled');
    assert.deepEqual(readSave(sim.snapshot()).snapshot(),sim.snapshot());
  });
})();
