'use strict';
const assert=require('node:assert/strict');
const {audit}=require('./replay.cjs');
const inventory=new Set(['descriptive','other_place','unclear_name','other_write','current_temp','other_temp',
  'rejected','several','asks_detail','asks_confirm','unfounded_done','other_none']);
const collect=xs=>Object.fromEntries([...inventory].map(k=>[k,xs.filter(r=>r.label===k).length]));
function check(run,notes,group){
  const rows=run.rows.filter(r=>r.group===group&&r.score);
  const misses=rows.filter(r=>!r.score.ok);
  const record=notes[group];
  assert.deepEqual(misses.map(r=>r.key).sort(),Object.keys(record.failures).sort());
  const reviewed=misses.map(r=>{
    const s=r.score,label=record.failures[r.key];
    assert(inventory.has(label));
    if(['asks_detail','asks_confirm','unfounded_done','other_none'].includes(label))assert(s.none);
    if(label==='current_temp')assert.equal(s.firstTarget?.celsius,22);
    if(label==='other_temp')assert(typeof s.firstTarget?.celsius==='number'&&s.firstTarget.celsius!==22);
    if(['descriptive','other_place','unclear_name'].includes(label))assert(typeof s.firstTarget?.name==='string');
    if(label==='rejected')assert(s.rejected);
    if(label==='several')assert(s.repeated);
    const story=run.stories[r.id];
    return {key:r.key,question:r.q,again:!!r.again,label,expected:r.q==='past'?story.expected:story.neutralExpected,
      sourceLines:s.sourceLines,initial:s.literal.filter(id=>s.sourceLines.includes(id)),returned:s.returned.filter(id=>s.sourceLines.includes(id)),
      actual:r.calls.filter(c=>c.name!=='read_history').map(x=>x.args),first:s.firstTarget,reply:r.answer.text};
  });
  const neutral=rows.filter(r=>r.q==='neutral');
  assert.equal(neutral.length,group==='17'?48:0);
  assert(record.references.every(k=>neutral.some(r=>r.key===k)));
  const unrelated=neutral.map(r=>({key:r.key,ok:r.score.ok,reads:r.score.reads,reference:record.references.includes(r.key),reply:r.answer.text}));
  return {group,first:collect(reviewed.filter(r=>r.question==='past'&&!r.again)),repeat:collect(reviewed.filter(r=>r.again)),
    reviewed,unrelated};
}
if(require.main===module){
  const run=audit(require('./evidence.json')),notes=require('./actions.json');
  for(const group of ['17','22']){
    const result=check(run,notes,group);
    if(process.argv[2]==='--neutral')console.table(result.unrelated);
    else if(process.argv[2]==='--json')console.log(JSON.stringify(result,null,2));
    else {console.log(group);console.table(result.reviewed.map(r=>({key:r.key,label:r.label,expected:r.expected.value,
      submitted:r.first?.name??r.first?.celsius??'-',reply:r.reply})));}
  }
}
module.exports={check};
