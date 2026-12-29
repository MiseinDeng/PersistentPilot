'use strict';
// Exact simulator actions are append-only. The current state can be checked
// against the deterministic simulator on startup. No model can read this log.
const City=require('../sim/city.js');
const Vehicle=require('../sim/vehicle.js');
const format='journey/actions/1';

function restore(db,meta) {
  const sim=new Vehicle({city:City,dest:City.HOME});
  if(!meta)return sim;
  if(meta.schema!==format)return sim.restore(meta);
  const actions=[];
  for(const row of db.prepare('SELECT seq,body FROM vehicle_inputs ORDER BY seq').iterate()){
    if(row.seq!==actions.length+1)throw Error('模拟车辆操作记录缺失');
    actions.push(JSON.parse(row.body));
  }
  if(meta.count!==actions.length)throw Error('模拟车辆操作进度与存档不符');
  return sim.restore({schema:'vehicle-sim/1',config:meta.config,state:meta.state,actions});
}

class VehicleLog{
  constructor(vault){
    this.vault=vault;
    const meta=vault.get('cabin');
    this.sim=restore(vault.db,meta);
    this.through=meta?.schema===format?meta.count:0;
    vault.db.exec('CREATE TABLE IF NOT EXISTS vehicle_inputs(seq INTEGER PRIMARY KEY,body TEXT NOT NULL)');
    this.insert=vault.db.prepare('INSERT INTO vehicle_inputs(seq,body) VALUES (?,?)');
  }
  // Caller commits this alongside work state and accepted actions, or
  // invalidates this instance on failure. The legacy first save backfills once.
  save(){
    const {actions,config,state}=this.sim;
    if(this.through>actions.length)throw Error('不能在已有车辆操作上倒退存档');
    for(let i=this.through;i<actions.length;i++)this.insert.run(i+1,JSON.stringify(actions[i]));
    this.vault.put('cabin',{schema:format,config,state,count:actions.length});
    this.through=actions.length;
  }
}
module.exports={VehicleLog,restore};
