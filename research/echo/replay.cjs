'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {choose,expand}=require('../bridge/replay.cjs');
const skip=require('./skip.cjs');
const settings=[[300,0],[150,0],[600,0],[300,24]];
function confirm(code,updated){
  const old='if (chosen.has(row) || !fits(row)) continue;';
  const replacement='if (Math.ceil(row.id/2) === Math.ceil(anchor.id/2) || chosen.has(row) || !fits(row)) continue;';
  assert.equal(code.split(old).length,2);assert.equal(code.replace(old,replacement),updated);
}
function rows(s){
  assert(/^e[1-8]$/.test(s.id));
  assert.equal(s.days.length,4);assert(s.days.every(d=>d.length>=5&&d.length<=6));
  assert.equal(s.tail.length,2);
  assert([s.ask,s.reason,s.answer].every(t=>typeof t==='string'&&t.trim()));
  const history=[],ids=[];
  for(const [day,pairs] of [...s.days,s.tail].entries())for(const [i,pair] of pairs.entries()){
    assert.equal(pair.length,2);
    for(const [n,text] of pair.entries()){
      assert(typeof text==='string'&&text.trim());
      const who=['主驾','澜行'][n],id=history.length+1;
      if(s.needed.some(([d,p,w])=>day+1===d&&i+1===p&&who===w))ids.push(id);
      history.push([id,day+1,who,text]);
    }
  }
  assert.equal(s.needed.length,2);assert.equal(ids.length,2);
  assert.notEqual(s.needed[0][0],s.needed[1][0]);
  assert(s.needed.every(([d])=>d>=1&&d<=4));
  return {id:s.id,kind:s.needed.every(t=>t[2]==='主驾')?'driver':'mixed',history,asks:[{ids,ask:s.ask}]};
}
const sum=(xs,p)=>xs.filter(p).length;
const methods=['bridge','skip','without','match'];
const sameTurn=(a,b)=>Number.isInteger(a)&&Number.isInteger(b)&&Math.ceil(a/2)===Math.ceil(b/2);
function brief(xs){
  const list=fn=>xs.filter(fn).map(r=>r.id);
  const byMethod=Object.fromEntries(methods.map(m=>[m,{full:sum(xs,r=>r[m].all),
    hits:xs.reduce((n,r)=>n+r[m].found.length,0),anchor:sum(xs,r=>r[m].anchorHit),
    support:sum(xs,r=>r[m].supportHit)}]));
  return {n:xs.length,byMethod,paired:list(r=>sameTurn(r.bridge.anchor,r.bridge.support)),
    exposed:list(r=>r.skip.supportHit&&!r.bridge.supportHit),
    redundant:list(r=>r.skip.supportHit&&!r.bridge.supportHit&&r.bridge.ids.includes(r.skip.support)),
    improved:list(r=>r.skip.all&&!r.bridge.all),lost:list(r=>!r.skip.all&&r.bridge.all)};
}
function evaluate(items,original,baseline,selector){
  const held=items.map(rows);assert.equal(held.length,8);
  assert.equal(new Set(held.map(s=>s.id)).size,8);
  assert.equal(held.filter(s=>s.kind==='mixed').length,4);
  const oldStories=original.stories.filter(s=>s.study===17).map(s=>({...s,kind:'explore'}));
  assert.equal(oldStories.length,8);
  const fns={match:baseline.pick,bridge:selector.pick,without:selector.withoutStep,skip:skip.pick};
  const results=[];
  for(const s of oldStories.concat(held))for(const [budget,count] of settings){
    const {old,tail}=expand(s,original.extra.slice(0,count)),q=s.asks[0];
    const record={id:s.id,kind:s.kind,budget,count,sources:q.ids};
    for(const [method,fn] of Object.entries(fns)){
      const x=choose(fn,old,tail,q.ask,budget),found=q.ids.filter(v=>x.ids.includes(v));
      record[method]={...x,found,all:found.length===2,anchorHit:q.ids.includes(x.anchor),supportHit:q.ids.includes(x.support)};
    }
    assert.equal(record.bridge.anchor,record.skip.anchor);
    assert(!sameTurn(record.skip.anchor,record.skip.support));
    if(!sameTurn(record.bridge.anchor,record.bridge.support))assert.deepEqual(record.bridge,record.skip);
    results.push(record);
  }
  assert.equal(results.length,64);
  const summary=settings.map(([budget,count])=>{
    const xs=results.filter(r=>r.budget===budget&&r.count===count);
    const group=k=>brief(xs.filter(r=>r.kind===k));
    return {budget,count,explore:group('explore'),driver:group('driver'),mixed:group('mixed'),held:brief(xs.filter(r=>r.kind!=='explore'))};
  });
  const {improved,lost}=summary[0].held;
  return {summary,results,follow:improved.length>=2&&!lost.length};
}
function display(out){
  console.table(out.summary.flatMap(s=>['explore','driver','mixed','held'].map(group=>{
    const x=s[group],cell={group,budget:s.budget,trips:s.count,n:x.n};
    for(const m of methods)cell[m]=x.byMethod[m].full;
    return {...cell,paired:x.paired.length,exposed:x.exposed.length,gain:x.improved.length,loss:x.lost.length};
  })));
  console.log('Threshold met',out.follow);
}
if(require.main===module){
  const src=key=>fs.readFileSync(path.join(__dirname,key),'utf8').replaceAll('\r\n','\n');
  confirm(src('../bridge/index.cjs'),src('skip.cjs'));
  const items=require('./items.json'),original=require('../bridge/inputs.json');
  const actual=evaluate(items,original,require('../bridge/baseline.cjs'),require('../bridge/index.cjs'));
  assert.deepEqual(actual,require('./results.json'));
  if(process.argv[2]==='--show'){
    const id=process.argv[3],r=actual.results.find(r=>r.id===id&&r.budget===300&&!r.count);
    assert(r);
    const s=items.map(rows).concat(original.stories).find(x=>x.id===id);
    console.log(s.asks[0].ask);
    for(const n of new Set([...r.sources,r.bridge.anchor,r.bridge.support,r.skip.support]))if(n)console.log(n,s.history[n-1].slice(2));
    console.log(JSON.stringify(r,null,2));
  }else display(actual);
}
module.exports={evaluate,confirm,display,rows,brief,sameTurn};
