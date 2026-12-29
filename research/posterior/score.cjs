'use strict';

const assert = require('node:assert/strict');
const count = (rows,fn)=>rows.filter(fn).length;

function coverage(input) {
  if (!input) return {};
  assert.deepEqual(Object.keys(input.map).sort(),Object.keys(input.score).sort());
  return Object.fromEntries(Object.entries(input.map).map(([ref,view])=>{
    assert(/^[012]$/.test(input.score[ref]));
    return [view,Number(input.score[ref])];
  }));
}

function votes(review, cases, answers) {
  const keys=Object.keys(review.map).sort();
  assert.deepEqual(Object.keys(review.one).sort(),keys);
  assert.deepEqual(Object.keys(review.two).sort(),keys);
  const joined=new Map();
  for (const {ref,q,rubric} of review.cards) {
    const ids=review.map[ref], a=review.one[ref], b=review.two[ref];
    assert([a,b].every(s=>/^[012]+$/.test(s)&&s.length===ids.length));
    for (const [i,id] of ids.entries()) {
      assert(!joined.has(id));
      const row=answers.get(id), test=cases.get(row.story).tests[0];
      assert.equal(test.q,q,`${id} anonymous question`);
      assert.equal(test.rubric[row.variant],rubric,`${id} anonymous rubric`);
      const grades=[Number(a[i]),Number(b[i])];
      const strict=Math.min(...grades)===2, max=Math.max(...grades);
      joined.set(id,{ref,position:i+1,grades,strict,max,split:!strict&&max===2});
    }
  }
  return joined;
}

function summarize(arms, rows, variants, measureSupply=false) {
  const summary=xs=>({n:xs.length,strict:count(xs,x=>x.strict),possible:count(xs,x=>x.max===2),
    byJudge:[0,1].map(i=>count(xs,x=>x.grades[i]===2)),wrongBoth:count(xs,x=>x.max===0)});
  const methods=Object.fromEntries(arms.map(arm=>{
    const own=rows.filter(r=>r.arm===arm), stories=[...new Set(own.map(r=>r.story))];
    const marks=Object.fromEntries(stories.map(story=>{
      const rows=own.filter(r=>r.story===story);
      const classify=r=>r.strict?'Y':r.split?'?':r.max===1?'~':'N';
      return [story,{use:variants.map(k=>classify(rows.find(r=>r.variant===k))).join('')}];
    }));
    const positives=own.filter(r=>r.variant!=='z');
    return [arm,{
      paired:count(Object.values(marks),r=>r.use.startsWith('YY')),
      optional:count(Object.values(marks),r=>/^[Y?][Y?]/.test(r.use)),
      triple:count(Object.values(marks),r=>r.use==='YYY'),positive:summary(positives),
      uncertain:summary(own.filter(r=>r.variant==='z')),keep:summary([]),scope:summary([]),marks,
      ...(measureSupply?{enough:count(positives,r=>r.coverage===2),
        enoughAndUsed:count(positives,r=>r.coverage===2&&r.strict),
        bothSupported:count(stories,id=>positives.filter(r=>r.story===id).every(r=>r.strict&&r.coverage===2))}:{})
    }];
  }));
  return {agreement:{n:rows.length,exact:count(rows,r=>r.grades[0]===r.grades[1]),pass:count(rows,r=>!r.split)},byMethod:methods};
}

function gradeAll(design, sets, reviews, answers) {
  const cases=new Map(design.cases.map(s=>[s.id,s]));
  const graded={}, actual={};
  for (const batch of ['trips','budget','meaning']) {
    const own=sets[batch].answers;
    const scored=votes(reviews[batch],cases,answers);
    const older=batch==='trips'?[]:graded[batch==='budget'?'trips':'budget'].filter(r=>scored.has(r.id));
    const coverageByView=coverage(reviews[batch].input);
    const ordered=[...own,...older];
    assert.equal(scored.size,ordered.length);
    const rows=ordered.map(t=>({id:t.id,...scored.get(t.id),
      ...(batch!=='meaning'?{coverage:coverageByView[t.view]??t.coverage??null}:{})}));
    assert.deepEqual(rows,sets[batch].audited,`${batch} original anonymous scores`);
    graded[batch]=ordered.map(t=>({...answers.get(t.id),...rows.find(row=>row.id===t.id)}));
    actual[batch]=summarize(design[`${batch}Arms`],graded[batch],design.variants,batch==='trips');
    assert.deepEqual(actual[batch],sets[batch].summary,`${batch} archived summary`);
  }
  return {graded,actual};
}

function materialTable(rows) {
  const seq=[...new Set(rows.map(r=>r.arm))];
  const tally=xs=>({n:xs.length,passed:count(xs,x=>x.strict),split:count(xs,x=>x.split),bothZero:count(xs,x=>x.max===0),
    possible:count(xs,x=>x.max===2),enough:count(xs,x=>x.coverage===2),used:count(xs,x=>x.coverage===2&&x.strict)});
  return Object.fromEntries(seq.map(arm=>{
    const group=rows.filter(r=>r.arm===arm), positive=group.filter(r=>r.variant!=='z');
    const stories=[...new Set(positive.map(r=>r.story))];
    const paired=stories.filter(id=>positive.filter(r=>r.story===id).every(r=>r.strict));
    return [arm,{positive:tally(positive),unknown:tally(group.filter(r=>r.variant==='z')),stories,paired,
      together:paired.filter(id=>group.filter(r=>r.story===id).every(r=>r.strict))}];
  }));
}

module.exports={gradeAll,materialTable};
