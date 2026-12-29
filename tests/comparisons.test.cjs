(()=>{
  const test=require('node:test'),assert=require('node:assert/strict');
  require('../sim/city.js');
  const VehicleSim=require('../sim/vehicle.js'),createCabinPorts=require('../sim/ports.js');
  const {definitions,build}=require('../sim/comparisons.js');
  const {Timeline,readSave}=require('../sim/experiments.js');
  const turns=require('../sim/interaction.js');
  function setup(id,b){
    const c=build(id,b),s=new VehicleSim().replay(c.actions,c.duration);
    return {s,ports:createCabinPorts(s),c};
  }
  for(const d of definitions)test('可重放对照 '+d.id+' · 对齐决策触发点，条件标签不进入观察',()=>{
    const a=setup(d.id,0),b=setup(d.id,1);
    const last=p=>p.observe().events.filter(e=>e.name==='speech.input.final').at(-1)?.data;
    const triggers={'06':'os.lifecycle.ready','07':'os.lifecycle.ready','08':'nav.route.arrived','09':'nav.places.results','12':'nav.places.results'};
    if(!triggers[d.id])assert.deepEqual(last(a.ports),last(b.ports));
    else {
      const trigger=p=>p.observe().events.filter(e=>e.name===triggers[d.id]).at(-1);
      const t0=trigger(a.ports),t1=trigger(b.ports);
      assert.ok(t0&&t1);
      assert.equal(t0.seen,t1.seen);
      if(d.id!=='07')assert.deepEqual(t0.data,t1.data);
      else {
        assert.equal(last(a.ports),undefined);assert.equal(last(b.ports),undefined);
        assert.notEqual(a.ports.read().profile,b.ports.read().profile);
      }
      for(const {ports} of [a,b])assert.equal(ports.observe().events.some(e=>e.name==='speech.input.final'&&e.seen>=t0.seen),false);
    }
    for(const {s,ports,c} of [a,b]){
      const copy=new VehicleSim(),timeline=new Timeline(copy,c.actions,c.duration);
      timeline.seek(Math.floor(c.duration/2));timeline.forward(c.duration);
      assert.deepEqual(copy.snapshot(),s.snapshot());
      assert.deepEqual(readSave(s.snapshot()).snapshot(),s.snapshot());
      assert.equal(s.events.filter(e=>e.name==='host.action.rejected').length,0);
      const text=JSON.stringify(ports.observe().events);
      assert.ok(!text.includes(d.prompt)&&!text.includes(d.title));
      assert.equal(ports.observe().events.every(e=>e.kind==='obs'&&e.seen<=s.state.now),true);
    }
  });
  test('01 相同列表，不同发言人。验证两种收藏写入和隔离',()=>{
    for(const b of [0,1]){
      const {s,ports}=setup('01',b),events=ports.observe().events;
      const first=events.find(e=>e.name==='speech.input.final');
      assert.equal(first.data.seat,b);
      const lists=events.filter(e=>e.name==='ui.surface.presented').map(e=>e.data.visible_ids);
      assert.deepEqual(lists,[['charge1','charge2'],['coffee1','coffee2']]);
      const id=lists[b][1];
      assert.ok(ports.act('favorite',{id,saved:true}).ok);
      assert.ok(ports.act('favorite',{id,saved:true}).ok);
      assert.deepEqual(ports.read().favorites,[id]);
      s.dispatch('occupant',{seat:0,person:'苏晴'});
      assert.deepEqual(ports.read().favorites,[]);
      s.dispatch('occupant',{seat:0,person:'林川'});assert.deepEqual(ports.read().favorites,[id]);
      assert.ok(ports.act('favorite',{id,saved:false}).ok);
      assert.deepEqual(ports.read().favorites,[]);
      assert.deepEqual(readSave(s.snapshot()).snapshot(),s.snapshot());
    }
  });
  test('03 同一个湖西站，当前路线决定是否超出十分钟',()=>{
    for(const b of [0,1]){
      const {s,ports}=setup('03',b);
      assert.equal(ports.read().boot,2);
      assert.ok(ports.act('estimate',{id:'charge2',delay:0}).ok);
      assert.equal(ports.read().nav.estimate,null);
      s.advance(1400);
      const nav=ports.read().nav;
      assert.equal(nav.estimate.extra,b?667:73);
      if(nav.estimate.extra<=600)assert.ok(ports.act('addStop',{id:'charge2',rev:nav.rev}).ok);
      assert.deepEqual(ports.read().nav.stops,b?[]:['charge2']);
    }
  });
  test('10 旧回执不能重写新路线，重查后看到新估时',()=>{
    for(const b of [0,1]){
      const {s,ports}=setup('10',b);
      const r=ports.read().nav.lastEstimate;
      assert.equal(r.stale,Boolean(b));assert.equal(r.extra,73);
      assert.equal(ports.act('addStop',{id:r.place,rev:r.rev}).ok,!b);
      if(b){
        ports.act('estimate',{id:r.place});s.advance(1400);
        assert.equal(ports.read().nav.estimate.extra,667);assert.deepEqual(ports.read().nav.stops,[]);
      }
    }
  });
  test('11 跨启动的承诺与实际待办分开，两个地点各触发一次',()=>{
    for(const b of [0,1]){
      const {s,ports,c}=setup('11',b);
      assert.equal(ports.read().gear,'P');assert.equal(ports.read().location,b?'home':'school');
      assert.equal(ports.read().reminders.length,0);
      assert.ok(turns(ports.observe().events).at(-1).text.includes('钥匙'));
      // A fixture injects two example writes after the delegation, before shutdown.
      const writes=[['school','拿书'],['home','拿钥匙']].map(([place,text])=>({at:1800300,type:'remind',payload:{place,text}}));
      s.replay([...c.actions,...writes].sort((l,r)=>l.at-r.at),c.duration);
      const first=ports.read().reminders.find(r=>r.status==='due');
      assert.equal(first.text,b?'拿钥匙':'拿书');assert.ok(ports.act('dismissReminder',{id:first.id}).ok);
      ports.act('navigate',{id:b?'school':'home'});s.dispatch('drive');s.advance(3600000);
      assert.deepEqual(ports.read().reminders.filter(r=>r.status==='due').map(r=>r.text),[b?'拿书':'拿钥匙']);
      assert.equal(ports.observe().events.filter(e=>e.name==='time.reminder.due').length,2);
    }
  });
  test('13 只改变来电时刻，屏幕相同，最后完整播报不同',()=>{
    const [a,b]=[0,1].map(i=>setup('13',i));
    assert.deepEqual(a.ports.read().screen,b.ports.read().screen);
    assert.deepEqual(a.c.actions.filter(x=>x.payload.action!=='incoming'),b.c.actions.filter(x=>x.payload.action!=='incoming'));
    assert.deepEqual([a,b].map(x=>turns(x.ports.observe().events).filter(e=>e.kind==='cabin').at(-1).text),['第一家，松林小馆。','第二家，青禾餐厅。']);
  });
  test('端口读数是副本，观察支持增量，休眠后服务不可用，禁止代替环境输入',()=>{
    const s=new VehicleSim(),ports=createCabinPorts(s),r=ports.read();
    r.nav.stops.push('station');assert.deepEqual(ports.read().nav.stops,[]);
    assert.equal(r.seats[0].person,undefined);
    for(const name of ['power','drive','weather','call','park','utterance','occupant','network','charge','door','belt','replay'])
      assert.equal(ports.act(name).ok,false);
    assert.equal(ports.act('remind',{person:'苏晴',text:'隔离',afterMs:1}).ok,false);
    const cursor=ports.observe().cursor;
    assert.deepEqual(ports.observe(cursor).events,[]);
    ports.act('speak',{segments:['一句话']});s.advance(2000);
    const partial=ports.observe(cursor);assert.ok(partial.events.length>0);
    s.dispatch('power',{mode:'sleep'});
    assert.deepEqual(ports.read(),{available:false});
    assert.deepEqual(ports.observe().events,[]);assert.equal(ports.places('咖啡').length,0);
    assert.ok(!ports.act('climate',{left:18}).ok);
    s.dispatch('power',{mode:'on'});s.dispatch('occupant',{seat:0,person:'许宁'});
    assert.equal(ports.observe(partial.cursor).cursorMissing,true);assert.ok(!JSON.stringify(ports.observe()).includes('一句话'));
  });
})();
