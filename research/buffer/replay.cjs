'use strict';
// Retrospective replay of the first foreground request after each published handoff.
// The lengths are frozen per-turn measurements. No new model is queried.
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {play}=require('../continuity/lib/experiment.cjs');
const digest=x=>createHash('sha256').update(x).digest('hex');
const sum=rows=>rows.reduce((n,r)=>n+r.meter[0],0);

function tailFit(turns,budget) {
  assert(Number.isSafeInteger(budget)&&budget>=0);
  let left=budget,start=turns.length;
  for(let i=turns.length-1;i>=0;i--){
    const n=turns[i].meter[0];
    assert(Number.isInteger(n)&&n>0);
    if(n>left)break;
    left-=n;
    start=i;
  }
  return {left,omitted:start};
}

function review(run,arm,route,observed,extraBudget=0) {
  const H=run==='drive'?560:2240, W=run==='drive'?800:3200, D=W-H;
  assert.equal(10*H,7*W);
  const {rows}=route;
  assert.equal(rows.length,120);
  const cuts=[];
  let previous=0;
  for(const [i,row] of rows.entries()) {
    assert.equal(row.round,i+1);
    assert.equal(row.prior.cut,previous);
    const current=sum(rows.slice(previous/2,i+1));
    assert.equal(current,row.rawBeforeHandoff);
    if(!row.published.length)continue;
    assert.equal(row.published.length,1);
    const cut=row.published[0];
    assert(cut%2===0&&cut>previous);
    const prepared=sum(rows.slice(previous/2,cut/2));
    const tail=rows.slice(cut/2,i+1);
    const tailTokens=sum(tail);
    assert(prepared>=H&&current>=W);
    assert.equal(current-prepared,tailTokens);
    const next=rows[i+1];
    assert(next);
    assert.equal(next.prior.cut,cut);
    assert.equal(next.prior.liveTokens,tailTokens);
    const raw=observed.get(next.key);
    const through=2*row.round;
    assert.deepEqual(raw.map(x=>x[0]),Array.from({length:through-cut},(_,j)=>cut+j+1));
    const lines=raw.map(([n,,who,text])=>n+' '+who+'：'+text).join('\n');
    const prompt=next.record.request.prompt;
    assert(lines&&prompt.includes('之后的实际对话（可查档到第 '+through+' 条）\n'+lines+'\n现在 主驾：'));
    const {left,omitted}=tailFit(tail,D+extraBudget);
    const overshoot=current-W,margin=prepared-H;
    assert.equal(tailTokens-D,overshoot-margin);
    const extra=Math.max(0,tailTokens-D-extraBudget);
    assert.equal(extra>0,omitted>0);
    cuts.push({turn:row.round,key:row.key,previous,cut,prepared,margin,current,overshoot,tailTokens,
      carriedTurns:tail.length,extra,wouldOmit:omitted,physical:next.record.key,promptHash:digest(prompt),
      nextKey:next.key,tailBudget:D+extraBudget,left,omittedKeys:tail.slice(0,omitted).map(x=>x.key)});
    previous=cut;
  }
  const amounts=cuts.map(c=>c.tailTokens);
  return {run,arm,H,W,D,publications:cuts.length,above:cuts.filter(c=>c.extra>0).length,
    min:Math.min(...amounts),max:Math.max(...amounts),cuts};
}

function replay(extraBudget=0) {
  const groups=[],details=new Map();
  for(const [name,arms] of [['drive',['a','p']],['wide',['p','l']]]){
    const seen=new Map();
    const batch=play(name,null,({key,window})=>seen.set(key,window.raw));
    for(const arm of arms){
      const g=review(name,arm,batch.routes[arm],seen,extraBudget);
      for(const c of g.cuts){
        const raw=seen.get(c.nextKey);
        details.set(name+'/'+c.nextKey,{run:name,arm,cut:c,actualRaw:raw,
          wouldDrop:raw.slice(0,2*c.wouldOmit),wouldKeep:raw.slice(2*c.wouldOmit)});
      }
      groups.push(g);
    }
  }
  const cuts=groups.flatMap(g=>g.cuts);
  const byPrompt=new Map();
  for(const c of cuts){
    if(byPrompt.has(c.promptHash))assert.equal(c.wouldOmit,byPrompt.get(c.promptHash));
    byPrompt.set(c.promptHash,c.wouldOmit);
  }
  assert.deepEqual(groups.map(g=>[g.publications,g.min,g.max]),[[14,174,330],[14,186,327],[3,909,947],[3,909,1026]]);
  assert.equal(byPrompt.size,33);
  assert(cuts.every(c=>c.overshoot>0));
  const uniqueAbove=[...byPrompt.values()].filter(n=>n>0).length;
  if(!extraBudget){
    assert.deepEqual(groups.map(g=>g.above),[12,6,0,1]);
    assert.equal(uniqueAbove,19);
    const p=details.get('drive/p-012').cut;
    assert.deepEqual([p.prepared,p.current,p.tailTokens,p.wouldOmit],[583,892,309,2]);
  }
  return {results:{extraBudget,groups,unique:byPrompt.size,uniqueAbove},details};
}

function main(args) {
  const help='node research/buffer/replay.cjs [--extra N] [--json | --list | --case drive p-012]';
  let extra=0;
  if(args[0]==='--extra'){
    assert(/^\d+$/.test(args[1])&&Number.isSafeInteger(Number(args[1])+960),help);
    extra=Number(args[1]);args=args.slice(2);
  }
  const {results:r,details}=replay(extra);
  if(args.length===1&&args[0]==='--json')return console.log(JSON.stringify(r,null,2));
  if(args.length===1&&args[0]==='--list')return console.log([...details.keys()].join('\n'));
  if(args.length===3&&args[0]==='--case'){
    const d=details.get(args.slice(1).join('/'));
    assert(d,'Choose a group and next-turn key from --list.');
    return console.log(JSON.stringify(d,null,2));
  }
  assert(!args.length,help);
  console.table(r.groups.map(g=>({run:g.run,arm:g.arm,trigger:g.H,adopt:g.W,tailBudget:g.D+extra,
    verified:g.publications,min:g.min,max:g.max,wouldDrop:g.above})));
  console.log('All 34 handoffs carried their full tails. A fixed tail budget would drop turns in '+
    r.uniqueAbove+'/'+r.unique+' distinct next prompts.');
}
if(require.main===module)main(process.argv.slice(2));
module.exports={replay,tailFit};
