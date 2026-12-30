'use strict';
const assert=require('node:assert/strict');
const hash=x=>require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fmt=r=>'#'+r[0]+' '+r[2]+' '+r[3];
const len=x=>Array.from(x).length;
const budgets=[300,150,600],volumes=[0,6,24];
const methods=['match','bridge','without','recent'];
function recent(old,tail,now,budget){
  const selected=[];
  let spent=0;
  for(const r of old.slice().reverse()){
    const n=len(fmt(r))+(selected.length?1:0);
    if(n+spent>budget)continue;
    selected.unshift(r);spent+=n;
  }
  return {ids:selected.map(r=>r[0]),brief:selected.map(fmt).join('\n')};
}
function expand(story,extra){
  const old=structuredClone(story.history.slice(0,-4));
  const tail=structuredClone(story.history.slice(-4));
  const day=old.at(-1)[1];
  for(const trip of extra)for(const [a,b] of trip){
    old.push([old.length+1,day,'主驾',a],[old.length+2,day,'澜行',b]);
  }
  for(let i=0;i<tail.length;i++)tail[i][0]=old.length+i+1;
  assert(old.concat(tail).every((r,i)=>r[0]===i+1));
  return {old,tail};
}
function choose(fn,old,tail,now,budget){
  const immutable=hash([old,tail]);
  const out=fn(old,tail,now,budget);
  assert.deepEqual(out,fn(old,tail,now,budget));
  assert.equal(hash([old,tail]),immutable);
  const {ids,brief}=out;
  assert(Array.isArray(ids)&&ids.every((x,i)=>Number.isInteger(x)&&x>0&&x<=old.length&&(!i||x>ids[i-1])));
  assert.equal(brief,ids.map(id=>fmt(old[id-1])).join('\n'));
  assert(len(brief)<=budget);
  return {ids,chars:len(brief),anchor:out.anchor??null,support:out.support??null};
}
function classify(rows){
  const stats=Object.fromEntries(methods.map(m=>[m,{all:0,any:0,hits:0,totalRows:0,chars:0}]));
  const delta=(a,b)=>rows.filter(r=>r[a].all&&!r[b].all).map(r=>r.name);
  for(const r of rows)for(const m of methods){
    const item=r[m],s=stats[m];
    s.all+=Number(item.all);s.any+=Number(item.found.length>0);s.hits+=item.found.length;
    s.totalRows+=r.sources.length;s.chars+=item.chars;
  }
  return {n:rows.length,canFit:rows.filter(r=>r.sourceChars<=r.budget).length,stats,
    newOnly:delta('bridge','match'),baselineOnly:delta('match','bridge'),
    gainFromStep:delta('bridge','without'),lossFromStep:delta('without','bridge')};
}
function evaluate(inputs,baseline,selector){
  const {stories,extra}=inputs;
  assert.equal(stories.length,12);assert.equal(extra.length,24);
  const fns={match:baseline.pick,bridge:selector.pick,without:selector.withoutStep,recent};
  const rows=[];
  for(const story of stories)for(const count of (story.study===17?volumes:[0])){
    const {old,tail}=expand(story,extra.slice(0,count));
    for(const q of story.asks)for(const budget of budgets){
      const name=story.id+'-'+q.q;
      const sources=q.ids;
      assert(sources.length===(story.study===17?2:1));
      assert(sources.every(id=>old[id-1][2]==='主驾'));
      const sourceChars=len(sources.map(id=>fmt(old[id-1])).join('\n'));
      const row={name,study:story.study,kind:story.kind,count,oldLines:old.length,budget,sources,sourceChars};
      for(const m of methods){
        const selected=choose(fns[m],old,tail,q.ask,budget);
        const found=sources.filter(id=>selected.ids.includes(id));
        row[m]={...selected,found,all:found.length===sources.length};
      }
      rows.push(row);
    }
  }
  assert.equal(rows.length,108);
  const summary=[];
  for(const kind of ['held','dev','single'])for(const count of (kind==='single'?[0]:volumes))for(const budget of budgets){
    const group=rows.filter(r=>r.kind===kind&&r.count===count&&r.budget===budget);
    assert.equal(group.length,kind==='single'?12:4);
    summary.push({kind,count,budget,...classify(group)});
  }
  const main=summary[0];assert(main.kind==='held'&&main.budget===300&&main.count===0);
  return {inputs:hash(inputs),summary,rows,follow:main.newOnly.length>=2&&main.baselineOnly.length===0};
}
function display(report){
  console.table(report.summary.map(s=>({group:s.kind,trips:s.count,budget:s.budget,n:s.n,fit:s.canFit,
    ...Object.fromEntries(methods.map(m=>[m,s.stats[m].all])),
    gained:s.gainFromStep.length,lost:s.lossFromStep.length})));
  console.log('Primary criterion for new model calls:',report.follow);
}
if(require.main===module){
  const input=require('./inputs.json'),baseline=require('./baseline.cjs'),selector=require('./index.cjs');
  const actual=evaluate(input,baseline,selector);
  assert.deepEqual(actual,require('./results.json'));
  if(process.argv[2]==='--show'){
    const [name,count=0,budget=300]=process.argv.slice(3);
    const row=actual.rows.find(r=>r.name===name&&r.count===Number(count)&&r.budget===Number(budget));
    assert(row,'Unknown row');
    const story=input.stories.find(s=>name.startsWith(s.id+'-'));
    const {old}=expand(story,input.extra.slice(0,row.count));
    console.log(story.asks.find(q=>story.id+'-'+q.q===name).ask);
    console.log('Marked sources:',row.sources.map(id=>fmt(old[id-1])));
    for(const m of methods)console.log(m,JSON.stringify(row[m]),'\n'+row[m].ids.map(id=>fmt(old[id-1])).join('\n'));
  }else display(actual);
}
module.exports={evaluate,display,expand,choose,recent,hash};
