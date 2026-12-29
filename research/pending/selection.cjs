'use strict';

// Original first-party text selection stripped of recording adapters.
const assert = require('node:assert/strict');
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
const M = {limit,len,format,pick};
const cap = limit;
const plain=text=>text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function nearby(old,tail,now){
  // Only for a direct phrase echo. Try retaining the following speakers'
  // own words from the matched point, then use the usual ranking with the
  // remaining budget. Never grow beyond the same 300-character allowance.
  const q=plain(now);
  const anchor=old.findLastIndex(r=>r[2]==='主驾'&&q.length>=3&&plain(r[3]).includes(q));
  if(anchor===-1)return M.pick(old,tail,now).ids;
  const ids=[];let used=0;
  for(const r of old.slice(anchor)){
    if(r[2]==='澜行')continue;
    const next=used+(ids.length?1:0)+M.len(M.format(r));
    if(next>Math.floor(2*cap/3))break;
    ids.push(r[0]);used=next;
  }
  if(!ids.length)return M.pick(old,tail,now).ids;
  const remaining=old.filter(r=>!ids.includes(r[0]));
  const extra=M.pick(remaining,tail,now,cap-used-1).ids;
  return [...ids,...extra].sort((a,b)=>a-b);
}
const D = {plain,nearby};
function parse(text,old){
  const value=text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g,'');
  const groups=[],issues=[];
  let raw;
  try{raw=JSON.parse(value);}catch{ return {groups,issues:['bad JSON']};}
  if(!Array.isArray(raw))return {groups,issues:['expected list']};
  for(const list of raw){
    if(!Array.isArray(list)||list.length<2||!list.every(i=>Number.isSafeInteger(i)&&i>=1&&i<=old.length&&old[i-1][2]==='主驾')){
      issues.push('discarded invalid group');continue;
    }
    const ids=[...new Set(list)].sort((a,b)=>a-b);
    if(ids.length>1)groups.push(ids);
    else issues.push('discarded group without distinct rows');
  }
  return {groups,issues};
}
function link(old,tail,now,groups) {
  const q=D.plain(now);
  const a=old.findLastIndex(r=>r[2]==='主驾'&&q.length>=3&&D.plain(r[3]).includes(q));
  const found=groups.filter(ids=>ids.includes(a+1));
  if(a===-1||!found.length)return M.pick(old,tail,now).ids;
  const priority=[a+1,...new Set(found.flat().filter(n=>n!==a+1).sort((a,b)=>b-a))];
  const used=[],budget=M.limit;
  let left=budget;
  for(const id of priority){
    const size=M.len(M.format(old[id-1]))+(used.length?1:0);
    if(size<=left){used.push(id);left-=size;}
  }
  const other=M.pick(old.filter(r=>!used.includes(r[0])),tail,now,Math.max(0,left-Number(used.length>0))).ids;
  return [...used,...other].sort((a,b)=>a-b);
}
function material(arm,old,tail,now,book){
  if(arm==='summary')return {brief:book.summary.brief,ids:[]};
  const ids=arm==='extract'?M.pick(old,tail,now).ids:arm==='nearby'?D.nearby(old,tail,now):link(old,tail,now,book.link.groups);
  assert.deepEqual(ids,[...new Set(ids)].sort((a,b)=>a-b));
  assert(ids.every(i=>i>0&&i<=old.length));
  const brief=ids.map(i=>M.format(old[i-1])).join('\n');
  assert(M.len(brief)<=M.limit);
  return {brief,ids};
}
function filter(text,old){
  let raw;
  try{raw=JSON.parse(text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g,''));}catch{return [];}
  if(!Array.isArray(raw))return [];
  return raw.flatMap(row=>{
    if(!Array.isArray(row)||!row.every(i=>Number.isSafeInteger(i)&&i>=1&&i<=old.length))return [];
    const ids=[...new Set(row.filter(i=>old[i-1][2]==='主驾'))].sort((a,b)=>a-b);
    return ids.length>1?[ids]:[];
  });
}
module.exports = {pick, format, parse, material, filter};
