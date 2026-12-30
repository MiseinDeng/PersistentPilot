'use strict';
// Keep the original per-line rank. Only vary the packet size used during packing.
const assert=require('node:assert/strict'),T=require('./vehicle.cjs');
const len=x=>[...x].length;
const label=r=>'#'+r[0]+' '+r[2]+' '+r[3];
function select(old,tail,word,budget,paired){
  const current=T.tokens(word),recent=T.tokens(tail.map(t=>t[3]).join(' '));
  assert(old.length%2===0);
  const ranked=old.map((r,i)=>{
    assert.equal(r[0],i+1);assert.equal(r[2],i%2?'澜行':'主驾');
    const bag=T.tokens(r[3]),speaker=r[2]==='澜行'?0:1;
    return {i,rank:3*T.sim(bag,current)+T.sim(bag,recent)+0.34*speaker+0.16*r[0]/Math.max(old.length,1)};
  }).sort((x,y)=>y.rank-x.rank||y.i-x.i);
  const ids=new Set();
  let used=0;
  for(const {i} of ranked){
    if(ids.has(i+1))continue;
    const unit=paired?[old[i-i%2],old[i-i%2+1]]:[old[i]];
    const cost=len(unit.map(label).join('\n'))+Number(ids.size>0);
    if(used+cost>budget)continue;
    unit.forEach(r=>ids.add(r[0]));used+=cost;
  }
  const lines=old.filter(r=>ids.has(r[0]));
  const result={brief:lines.map(label).join('\n'),ids:lines.map(r=>r[0])};
  assert(len(result.brief)===used&&used<=budget);
  if(!paired)assert.deepEqual(result,T.pick(old,tail,word,budget));
  else for(const k of ids)assert(ids.has(k%2?k+1:k-1));
  return result;
}
function score(x,old,test){
  const yes=x.ids.map(id=>old[id-1]).filter(r=>test(r[3]));
  return {...x,matched:yes.map(r=>r[0]),found:yes.length>0};
}
function compare(d,xs){
  const wins={both:[],neither:[],plus:[],minus:[]};
  for(const r of xs)wins[r.single.found?(r.paired.found?'both':'minus'):(r.paired.found?'plus':'neither')].push(r.key);
  return {name:d,n:xs.length,single:wins.both.length+wins.minus.length,paired:wins.both.length+wins.plus.length,...wins};
}
function audit(stories,pages,oldStudies){
  const cases=[],summary=[];
  for(const limit of [119,300]){
    for(const s of stories){
      const old=T.rows(s,3),tail=T.rows(s).slice(old.length);
      for(const [q,ask,t] of [['past',s.ask,s.expected.value],['other',s.other,s.otherExpected.value]]){
        const test=x=>typeof t==='string'?x.includes(t):new RegExp('(?:^|[^0-9])'+t+'(?:[^0-9]|$)').test(x);
        const already=test(pages[s.id].base.body)||tail.some(r=>test(r[3]));
        const single=score(select(old,tail,ask,limit,false),old,test);
        const paired=score(select(old,tail,ask,limit,true),old,test);
        cases.push({group:'25',limit,key:s.id+'-'+q,already,single,paired});
      }
    }
    for(const s of oldStudies){
      const old=s.history.slice(0,-4),tail=s.history.slice(-4);
      const match=paired=>{
        const result=select(old,tail,s.ask,limit,paired);
        const matched=s.wanted.filter(k=>result.ids.includes(k));
        return {...result,matched,found:matched.length===s.wanted.length};
      };
      assert.equal(s.wanted.length,2);
      cases.push({group:s.group,limit,key:s.id,wanted:s.wanted,single:match(false),paired:match(true)});
    }
    for(const group of ['25','17','24-driver','24-mixed']){
      const byGroup=cases.filter(r=>r.group===group&&r.limit===limit&&!r.already);
      summary.push(compare(group+'-'+limit,byGroup));
    }
  }
  assert.equal(cases.length,56);
  return {summary,cases};
}
module.exports={select,audit};
if(require.main===module){
  const {pages}=require('./verify.cjs').verify();
  const x=audit(require('./records.json').stories,pages,require('./earlier.json'));
  const id=process.argv[2];
  if(id){const examples=x.cases.filter(r=>r.key===id);assert(examples.length);console.log(JSON.stringify(examples,null,2));}
  else console.table(x.summary.map(({name,n,single,paired,plus,minus})=>({name,n,single,paired,plus:plus.join(','),minus:minus.join(',')})));
}
