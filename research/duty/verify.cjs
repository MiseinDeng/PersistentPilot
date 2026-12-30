'use strict';
// No model account, package manager, network, or write access is used.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createHash}=require('node:crypto'),P=require('./protocol.cjs'),{replay}=require('./check.cjs');
const read=k=>JSON.parse(fs.readFileSync(path.join(__dirname,k+'.json'),'utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
function integrity(){
  for(const [file,hash] of Object.entries(read('manifest'))){
    assert(/^[a-zA-Z0-9_.-]+$/.test(file)&&!file.startsWith('.'));
    assert.equal(sha(fs.readFileSync(path.join(__dirname,file),'utf8').replaceAll('\r\n','\n')),hash,'Changed file '+file);
  }
}
function verify(checkFiles=true){
  if(checkFiles)integrity();
  const d=read('records'),readers=read('ratings');
  assert.deepEqual([d.model,d.effort,d.version],['gpt-6-luna','low',1]);
  const stories=Object.fromEntries(d.stories.map(s=>[s.id,P.validate(s)]));
  assert.equal(Object.keys(stories).length,6);
  const pages={},records={},entries=[],scores={},plan=P.schedule();
  function one(j){
    const k=P.key(j),s=stories[j.id],notes=pages[j.id]??={};
    const r=d.records[entries.length];
    assert(!records[k]);assert.equal(k,r.key);
    const request=P.request(s,j,notes);
    if(j.again)assert.deepEqual(request,records[P.key({...j,again:false})].request);
    const execution=replay(25,j,s,r,request);
    const row={...j,key:k,usage:r.usage,ms:r.ms,firstMs:r.firstMs,wallMs:r.wallMs};
    if(j.day){
      assert(!r.calls.length);notes[j.arm]=row.page=P.clip(j.arm,r.text);
    }else scores[k]=row.score=P.score(s,j,execution);
    records[k]={...row,...execution};
    entries.push(row);
  }
  plan.side.forEach(one);
  plan.front.forEach(one);
  P.planRepeat(scores).forEach(one);
  assert.equal(entries.length,d.records.length);
  const report=require('./report.cjs').summarize(entries),ratings={},seen=new Set(),allocation={};
  for(const v of readers){
    const {key,code,a,answer}=v,r=records[key];assert(r.score&&!r.again&&r.arm!=='raw'&&!seen.has(key));
    assert.equal(a,r.q==='past'?0:1);seen.add(key);
    const {主驾现在说:question,...rest}=JSON.parse(r.request.prompt);
    const card={code,...rest,questions:[]};card.questions[a]=question;
    P.verify(card,a,answer);
    const reader=code[0],assigned=allocation[reader]??={};
    if(assigned[r.id])assert.equal(assigned[r.id],r.arm);
    assigned[r.id]=r.arm;
    const result=answer.kind==='unique'?(answer.value===r.score.target.value?'supported':'different'):answer.kind;
    const group=ratings[result]??={n:0,right:0,visible:0,written:0};
    group.n++;group.right+=Number(r.score.ok);group.visible+=Number(r.score.visible);group.written+=Number(!!r.score.firstTarget);
    r.reader={answer,result};
  }
  assert.equal(seen.size,48);
  assert.deepEqual(Object.values(allocation).map(v=>Object.keys(v).length),[6,6,6,6]);
  return {report,records,ratings,pages};
}
function show(data,k){
  const r=data.records[k];assert(r,'Unknown recorded key');
  const {instructions,tools,prompt}=r.request;
  return {key:k,instructions,tools:tools.map(t=>t.name),input:JSON.parse(prompt),reply:r.answer.text,
    actions:r.calls,page:r.page,score:r.score,reader:r.reader};
}
if(require.main===module){
  const data=verify(),{report,ratings}=data;
  if(process.argv[2]==='--show')console.log(JSON.stringify(show(data,process.argv[3]),null,2));
  else if(process.argv[2]==='--list')console.log(Object.keys(data.records).join('\n'));
  else{
    assert.equal(process.argv.length,2);
    const exploration=require('./review.cjs').verify(data).report;
    const stories=read('records').stories;
    const pairs=require('./pairs.cjs').audit(stories,data.pages,read('earlier'));
    const late=require('./late.cjs').audit(stories,data.pages);
    const labels={base:'原交接',blind:'独立补充',seen:'看页补充',revise:'自由重整',repair:'辨认复核',direct:'开口选句',raw:'全原话'};
    console.table(Object.entries(exploration.groups).map(([arm,x])=>({组别:['repair','direct'].includes(arm)?26:25,
      交接:labels[arm],办对:x.right,总问数:12,两问都对的故事:x.both.length,未写入:x.none,完整值在场:12-x.missing})));
    console.log(JSON.stringify({allTurns:report.total.n+exploration.total.n,turns:report.total.n,
      side:report.side.n,first:report.front.n,repeats:report.repeats,exploration:exploration.total,
      offlineChecks:{pairs:pairs.cases.length,late:late.details.length},
      compare:report.change,ratings,usage:{input:report.total.input,cached:report.total.cached,output:report.total.output}},null,2));
  }
}
module.exports={verify,show};
