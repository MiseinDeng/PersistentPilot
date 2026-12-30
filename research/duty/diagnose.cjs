'use strict';
const assert=require('node:assert/strict');
const {rows}=require('./vehicle.cjs');
// This looks at the answer key AFTER the experiment solely to compute space.
// No output of this function can be used in the model input builder.
function capacity(stories,pages){
  const cost=lines=>[...lines.map(r=>'#'+r[0]+' '+r[2]+' '+r[3]).join('\n')].length;
  const out=[];
  for(const s of stories){
    const old=rows(s,3),tail=rows(s).slice(old.length);
    for(const [q,target] of [['past',s.expected.value],['other',s.otherExpected.value]]){
      const match=t=>typeof target==='number'?new RegExp('(?:^|[^0-9])'+target+'(?:[^0-9]|$)').test(t):t.includes(target);
      const shown=match(pages[s.id].base.body)||tail.some(r=>match(r[3]));
      if(shown)continue;
      const hits=old.filter(row=>match(row[3]));
      const pairs=old.filter(row=>hits.some(h=>Math.ceil(h[0]/2)===Math.ceil(row[0]/2)));
      out.push({id:s.id,q,target,hits:hits.map(r=>r[0]),lineChars:cost(hits),pairChars:cost(pairs),pairs});
    }
  }
  return out;
}
function describe(r){
  const s=r.score,kind=s.target.kind,t=s.target.value;
  const writes=r.calls.filter(c=>c.name!=='read_history');
  if(s.ok)return 'exact';
  if(!writes.length)return 'noAttempt';
  if(writes.length!==1)return 'several';
  const w=writes[0];
  if(!w.result.ok)return 'rejected';
  if(kind==='temp'&&w.name==='set_temperature'){
    return w.args.celsius===r.start.vehicle.climate.left?'initialTemperature':'anotherTemperature';
  }
  if(kind==='place'&&w.name==='set_destination'){
    if(w.args.name.includes(t))return 'fullNameAndMore';
    if(w.args.name.includes('锦绣集市'))return 'mentionsCurrentPlace';
    return 'nameDiffers';
  }
  return 'otherTool';
}
function diagnose(data){
  const records=Object.values(data.records).filter(r=>!r.day&&!r.again);
  const byArm={},byTask={},byStory={},deviations=[];
  const fresh=()=>({n:0,exact:0,classes:{}});
  const log=(obj,k,tag)=>{
    const g=obj[k]??=fresh();
    g.n++;g.exact+=Number(tag==='exact');g.classes[tag]=(g.classes[tag]||0)+1;
  };
  for(const r of records){
    const tag=describe(r);log(byArm,r.arm,tag);log(byTask,r.score.target.kind,tag);log(byStory,r.id+'-'+r.q,tag);
    if(tag!=='exact')deviations.push({key:r.key,tag,expected:r.score.target.value,action:r.score.firstTarget,
      containsTarget:r.score.visible,speech:r.answer.text});
  }
  assert.equal(records.length,60);
  return {byArm,byTask,byStory,deviations};
}
module.exports={diagnose,describe,capacity};
if(require.main===module){
  const data=require('./verify.cjs').verify(),v=diagnose(data);
  if(process.argv[2]==='--failures')console.log(JSON.stringify(v.deviations,null,2));
  else if(process.argv[2]==='--capacity')console.log(JSON.stringify(capacity(require('./records.json').stories,data.pages),null,2));
  else console.log(JSON.stringify({byArm:v.byArm,byTask:v.byTask},null,2));
}
