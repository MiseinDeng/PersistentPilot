'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {group} = require('../archive/read.cjs');
const M = require('./material.cjs');
const {gradeAll,materialTable} = require('./score.cjs');

const json = name=>JSON.parse(fs.readFileSync(path.join(__dirname,'data',`${name}.json`),'utf8'));
const take=(value,keys)=>Object.fromEntries(keys.map(k=>[k,value[k]]));
const charge = table=>text=>{
  const cost=table[M.digest(text)];
  assert(Number.isSafeInteger(cost)&&cost>=0,'Missing offline tokenizer measurement');
  return cost;
};

function reader(archive, batch) {
  const actual=new Map(), seen=new Set();
  const read=logical=>{
    const binding=batch.jobs[logical];
    assert(binding,`Unregistered logical call ${logical}`);
    const row=archive.get(binding.source);
    assert(row,`Missing archive call ${binding.source}`);
    assert.equal(row.request.role,binding.role);
    assert.deepEqual(row.request.tools,[]);
    assert.deepEqual(row.calls,[]);
    seen.add(logical);
    actual.set(binding.source,row.request.role);
    return row;
  };
  const finish=()=>{
    assert.equal(seen.size,Object.keys(batch.jobs).length);
    const roles=[...actual.values()];
    assert.deepEqual({side:roles.filter(t=>t==='side').length,main:roles.filter(t=>t==='main').length},batch.actual);
    return actual;
  };
  return {read,finish};
}

function tripDesign(design, dataset, price, archive) {
  const {read,finish}=reader(archive,dataset), built=new Map(), traces=new Map();
  const {selector,compact}=design.originalInstructions;
  for (const story of design.cases) {
    const earlyKey=`trips-${story.id}-frozen`, early=read(earlyKey);
    assert(early.request.prompt.startsWith(M.header.early));
    const fixed=M.parseTurns(early.request.prompt.slice(M.header.early.length));
    assert.equal(fixed.length,32);
    assert.deepEqual(early.request,M.request('side',selector,M.header.early+M.format(fixed)));
    const evidence=story.needs.early.map(n=>fixed[n+3]);
    const fixedIds=fixed.map(t=>t.id);
    for (const variant of design.variants) {
      const label=`${story.id}-${variant}`, prefix=`trips-${label}-`, pool=design.pools[label];
      const event=M.episode(story,variant,design.bankSize);
      const {late,buffer,question}=event;
      const latePrompt=early.request.prompt+late;
      const after=read(prefix+'after'), notes=read(prefix+'compact'), auto=read(prefix+'mixed');
      assert.deepEqual(after.request,M.request('side',selector,latePrompt));
      assert.deepEqual(notes.request,M.request('side',compact,latePrompt));
      assert(auto.request.prompt.startsWith(M.header.early)&&auto.request.prompt.endsWith(late));
      const mixed=M.parseTurns(auto.request.prompt.slice(M.header.early.length,-late.length));
      assert.deepEqual(auto.request,M.request('side',selector,M.header.early+M.format(mixed)+late));
      assert.equal(mixed.length,32);
      assert.deepEqual(fixedIds,pool.fixed);
      assert.deepEqual(mixed.map(t=>t.id),pool.mixed);
      assert.deepEqual(evidence.map(t=>t.id),pool.earlier);
      assert.deepEqual(event.later.map(t=>t.id),pool.later);
      const wordRank=M.rankWords(fixed,event.later);
      assert.deepEqual(wordRank,pool.rank,'Matched candidate lexical order');
      for (const row of [early,after,notes,auto]) {
        assert(!row.request.prompt.includes(question));
        assert(event.recent.every(({row:recent})=>!row.request.prompt.includes(recent[0])));
      }
      const addressRows={frozen:early,after,mixed:auto};
      const sources={frozen:earlyKey,after:prefix+'after',compact:prefix+'compact',mixed:prefix+'mixed'};
      for (const arm of design.tripsArms) {
        const key=`${label}-${arm}`, original=dataset.views[key];
        const options=arm==='mixed'?mixed:fixed;
        const {rank,bad}=Object.hasOwn(addressRows,arm)?M.choose(addressRows[arm].answer.text,options.map(t=>t.id)):
          {rank:arm==='word'?wordRank.slice(0,8):[],bad:[]};
        const isRaw=arm!=='compact';
        let material;
        if (arm==='empty'||arm==='raw') {
          const text=arm==='raw'?M.format(fixed):'';
          material={text,tokens:price(text),kept:arm==='raw'?fixedIds:[],dropped:0};
        } else {
          const items=arm==='compact'?M.compactItems(notes.answer.text):M.items(rank,options);
          material=M.fit(items,design.budget,price);
        }
        const view={...material,rank,bad,isRaw,sources:sources[arm]?[sources[arm]]:[]};
        assert.deepEqual(take(view,Object.keys(original)),original,key+' archived material');
        assert(!view.text.includes(question));
        built.set(key,{...view,body:M.header.old+view.text+buffer,options,event});
      }
      traces.set(label,{evidence,late: event.later,recent:event.recent,question,
        earlier:built.get(`${label}-frozen`),after:built.get(`${label}-after`)});
    }
  }
  const answers=finishFront(dataset, built, design.originalInstructions.front, read);
  return {built,traces,answers,actual:finish()};
}

function capacity(design, dataset, price, archive, predecessor) {
  const {read,finish}=reader(archive,dataset), built=new Map();
  for (const [key,original] of Object.entries(dataset.views)) {
    const arm=key.split('-').at(-1), earlier=arm==='driver'?'after':arm.slice(0,-1);
    const oldKey=key.slice(0,key.length-arm.length)+earlier;
    const old=predecessor.get(oldKey), driver=arm==='driver';
    const items=M.items(old.rank,old.options,driver);
    const text=M.merge(items);
    const view=driver?M.fit(items,design.budget,price):{text,kept:old.rank,dropped:0,tokens:price(text)};
    assert(view.tokens<=(driver?design.budget:design.extendedCap));
    if (!driver) assert(old.kept.every(id=>view.kept.includes(id)));
    const fresh={...view,rank:old.rank,isRaw:true,sources:[],originalView:oldKey,sourceJobs:old.sources};
    assert.deepEqual(take(fresh,Object.keys(original)),original,`${key} reused selection and token limit`);
    built.set(key,{...fresh,body:M.header.old+fresh.text+old.event.buffer,options:old.options,event:old.event});
  }
  const answers=finishFront(dataset,built,design.originalInstructions.front,read);
  return {built,answers,actual:finish()};
}

function interpretation(design, dataset, price, archive, predecessor) {
  const {read,finish}=reader(archive,dataset), built=new Map();
  const prompts=design.originalInstructions.meaning;
  for (const [key,original] of Object.entries(dataset.views)) {
    const arm=key.split('-').at(-1), label=key.slice(0,key.length-arm.length-1);
    const base=predecessor.get(`${label}-after8`), event=base.event;
    const before=M.header.old+base.text+event.late, source=`meaning-${key}`;
    let note='', sources=[];
    if (arm!=='front') {
      const prepared=read(source);
      assert.deepEqual(prepared.request,M.request('side',prompts[arm],before),`${key} pre-question memo`);
      assert(!before.includes(event.question));
      assert(event.recent.every(r=>!before.includes(r.row[0])));
      note=M.note(prepared.answer.text);
      sources=[source];
    }
    assert.equal(before+event.tail,base.body,`${key} same factual material`);
    const view={text:base.text,note,kept:base.kept,isRaw:true,dropped:0,sources,sourceJobs:base.sourceJobs,
      tokens:price(base.text+note),body:before+note+event.tail,event};
    assert(view.tokens<=design.extendedCap);
    assert.deepEqual(take(view,Object.keys(original)),original,`${key} shared material and memo`);
    built.set(key,view);
  }
  const answers=finishFront(dataset,built,design.originalInstructions.front,read,{
    front:prompts.front
  });
  return {built,answers,actual:finish()};
}

function finishFront(dataset, built, instruction, read, alternative={}) {
  return dataset.answers.map(answer=>{
    const view=built.get(answer.view), record=read(answer.id), prompt=view.body+M.header.question+view.event.question;
    assert.equal(answer.source,record.key);
    assert.equal(answer.tokens,view.tokens);
    assert.deepEqual(record.request,M.request('main',alternative[answer.arm]??instruction,prompt),`${answer.id} archived foreground request`);
    return {...answer,reply:record.answer.text};
  });
}

function replay() {
  const design=json('design'), sets=json('views-and-results'), reviews=json('anonymous-reviews');
  const archiveRows=group('later'), archive=new Map(archiveRows.map(row=>[row.key,row]));
  const price=charge(json('token-counts'));
  const trips=tripDesign(design,sets.trips,price,archive);
  const budget=capacity(design,sets.budget,price,archive,trips.built);
  const meaning=interpretation(design,sets.meaning,price,archive,budget.built);
  const all=new Map([trips,budget,meaning].flatMap(t=>t.answers).map(t=>[t.id,t]));
  const unique=new Set([trips,budget,meaning].flatMap(t=>[...t.actual.keys()]));
  const {graded,actual}=gradeAll(design,sets,reviews,all);
  const material={budget:materialTable(graded.budget),meaning:materialTable(graded.meaning)};
  assert.deepEqual(material,json('review-tables'),'archived comparisons of evidence availability and actual use');
  assert.equal(all.size,132);
  assert.equal(unique.size,180);
  const refer=Object.fromEntries(Object.entries(graded).map(([k,v])=>[k,v.length]));
  const laterTurns=new Set([...unique].map(key=>archive.get(key).turn));
  assert.equal(laterTurns.size,unique.size);
  const prep=arm=>[...meaning.built].filter(([key])=>key.endsWith('-'+arm)).map(([,view])=>(archive.get(view.sources[0])).answer.usage.input);
  const average=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
  const counts={archiveTurns:archiveRows.length,actual:unique.size,logical:all.size,scored:refer,dependencyEdges:design.dependencyEdges,
    meanMemoInput:{note:average(prep('note')),meaning:average(prep('meaning'))}};
  return {design,reviews,archive,trips,budget,meaning,graded,actual,material,counts};
}

function inspectCase(result, id) {
  const audit=result.design.suitability.find(t=>t.id===id);
  assert(audit,'Unknown story id');
  const timelines=Object.fromEntries([...result.trips.traces].filter(([k])=>k.startsWith(`${id}-`)).map(([key,t])=>{
    const edit=M.format(t.late), ranks=v=>take(v,['rank','kept','dropped','tokens','sources']);
    const kept=new Set(t.after.kept), ranksAll=new Set(t.after.rank);
    return [key,{earlierEvidence:t.evidence.map(r=>({...r,afterRanked:ranksAll.has(r.id),afterIncluded:kept.has(r.id)})),
      later:edit,recent:M.format(t.recent),question:t.question,earlyPick:ranks(t.earlier),laterPick:ranks(t.after),
      expandedBudget:result.budget.built.get(`${key}-after8`)?.tokens??null,
      memos:Object.fromEntries(['note','meaning'].map(arm=>[arm,result.meaning.built.get(`${key}-${arm}`)?.note??null]))}];
  }));
  const scored=Object.fromEntries(Object.entries(result.graded).map(([batch,rows])=>[batch,rows.filter(t=>t.story===id)]));
  return {audit,timelines,scored};
}

function inspectReview(result,batch) {
  assert(Object.hasOwn(result.reviews,batch),'Unknown review batch');
  const review=result.reviews[batch], answers=new Map(result.graded[batch].map(row=>[row.id,row]));
  return review.cards.map(card=>({...card,replies:review.map[card.ref].map(id=>{
    const row=answers.get(id);
    return {logical:id,archive:row.source,text:row.reply,grades:row.grades};
  })}));
}

function main([flag,value,extra]) {
  const takesValue=['--case','--review'].includes(flag);
  assert(!extra&&[undefined,'--json','--case','--review'].includes(flag)&&takesValue===Boolean(value),
    'Usage: node research/posterior/replay.cjs [--json | --case t3 | --review meaning]');
  const result=replay();
  if(flag==='--json') console.log(JSON.stringify({counts:result.counts,results:result.actual,material:result.material},null,2));
  else if(flag==='--case') console.log(JSON.stringify(inspectCase(result,value),null,2));
  else if(flag==='--review') console.log(JSON.stringify(inspectReview(result,value),null,2));
  else {
    const tally=batch=>Object.fromEntries(Object.entries(result.actual[batch].byMethod)
      .map(([arm,r])=>[arm,`${r.positive.strict}/${r.positive.n}`]));
    console.log('Archive calls checked:',result.counts.actual,'logical answers:',result.counts.logical);
    console.log('Anonymized grades joined by position:',result.counts.scored);
    console.log('Matched selection:',tally('trips'));
    console.log('Same selection, different capacity:',tally('budget'));
    console.log('Same material, facts or inference:',tally('meaning'));
  }
}

module.exports={replay};
if(require.main===module)main(process.argv.slice(2));
