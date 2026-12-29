'use strict';

// Original first-party simulation loop with equal-width aliases and no wall clock.
const assert = require('node:assert/strict');
require('../../sim/city.js');
const VehicleSim = require('../../sim/vehicle.js');
const createPorts = require('../../sim/ports.js');
const size = value => Buffer.byteLength(JSON.stringify(value));
const DAY = 86400000;
const n = 90;

module.exports = function trial(Bridge, config) {
  const world = {VehicleSim: class extends VehicleSim { constructor() { super(config); } }, createPorts};
  const readSave = trace => new world.VehicleSim().restore(trace);
    let sim=new world.VehicleSim(),ports=world.createPorts(sim),engine=new Bridge();
    const days=[],bad=[],wakeups=[],exposure=[],pending=new Map();
    function scan(tag){
      const tick=engine.scan(ports);
      if(tick.wake){
        const wire={current:tick.current,observations:tick.input};
        const rival=sim.state.profile==='乙驾'?'甲驾':'乙驾';
        if(JSON.stringify(wire).includes(rival+'的专属'))exposure.push({tag,day:days.length});
        wakeups.push({day:days.length,tag,reason:tick.reason,size:size(wire),new:tick.events.length,shown:tick.input.length});
      }
      return tick;
    }
    function dispatch(k,p){const r=sim.dispatch(k,p);assert.ok(r.ok,k+' '+r.message);return r;}
    function speak(text){
      const start=ports.act('speak',{segments:[text],segmentMs:600});
      assert.ok(start.ok);sim.advance(600);
      const receipt=ports.observe().events.findLast(e=>e.name==='speech.output.completed'&&e.ref===start.ref);
      return {complete:!!receipt,receipt};
    }
    const capture=tag=>{
      const t=scan(tag);
      if(!t.wake||t.reason!=='reminder'){bad.push({day:days.length,tag,reason:t.reason});return;}
      const d=t.current.reminders.filter(r=>r.status==='due');
      if(d.length!==1||pending.get(sim.state.profile)!==d[0]?.text)bad.push({day:days.length,tag,reason:'wrong payload'});
      if(d.length){
        const out=engine.settle(ports,t,speak(d[0].text),[{id:d[0].id}]);
        if(!out[0].r.ok)bad.push({day:days.length,tag,reason:'not closed'});
      }
    };
    const quiet=tag=>{const t=scan(tag);if(t.wake)bad.push({day:days.length,tag,reason:'duplicate '+t.reason});};
    for(let day=0;day<n;day++){
      const now=day*DAY;
      sim.advance(now-sim.state.now);
      const name=day%2?'乙驾':'甲驾';
      if(day){
        dispatch('occupant',{seat:0,person:name});dispatch('power',{mode:'on'});
        if(day>=2)capture('board');else quiet('first new driver');
      }else quiet('initial');
      if(day%20===0)dispatch('charge',{percent:90});
      const userWord=name+'的专属任务'+day;
      dispatch('utterance',{seat:0,text:'下次轮我开车时记得提醒我，'+userWord});
      const turn=scan('request');
      assert.equal(turn.reason,'speech');
      assert(ports.act('remind',{text:userWord,onBoardInDays:2}).ok);
      pending.set(name,userWord);
      for(let q=0;q<2;q++){
        const s=engine.lookup(ports,{query:q?'快充':'餐厅',limit:2,report:'park'},turn,p=>ports.act('lookup',p));
        assert(s.ok);assert(engine.cancel(ports,s.reportId).ok);
      }
      dispatch('navigate',{id:day%2?'home':'museum'});dispatch('drive',{});
      sim.advance(3600000);assert.equal(sim.state.gear,'P');
      quiet('arrival');
      // Unrelated non-personal events cross the simulator's 8,000-event ring.
      for(let k=0;k<48;k++){sim.advance(1000);dispatch('weather',{weather:k%2?'晴':'雨',outside:16+k%20});}
      quiet('idle');quiet('unchanged');
      dispatch('power',{mode:'off'});dispatch('occupant',{seat:0,person:null});quiet('off');
      if((day+1)%10===0){
        sim=readSave(sim.snapshot());ports=world.createPorts(sim);
        engine=new Bridge(JSON.parse(JSON.stringify(engine.snapshot())));
      }
      const h=engine.forUser(name);
      days.push({day:day+1,kept:h.history.length,reports:h.reports.length,handled:h.seenDue.length,vehicleEvents:sim.events.length,
        dropped:sim.droppedEvents,requestBytes:wakeups.at(-1).size,activeReminders:turn.current.reminders.filter(r=>['due','pending'].includes(r.status)).length,
        shownReminders:turn.current.reminders.length});
    }
    const trace=sim.snapshot();
    assert.deepEqual(readSave(trace).snapshot(),trace);
    const metrics={days:n,profileCount:engine.users.size,restarts:n/10,
      dropped:trace.dropped,totalEvents:trace.events.length+trace.dropped,calls:wakeups.length,boardCalls:wakeups.filter(x=>x.tag==='board').length,
      defects:bad.length,exposures:exposure.length,firstRequestBytes:days[0].requestBytes,lastRequestBytes:days.at(-1).requestBytes,
      peakRequestBytes:Math.max(...days.map(d=>d.requestBytes)),lastShownReminders:days.at(-1).shownReminders,latestJobCount:days.at(-1).reports,
      latestHandledCount:days.at(-1).handled,ledgerBytes:size(engine.snapshot()),actions:trace.actions.length};
    return {metrics,bad,exposure,days,wakeups,trace};
  }
