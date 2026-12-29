'use strict';
// Only serialization volume of the simulated vehicle checkpoint. Does not
// estimate device writes, KV cache, model token use or end-to-end latency.
const assert=require('node:assert/strict');
const {Vault}=require('../duo/vault.cjs');
const {Road}=require('./road.cjs');
function compare(days=[6,12,24,48,96]){
  const v=new Vault(), out=[];
  const bytes=x=>Buffer.byteLength(JSON.stringify(x));
  let prior=0,full=0,logged=0,work=0;
  try {
    let road=new Road(v);
    for(let d=1;d<=Math.max(...days);d++){
      const items=[['climate',{left:21+d%3}],['advance',1000],['power',{mode:'off'}],
        ['advance',86399000],['power',{mode:'on'}]];
      for(const [type,p] of items) {
        v.transaction(()=>{
          assert.ok(road.feed(type,p).ok);road.save();
        });
        const previous=road.sim.snapshot();
        full+=bytes(previous);
        const meta=v.get('cabin');
        logged+=bytes(meta);
        work+=bytes(v.get('journey'));
        const added=v.db.prepare('SELECT seq,body FROM vehicle_inputs WHERE seq>? ORDER BY seq').all(prior);
        for(const item of added){
          assert.equal(item.seq,++prior);
          logged+=Buffer.byteLength(item.body);
        }
        assert.equal(prior,previous.actions.length);
      }
      if(days.includes(d)){
        const world=road.sim.snapshot(), tasks=road.engine.snapshot(), last=v.last(road.current().profile);
        road=new Road(v);
        assert.deepEqual(road.sim.snapshot(),world);
        assert.deepEqual(road.engine.snapshot(),tasks);
        assert.equal(v.last(road.current().profile),last);
        out.push({days:d,checkpoints:d*items.length,actions:prior,fullVehicleBytes:full,
          incrementalVehicleBytes:logged,schedulerBytes:work,events:world.events.length,restored:true});
      }
    }
    return out;
  }finally{v.close();}
}
if(require.main===module)console.log(JSON.stringify(compare(),null,2));
module.exports={compare};
