'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {build,edges}=require('./indexed.cjs');
const {seed,lines,setup,queries,query,check,trace,sizes,median,runs}=require('./cases.cjs');
const scan=require('./scan.json');
const hash=o=>require('node:crypto').createHash('sha256').update(JSON.stringify(o)).digest('hex');
const names=Object.keys(queries);
function measure(v,idx,n,expected){
  const raw=Object.fromEntries(names.map(k=>[k,{scan:[],indexed:[]}]));
  for(let i=0;i<runs;i++)for(let j=0;j<names.length;j++){
    const key=names[(i+j)%names.length];
    for(const mode of (i+names.indexOf(key))%2?['scan','indexed']:['indexed','scan']){
      const db=mode==='scan'?v:idx;
      const begin=process.hrtime.bigint();
      const result=query(db,n,key);
      const ns=Number(process.hrtime.bigint()-begin);
      assert.deepEqual(result,expected[key]);
      raw[key][mode].push(ns);
    }
  }
  return Object.fromEntries(names.map(k=>[k,Object.fromEntries(Object.entries(raw[k]).map(([mode,ns])=>
    [mode,{ns,medianMs:median(ns)/1e6}]))]));
}
function recompute(measureNow=false){
  assert.equal(scan.inputs,hash([seed,lines]));
  assert.equal(scan.runs,runs);
  assert.deepEqual(scan.queries,queries);
  assert.deepEqual(scan.points.map(t=>t.n),sizes);
  const controls=edges();
  const v=setup(),counts=[],results=[];
  let index;
  try{
    const {adapter,baseBytes,indexBytes,buildNs}=build(v);
    index={baseBytes,indexBytes,buildNs,sqlite:v.db.prepare('SELECT sqlite_version() v').get().v,
      node:process.version,platform:process.platform};
    for(const n of sizes){
      const expected=check(v,n),fromIndex=check(adapter,n);
      assert.deepEqual(fromIndex,expected);
      const replyHash=hash(expected);
      assert.equal(scan.points.find(p=>p.n===n).replyHash,replyHash);
      counts.push({n,after:expected});
      if(measureNow)results.push({n,replyHash,measurements:measure(v,adapter,n,expected)});
    }
  }finally{v.close();}
  trace(counts);
  assert.deepEqual(counts,scan.points.map(({n,filters})=>({n,filters})));
  if(measureNow)return {index,runs,controls,results};
  const saved=require('./indexed.json');
  assert.equal(saved.controls,controls);
  assert.equal(saved.runs,runs);
  assert.deepEqual(saved.results.map(p=>[p.n,p.replyHash]),scan.points.map(p=>[p.n,p.replyHash]));
  return saved;
}
function summarize(payload){
  const validate=entry=>{
    assert.equal(entry.ns.length,runs);
    assert(entry.ns.every(x=>Number.isSafeInteger(x)&&x>=0));
    assert.equal(entry.medianMs,median(entry.ns)/1e6);
    return entry.medianMs;
  };
  const rows=[];
  for(const a of payload.results){
    const old=scan.points.find(p=>p.n===a.n);
    for(const key of names){
      validate(old.timing[key]);
      const item=a.measurements[key];
      rows.push({lines:a.n,query:key,originalChecks:old.filters[key],
        scanMs:validate(item.scan),indexedMs:validate(item.indexed)});
    }
  }
  return rows;
}
function run(argv){
  const fresh=argv[0]==='--measure';
  assert(!argv.length||argv.length===1&&argv[0]==='--json'||fresh&&argv.length<=2,'Use --json or --measure [NEW.json].');
  const results=recompute(fresh);
  const rows=summarize(results);
  if(fresh&&argv[1])fs.writeFileSync(argv[1],JSON.stringify(results,null,2)+'\n',{flag:'wx'});
  if(argv[0]==='--json')console.log(JSON.stringify({rows,index:results.index,controls:results.controls},null,2));
  else{
    console.log(fresh?'Fresh local timings, ms':'Recorded medians, ms. Contents and filter counts recomputed offline.');
    console.table(rows);
    console.log({edgeChecks:results.controls,...results.index});
  }
}
if(require.main===module)run(process.argv.slice(2));
module.exports={summarize,recompute};
