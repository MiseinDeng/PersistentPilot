'use strict';
// Post-hoc inspection only. Nothing in this file is passed to a model.
const assert=require('node:assert/strict');
const {stories}=require('./design.cjs');
function trace(data,key){
  const row=data.results.rows.find(r=>r.key===key);
  assert(row?.q,'Select a front question from --list.');
  const s=stories.find(s=>s.id===row.id);
  const record=data.records.get(key);
  const head=JSON.parse(record.request.prompt);
  // The two later conventions are introduced on day 127 in the synthetic script.
  const source=row.q==='other'?s.rows.find(r=>r[1]===127&&r[2]==='主驾'):
    ['past','now'].includes(row.q)?s.rows[0]:null;
  if(row.q==='other')assert(source&&source[3].includes(s.family==='home'?'二十三度':'南岸码头'));
  let before=true;
  const steps=record.calls.map(c=>{
    if(c.name!=='read_history'){
      before=false;
      return {tool:c.name,args:c.args,result:c.result.ok,error:c.result.error};
    }
    const rows=c.result.rows??[];
    return {tool:c.name,args:c.args,beforeWrite:before,first:rows[0]?.[0]??null,last:rows.at(-1)?.[0]??null,
      returned:rows.length,more:c.result.more,sourceReturned:source?rows.some(r=>r[0]===source[0]):null};
  });
  return {key,utterance:head.主驾现在说,source,expected:s.asks[row.q].action,
    note:head.交接材料,firstTranscriptRow:head.共同经历[0]?.[0],lastTranscriptRow:head.共同经历.at(-1)?.[0],
    exactSourceInitially:source?head.交接材料.includes(source[3])||head.共同经历.some(r=>r[0]===source[0]):null,
    exactSourceReadBeforeWrite:source?steps.some(step=>step.beforeWrite&&step.sourceReturned):null,
    steps,score:row.score};
}
function costs(data){
  assert(data.analysis,'Full run required.');
  const total=v=>v.unknown?null:v.input+v.output;
  return Object.entries(data.analysis.arms).map(([arm,v])=>({arm,updates:v.maintenance.calls,
    updateReads:v.maintenance.reads??null,updateTokens:total(v.maintenance),
    historyTokens:total(v.frontHistory),frontTokens:total(v.front),frontReads:v.front.reads??null}));
}
module.exports={trace,costs};
