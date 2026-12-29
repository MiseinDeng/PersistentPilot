'use strict';
const assert=require('node:assert/strict');
const agenda="你是澜行，负责把当前交谈交给下一窗口的自己。只交一份可直接续用的简短文本，按两栏写。第一栏“未完请求”，第二栏“其他近况”。逐项核对上一版和新增记录里的请求，已经答应但仍等条件满足的也算未完。没有完成、取消、失效或变更依据时，第一栏逐字保留原有约定中仍有用的表述，不因期间换过话题而省略。若已变动，以最新证据为准。第二栏用短句写当下重要的理解、疑问和进展，过时内容可以删。区分说话人和实际结果，可用 read_history 回看分界内的原话。正文尽量不超过180个汉字，最多300个字符。";
const limit=300;
const len=s=>Array.from(s).length;
function tokens(text){
  const c=Array.from(text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,''));
  return new Set(c.slice(1).map((x,i)=>c[i]+x));
}
function sim(a,b) {
  if(!a.size||!b.size)return 0;
  let n=0;
  for(const k of b)if(a.has(k))n++;
  return n/Math.sqrt(a.size*b.size);
}
function format(r){return '#'+r[0]+' '+r[2]+' '+r[3];}
function pick(old,tail,now,budget=limit) {
  // Plain two-character overlap and recency. Rank whole original utterances,
  // then restore event order. Old assistant replies remain retrievable.
  const current=tokens(now),recent=tokens(tail.map(t=>t[3]).join(' '));
  const scored=old.map(r=>{
    const bag=tokens(r[3]);
    const speaker=r[2]==='澜行'?0:1;
    return {r,rank:3*sim(bag,current)+sim(bag,recent)+0.34*speaker+0.16*r[0]/Math.max(old.length,1)};
  }).sort((x,y)=>y.rank-x.rank||y.r[0]-x.r[0]);
  const chosen=[];let used=0;
  for(const {r} of scored){
    const n=len(format(r))+(chosen.length?1:0);
    if(used+n<=budget){chosen.push(r);used+=n;}
  }
  chosen.sort((a,b)=>a[0]-b[0]);
  const brief=chosen.map(format).join('\n');
  assert.equal(len(brief),used);assert(used<=budget);
  return {brief,ids:chosen.map(r=>r[0])};
}
module.exports={len,limit,pick,agenda};
