(()=>{
  'use strict';
  require('../sim/city.js');
  const VehicleSim=require('../sim/vehicle.js');
  const createCabinPorts=require('../sim/ports.js');
  const {definitions,build}=require('../sim/comparisons.js');
  const [id,condition]=process.argv.slice(2);
  if(!id||id==='--list'){
    console.log('node tools/probe.cjs <编号> <A|B>');
    for(const d of definitions)console.log(d.id,d.title);
    return;
  }
  if(!definitions.some(d=>d.id===id)||!['A','B'].includes(condition)){
    console.error('参数无效。示例 node tools/probe.cjs 13 A');process.exitCode=2;return;
  }
  const {actions,duration}=build(id,condition==='A'?0:1);
  const sim=new VehicleSim().replay(actions,duration),ports=createCabinPorts(sim);
  // Do not supply the prompt, condition, true scenario state or expected output.
  console.log(JSON.stringify({current:ports.read(),events:ports.observe().events},null,2));
})();
