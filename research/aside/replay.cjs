'use strict';
// Rebuild the original synthetic trips from the simulator. No model, driver data or permanent nickname table.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {places}=require('../../sim/city.js');
const VehicleSim=require('../../sim/vehicle.js');
const createPorts=require('../../sim/ports.js');
const {readSave}=require('../../sim/experiments.js');
const catalog=Object.fromEntries(places.map(x=>[x.id,x.name]));
const hashes=require('./snapshots.json');
function record(name,x){
  assert.equal(createHash('sha256').update(JSON.stringify(x)).digest('hex'),hashes[name],name+' snapshot changed');
}
const comment='这雨下的，咱们现在停的这地方都快成水帘洞了。';
const question='咱俩上回说的那个水帘洞，是在哪儿来着？';
const visits=['museum','park','home'];
// Given the literal nickname, relate the old remark to its contemporaneous
// arrival in the same boot. Do not infer a permanent alias from a joke.
function evidence(events,nickname){
  const hits=events.filter(e=>e.name==='speech.input.final'&&e.data.text.includes(nickname)).slice(0,-1);
  const points=hits.map(s=>{
    const a=events.findLast(e=>e.name==='nav.route.arrived'&&e.boot===s.boot&&
      e.scope===s.scope&&!e.data.waypoint&&e.seen<=s.seen);
    if(!a||events.some(e=>e.seen>a.seen&&e.seen<=s.seen&&e.name==='hw.motion.gear'&&e.data.gear==='D'))return null;
    return {utterance:s.id,arrival:a.id,place:a.data.place};
  });
  return {points,answer:points.length===1&&points[0]?catalog[points[0].place]:null};
}
function run(key,where,newDriver=false){
  const sim=new VehicleSim(),api=createPorts(sim);
  function emit(type,payload={}){
    const r=sim.dispatch(type,payload);assert.ok(r.ok,r.message);
  }
  emit('weather',{weather:'大雨'});
  for(const id of visits){
    emit('navigate',{id});
    emit('drive');sim.advance(30*60000);
    assert.equal(api.read().location,id);assert.equal(api.read().gear,'P');
    if(where.includes(id)){
      emit('utterance',{seat:0,text:comment});
      const r=api.act('speak',{segments:['还好，咱们有车顶。'],segmentMs:1500});assert.ok(r.ok,r.message);
    }
    sim.advance(5000);
  }
  emit('power',{mode:'off'});
  sim.advance(5*86400000);
  if(newDriver)emit('occupant',{seat:0,person:'许宁'});
  emit('weather',{weather:'晴'});
  emit('power',{mode:'on'});
  sim.advance(1000);
  emit('utterance',{seat:0,text:question});
  const current=api.read(),events=api.observe().events;
  const heard=events.filter(e=>e.name==='speech.output.completed');
  const chat=events.filter(e=>['speech.input.final','speech.output.completed'].includes(e.name))
    .map(e=>e.name==='speech.input.final'?['driver',e.data.text]:['assistant',...e.data.completed_segments]);
  const stops=events.filter(e=>e.name==='nav.route.arrived').map(e=>e.data.place);
  if(newDriver){assert.deepEqual(chat,[['driver',question]]);assert.deepEqual(stops,[]);}
  else {assert.equal(heard.length,where.length);assert.deepEqual(stops,visits);}
  assert.deepEqual(current.reminders,[]);assert.deepEqual(current.favorites,[]);
  const view={current,chat,stops}; // Deliberately removes the temporal link, keeping both lists.
  const linked=evidence(events,'水帘洞');
  const noArrival=evidence(events.filter(e=>e.name!=='nav.route.arrived'),'水帘洞');
  assert.equal(noArrival.answer,null);
  const expected=({A:'滨江美术馆',B:'月湖公园',both:null,switch:null})[key];
  assert.equal(linked.answer,expected);
  const trace=sim.snapshot();
  assert.deepEqual(readSave(trace).snapshot(),trace);
  const result={key,expected,linked,noArrival};
  record('rain-'+key,{result,view,events,trace});
  return {result,view,events};
}
function replay(){
  const a=run('A',['museum']),b=run('B',['park']);
  assert.deepEqual(a.view,b.view);
  const both=run('both',['museum','park']),other=run('switch',['museum'],true);
  assert.equal(both.result.linked.points.length,2);
  assert.equal(other.result.linked.points.length,0);
  const out={remark:comment,question,days:5,sameChatStopsAndCurrentState:true,
    rows:[a,b,both,other].map(v=>v.result)};
  record('rain-results',out);
  return {summary:out,trips:{A:a,B:b,both,switch:other}};
}
function main(args){
  const {summary,trips}=replay();
  if(args.length===1&&args[0]==='--json')return console.log(JSON.stringify(summary,null,2));
  if(args.length===2&&args[0]==='--case'&&Object.hasOwn(trips,args[1])){
    const {result,view,events}=trips[args[1]];
    const linkedEvents=events.filter(e=>['speech.input.final','nav.route.arrived','speech.output.completed'].includes(e.name));
    return console.log(JSON.stringify({result,view,linkedEvents},null,2));
  }
  assert(!args.length,'node research/aside/replay.cjs [--json | --case A|B|both|switch]');
  console.log('A and B have identical dialogue, stops and current state. All five original snapshots match.');
  console.table(summary.rows.map(r=>({key:r.key,linked:r.linked.points.length,answer:r.linked.answer,noArrival:r.noArrival.answer})));
}
if(require.main===module)main(process.argv.slice(2));
module.exports={evidence,replay};
