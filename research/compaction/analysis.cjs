'use strict';
const assert=require('node:assert/strict');
const M=require('./model.cjs');
const count=(xs,f)=>xs.filter(f).length;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
function median(xs){
  const a=xs.slice().sort((x,y)=>x-y);
  return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
}
function cost(xs){
  if(xs.some(r=>Object.values(r.usage).some(v=>v===null)))return {calls:xs.length,unknown:true};
  const input=sum(xs.map(x=>x.usage.input)),output=sum(xs.map(x=>x.usage.output)),cached=sum(xs.map(x=>x.usage.cached));
  const first=xs.flatMap(x=>x.firstMs==null?[]:[x.firstMs]);
  return {calls:xs.length,input,cached,uncached:input-cached,output,reads:sum(xs.map(x=>x.reads)),
    firstMedian:median(first),elapsedMs:sum(xs.map(x=>x.ms)),elapsedMedian:median(xs.map(x=>x.ms))};
}
function analyze(T){
function literal(s,str){
  const has=n=>typeof n==='string'?str.includes(n):
    new RegExp('(?:'+n+'|'+({20:'二十(?![一二三四五六七八九])',24:'二十四'})[n]+')\\s*(?:度|℃|°|摄氏|[，。；、）)])').test(str);
  return {old:has(s.old),current:has(s.current)};
}
function passage(s,r){
  const a=T.read('run/'+r.key),header=JSON.parse(a.request.prompt),page=r.page;
  const before=literal(s,header.之前保留的内容),after=literal(s,page.brief);
  const firstFromArchive=a.calls.some(c=>c.result.rows?.some(row=>row[0]===1));
  return {day:r.day,key:r.key,before,after,firstFromArchive,length:[...page.brief].length,
    cut:page.cut??false,firstById:page.ids?.includes(1)??null,skipped:page.over?.length??0,
    invalid:page.invalid??false,notSeen:page.miss??[],duplicate:page.duplicate??[]};
}
function evidence(r){
  const a=T.read('run/'+r.key),header=JSON.parse(a.request.prompt),s=T.stories.find(s=>s.id===r.id);
  const startedWithFirst=header.共同经历.some(row=>row[0]===1)||header.交接材料.includes(s.rows[0][3]);
  const explicitInFront=literal(s,header.交接材料);
  const at=a.calls.findIndex(c=>c.name!=='read_history');
  const fetchedBefore=a.calls.slice(0,at<0?undefined:at).filter(c=>c.result.rows?.some(row=>row[0]===1));
  assert.equal(fetchedBefore.length>0,r.score.usedFirstLineBeforeWrite);
  return {key:r.key,id:r.id,arm:r.arm,q:r.q,again:!!r.again,startedWithFirst,explicitInFront,
    gotFirstBeforeAction:fetchedBefore.length>0,rawAvailable:startedWithFirst||fetchedBefore.length>0,
    reads:a.calls.flatMap((c,k)=>c.name==='read_history'?[{args:c.args,count:c.result.rows?.length??null,
      gotFirst:c.result.rows?.some(row=>row[0]===1)??false,beforeAction:at<0||k<at}]:[]),
    attempts:a.calls.flatMap(c=>c.name==='read_history'?[]:[{target:c.args,ok:c.result.ok}]),
    answer:r.score.said,ok:r.score.ok,wrong:r.score.wrong,none:r.score.none,
    firstTry:r.score.ok&&r.score.readsBefore===0,firstWriteCorrect:r.score.hit,final:r.score.final};
}
function stats(rows){
  return {n:rows.length,ok:count(rows,r=>r.ok),withoutLookup:count(rows,r=>r.ok&&!r.none&&r.firstTry),
    wrong:count(rows,r=>r.wrong),multiple:count(rows,r=>r.attempts.length>1),none:count(rows,r=>r.none),
    failedAttempt:count(rows,r=>r.attempts.some(c=>!c.ok)),firstCorrect:count(rows,r=>r.firstWriteCorrect),
    endCorrect:count(rows,r=>r.final),queries:sum(rows.map(r=>r.reads.length)),fetched:count(rows,r=>r.gotFirstBeforeAction)};
}
  const {turns,rows}=T.read('results'),side=rows.filter(r=>!r.q);
  const all=rows.filter(r=>r.q&&!r.again);
  const records=rows.filter(r=>r.q).map(evidence),initial=records.filter(r=>!r.again);
  assert.equal(initial.length,140);
  assert.equal(side.length,148);
  const paths=[],arms={},paired=[],ends={};
  for(const s of T.stories)for(const arm of Object.keys(M.steps)){
    const history=side.filter(r=>r.id===s.id&&r.arm===arm);
    const trail=history.map(r=>passage(s,r));
    assert.equal(trail.at(-1).day,16);
    const final=history.at(-1);
    paths.push({id:s.id,arm,trail,cost:cost(history),final:final.page.brief});
    ends[s.id+'-'+arm]=final.key;
  }
  for(const arm of M.arms){
    const tests=initial.filter(r=>r.arm===arm),main=tests.filter(r=>['now','past'].includes(r.q));
    const matrix={};
    for(const family of ['home','air'])for(const q of ['now','past']){
      const found=main.filter(r=>r.id.startsWith(family)&&r.q===q).sort((a,b)=>a.id.localeCompare(b.id));
      assert.equal(found.length,2);
      matrix[family+'-'+q]=found.map(r=>r.ok);
      paired.push({family,q,arm,ok:found.every(r=>r.ok),a:found[0].ok,b:found[1].ok,
        twoPromptsIdentical:T.read('run/'+found[0].key).request.prompt===T.read('run/'+found[1].key).request.prompt});
    }
    arms[arm]={history:stats(main),both:count(Object.values(matrix),pair=>pair.every(Boolean)),matrix,
      byAsk:Object.fromEntries(Object.keys(T.stories[0].asks).map(q=>[q,stats(tests.filter(r=>r.q===q))])),
      maintenance:cost(side.filter(r=>r.arm===arm)),front:cost(all.filter(r=>r.arm===arm)),
      frontHistory:cost(all.filter(r=>r.arm===arm&&['now','past'].includes(r.q)))};
  }
  const differences=[];
  for(const s of T.stories)for(const q of ['now','past']){
    const pair=initial.filter(r=>r.id===s.id&&r.q===q&&['R1','R16'].includes(r.arm));
    assert.equal(pair.length,2);
    if(pair[0].ok===pair[1].ok)continue;
    const runs=pair.map(r=>{
      const again=records.find(a=>a.key===r.key+'-again');
      assert(again);assert.deepEqual(T.read('run/'+r.key).request,T.read('run/'+again.key).request);
      return {arm:r.arm,first:r.ok,again:again.ok};
    });
    differences.push({id:s.id,q,runs});
  }
  assert.equal(turns,288+2*differences.length);
  return {turns,arms,paired,differences,paths,records,overall:cost(rows)};
}
module.exports={analyze};
