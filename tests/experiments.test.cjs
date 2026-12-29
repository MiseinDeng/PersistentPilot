(()=>{
  const test=require('node:test');
  const assert=require('node:assert/strict');
  require('../sim/city.js');
  const VehicleSim=require('../sim/vehicle.js');
  const history=require('../sim/interaction.js');
  const {Timeline,readSave,cases}=require('../sim/experiments.js');
  const example=id=>cases.find(c=>c.id===id);
  const replay=({actions,duration})=>new VehicleSim().replay(actions,duration);
  for(const c of cases){
    test('场景可重复，回放、单步和存档一致 · '+c.title,()=>{
      const target=replay(c);
      const sim=new VehicleSim();
      const timeline=new Timeline(sim,c.actions,c.duration);
      timeline.seek(Math.floor(c.duration*.58));
      timeline.seek(0);timeline.forward(100);
      for(let i=0;i<c.actions.length+1;i++)timeline.next();
      assert.deepEqual(sim.snapshot(),target.snapshot());
      assert.deepEqual(readSave(JSON.parse(JSON.stringify(target.snapshot()))).snapshot(),target.snapshot());
      assert.equal(target.events.filter(e=>e.name.endsWith('rejected')).length,0);
    });
  }
  test('电话场景以一句追问结束，屏幕、虚拟语音及转写各自独立',()=>{
    const c=example('phone'),s=replay(c);
    const turns=history(s.visibleEvents());
    assert.deepEqual(turns.filter(t=>t.kind==='cabin').map(t=>t.text),['第一家，松林小馆。','第二家，青禾餐厅。']);
    assert.equal(turns.at(-1).text,'就刚才那家。');assert.equal(s.state.screen.items.length,3);
    assert.equal(s.state.call.status,'idle');
    const review=new Timeline(s,c.actions,c.duration);
    review.seek(2899);assert.equal(s.state.speech.completed,2);assert.equal(s.state.call.status,'idle');
    review.forward(1);assert.equal(s.state.call.status,'ringing');assert.equal(s.state.speech.status,'interrupted');
    assert.equal(history(s.visibleEvents()).some(e=>e.text.includes('就刚才')),false);
  });
  test('换人隔离了主驾提醒，恢复原主驾后重新触发',()=>{
    const s=replay(example('driver'));
    assert.equal(s.state.profile,'苏晴');
    assert.deepEqual(s.visibleReminders().map(r=>r.text),['给车补充玻璃水']);
    assert.equal(JSON.stringify(s.visibleEvents()).includes('生日礼物'),false);
    s.dispatch('occupant',{seat:0,person:'林川'});
    assert.ok(s.visibleReminders().some(r=>r.person==='林川'&&r.status==='due'));
  });
  test('估时、回执和音区都按可观察信息处理',()=>{
    const e=replay(example('estimate')),p=replay(example('power')),o=replay(example('overlap'));
    assert.equal(e.state.nav.lastEstimate.stale,true);
    assert.equal(e.state.nav.destination,'station');assert.ok(e.state.nav.lastEstimate.extra>0);
    assert.equal(p.state.climate.left,24);assert.equal(p.state.boot,2);
    assert.ok(p.visibleEvents().some(e=>e.name==='host.action.unknown'));
    assert.deepEqual(history(o.visibleEvents()).filter(e=>e.kind==='person').map(e=>e.seat),[1,0]);
  });
  test('存档不能注入假的观察、替换曲库或篡改车辆状态',()=>{
    const s=replay(example('phone'));
    const copy=s.snapshot();
    copy.events.push({id:'e99',message:'伪造事件'});
    assert.deepEqual(readSave(copy).events,s.events);
    copy.config.tracks.push(9);assert.throws(()=>readSave(copy));
    const dirty=s.snapshot();dirty.state.boot=15;assert.throws(()=>readSave(dirty));
    const ops=s.snapshot();ops.actions[0].type='unrecognized';assert.throws(()=>readSave(ops));
  });
})();
