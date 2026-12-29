'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const E=require('../research/compaction/engine.cjs');
const D=require('../research/compaction/design.cjs');
const M=require('../research/compaction/model.cjs');
const {sample,readSample}=require('../research/compaction/resample.cjs');
const {inspect}=require('../examples/inspect.cjs');
const {group}=require('../research/archive/read.cjs');

function temporary(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pa-sample-'));
  const file=path.join(tmp,'sample.jsonl');
  t.after(()=>{if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(tmp);});
  return file;
}
test('isolated fixture carries only actual cited text into a new window',async()=>{
  const q=await inspect();
  assert.equal(q[0].thread,q[1].thread);
  assert.notEqual(q[2].thread,q[0].thread);
  assert.equal(q[3].parts.自己的笔记.引用原文.length,1);
});
test('archive names are whitelisted and cannot address local files',()=>{
  for(const k of ['../sim/vehicle','constructor','__proto__',''])assert.throws(()=>group(k),/Unknown group/);
});
test('mirrors have identical later inputs but distinct historical requirements',()=>{
  for(const j of [0,2]){
    const [a,b]=D.stories.slice(j,j+2);
    const ask={arm:'tail',q:'past'};
    assert.deepEqual(M.request(a,ask),M.request(b,ask));
    assert.notDeepEqual(a.asks.past.action,b.asks.past.action);
    const maint={arm:'Q16',day:1};
    const req=M.request(a,maint);
    const env=M.environment(a,maint,req);
    assert.equal(env.invoke('read_history',{from:a.end[1]+1,to:a.end[1]+10}).rows.length,0);
    assert.throws(()=>env.invoke('set_temperature',{celsius:18}));
    assert.deepEqual(M.project(a,maint,null,{answer:{text:'[1,1,99999]'},calls:[]}).ids,[1]);
  }
});
test('submitting a second write fails even if the final state is correct',()=>{
  const s=D.stories[0],j={arm:'raw',q:'direct'};
  const env=M.environment(s,j,M.request(s,j));
  env.invoke('set_temperature',{celsius:25});
  env.invoke('set_temperature',{celsius:24});
  const grade=M.grade(s,j,{calls:env.calls,end:env.state(),answer:{text:''}});
  assert(grade.final&&grade.multiple&&grade.wrong&&!grade.ok);
});
test('fresh offline sample is replayable and can resume without repeating completed work',async t=>{
  const file=temporary(t);
  const result=await sample('--demo','homea-R16-now',file);
  assert.equal(result.results.turns,17);
  assert(result.results.rows.at(-1).score.ok);
  const saved=fs.readFileSync(file,'utf8').split('\n').slice(0,7).join('\n')+'\n';
  fs.writeFileSync(file,saved);
  const resumed=await sample('--demo','homea-R16-now','--resume='+file);
  assert.deepEqual(resumed.results.rows.at(-1).score,result.results.rows.at(-1).score);
  assert(fs.readFileSync(file,'utf8').startsWith(saved));
  await assert.rejects(sample('--demo','homea-R16-now',file),{code:'EEXIST'});
  await assert.rejects(sample('--demo','homeb-R16-now','--resume='+file));
});
test('replay rejects a modified question, action, inherited item, digest or missing record',async t=>{
  const file=temporary(t);
  await sample('--demo','homea-R1-now',file);
  const {items,target}=readSample(file);
  for(const change of [q=>{q[0].request='wrong';},q=>{q[1].actions[0].args.name='其他地方';},
    q=>{q[0].text='另外一句';},q=>{q[1].result='wrong';},q=>q.pop(),q=>q.reverse()]){
    const copy=structuredClone(items);change(copy);
    assert.throws(()=>E.replay(copy,target));
  }
});
test('a truncated last line is left untouched on resume',async t=>{
  const file=temporary(t);
  await sample('--demo','homea-R1-now',file);
  const damaged=fs.readFileSync(file,'utf8').slice(0,-3);
  fs.writeFileSync(file,damaged);
  await assert.rejects(sample('--demo','homea-R1-now','--resume='+file),/Incomplete sample/);
  assert.equal(fs.readFileSync(file,'utf8'),damaged);
});
test('external adapters receive the real tool interface and their source is checked on resume',async t=>{
  const file=temporary(t),adapter=file+'.cjs';
  try{
    fs.writeFileSync(adapter,"module.exports={ async generate({role,tools,invoke}){ if(role==='main'&&tools.find(t=>t.name==='set_temperature'))await invoke('set_temperature',{celsius:24});return {text:'fixture'};} };");
    const result=await sample('--adapter='+adapter,'aira-raw-direct',file);
    assert.equal(result.results.rows.at(-1).score.writes,1);
    fs.appendFileSync(adapter,'\n// revision');
    await assert.rejects(sample('--adapter='+adapter,'aira-raw-direct','--resume='+file),/Adapter file changed/);
  }finally{if(fs.existsSync(adapter))fs.unlinkSync(adapter);}
});
test('only discordant R1/R16 pairs prompt one matched repeat per arm',()=>{
  const rows=D.plan().filter(j=>j.q).map(j=>({...j,score:{ok:true}}));
  assert.equal(D.repeat(rows).length,0);
  for(const row of rows)if(row.arm==='R16'&&row.id==='homea')row.score.ok=false;
  assert.deepEqual(D.repeat(rows).map(D.id).sort(),['homea-R1-now-again','homea-R1-past-again',
    'homea-R16-now-again','homea-R16-past-again'].sort());
});
test('reading a whole range can skip evidence when each page is limited to twenty rows',()=>{
  const data=require('../research/compaction/replay.cjs').verify(
    require('../research/compaction/answers.json'),require('../research/compaction/verified.json'));
  const {trace,costs}=require('../research/compaction/trace.cjs');
  const traces=data.results.rows.filter(row=>row.q).map(row=>trace(data,row.key));
  const missed=traces.find(row=>row.key==='homeb-R16-other');
  assert.equal(missed.source[0],147);
  assert.equal(missed.steps.filter(t=>t.beforeWrite).length,9);
  assert(!missed.exactSourceReadBeforeWrite&&!missed.exactSourceInitially);
  assert(missed.steps[0].more&&missed.steps[0].last===20);
  assert(missed.score.wrong&&!missed.score.ok);
  const found=traces.find(row=>row.key==='homea-R16-past');
  assert(found.exactSourceReadBeforeWrite&&found.score.ok);
  assert.equal(costs(data).find(row=>row.arm==='R16').updateTokens,148572);
});
