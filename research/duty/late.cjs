'use strict';
// Post-hoc coverage check. No generated reply is attributed to a new selection.
const assert=require('node:assert/strict'),T=require('./vehicle.cjs');
const same=(expected,text)=>typeof expected==='string'?text.includes(expected):
  new RegExp('(?:^|[^0-9])'+expected+'(?:[^0-9]|$)').test(text);
const budget=119;
function prep(days,body){
  assert.equal(days.length,4);
  const old=T.rows({days,tail:[]},3),four=T.rows({days,tail:[]},4).slice(old.length);
  const map=body.split(/[。！？；;\r\n]+/u).map(s=>s.trim()).filter(Boolean)
    .map(clause=>({clause,pick:T.pick(old,[],clause,budget)}));
  const early=T.pick(old,four,'',budget);
  return {old,four,map,early};
}
function receive(prepared,tail){
  const {old,four}=prepared;
  const current=four.concat(tail);
  const later=T.pick(old,current,'',budget);
  return {current,later};
}
function choose(a,b,word){
  const prompt=T.tokens(word),direct=T.pick(a.old,b.current,word,budget);
  let anchor='',best=0,via={brief:'',ids:[]};
  for(const {clause,pick} of a.map){
    const score=T.sim(T.tokens(clause),prompt);
    if(score>best){best=score;anchor=clause;via=pick;}
  }
  return {day4:a.early,day5:b.later,direct,via:{...via,anchor}};
}
function audit(stories,pages){
  const details=[],stats={};
  for(const s of stories){
    const p=pages[s.id],a=prep(s.days,p.base.body);
    const b=receive(a,T.rows(s).slice(a.old.length+a.four.length));
    for(const [q,word,goal,sources] of [['past',s.ask,s.expected,s.sources],['other',s.other,s.otherExpected,s.otherSources]]){
      const picks=choose(a,b,word);
      const required=sources.filter(([day])=>day<=3).map(([day,k])=>T.rows(s,day-1).length+k*2-1);
      const row={id:s.id,q,word,target:goal.value,methods:{}};
      const test=x=>same(goal.value,x);
      const already=test(p.base.body)||b.current.some(r=>test(r[3]));
      row.already=already;
      for(const [method,pick] of Object.entries({...picks,blind:{brief:p.blind.body},seen:{brief:p.seen.body}})){
        assert([...pick.brief].length<=budget);
        const raw=pick.ids?.map(id=>a.old[id-1]);
        const found=raw?raw.some(r=>test(r[3])):test(pick.brief);
        const origin=raw?.filter(r=>test(r[3])).map(r=>r[0])??null;
        const covers=raw?required.every(k=>pick.ids.includes(k)||pick.ids.includes(k+1)):null;
        const observed={...pick,found,origin,covers};
        row.methods[method]=observed;
        const t=stats[method]??={n:0,already:0,appears:0,recovered:[],missing:[],allMarkedPairs:raw?0:null,addedChars:0};
        t.n++;t.already+=Number(already);t.appears+=Number(found||already);
        if(found&&!already)t.recovered.push(s.id+'-'+q);
        if(!found&&!already)t.missing.push(s.id+'-'+q);
        if(raw)t.allMarkedPairs+=Number(covers);
        t.addedChars+=[...pick.brief].length;
      }
      details.push(row);
    }
  }
  assert.equal(details.length,12);
  return {stats,details};
}
module.exports={audit,prep,receive,choose};
if(require.main===module){
  const {pages}=require('./verify.cjs').verify();
  const v=audit(require('./records.json').stories,pages);
  if(process.argv[2]){
    const row=v.details.find(r=>r.id+'-'+r.q===process.argv[2]);assert(row);
    console.log(JSON.stringify(row,null,2));
  }else console.log(JSON.stringify(v.stats,null,2));
}
