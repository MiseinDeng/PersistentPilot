'use strict';
// This boundary has no story, labels, future questions, driver traits or dream notes.
// Rebuild the same BM25 dictionary on the caller's *past only*. Sort ties by recency.
const assert=require('node:assert/strict');
const {dictionary,scores}=require('../shared/rank.cjs');
const budgets=[128,256,512,1024],methods=['recent','joint','separate','around'];
const text=r=>r.slice(2).join('\n');
function orders(past,today){
  assert.ok(today.length>0&&today.every(t=>t.length===4&&t[1]===today[0][1]));
  assert.ok(past.every(t=>t.length===4&&t[1]<today[0][1]));
  const latest=past.map(r=>r[0]).reverse();
  if(!past.length)return {order:Object.fromEntries(methods.map(k=>[k,[]])),positive:[]};
  const d=dictionary(past),byScore=q=>scores(d,'',q).ranks.bm;
  const single=today.map(t=>byScore(text(t)));
  const result=byScore(today.map(text).join('\n')),joint=result.map(r=>r.n);
  const best=new Map();
  for(const list of single)for(const {n,v} of list)best.set(n,Math.max(v,best.get(n)||0));
  const separate=latest.slice().sort((a,b)=>best.get(b)-best.get(a)||b-a);
  const front=joint[0],trip=new Map(past.map(r=>r.slice(0,2)));
  const neighbors=[front-1,front+1].filter(id=>trip.get(id)===trip.get(front));
  const around=result[0].v>0?[...new Set([front,...neighbors,...joint])]:joint.slice();
  const order={recent:latest,joint,separate,around};
  for(const name of methods)assert.equal(new Set(order[name]).size,past.length);
  return {order,positive:result.filter(t=>t.v>0).map(t=>t.n)};
}
function take(order,price,limit){
  const ids=[];let cost=0;
  for(const id of order){
    const n=price[id-1];assert.ok(Number.isSafeInteger(n)&&n>0);
    if(cost+n>limit)break;
    ids.push(id);cost+=n;
  }
  return {ids:ids.sort((a,b)=>a-b),cost};
}
function sunset(past,today,price){
  const {order,positive}=orders(past,today);
  assert.equal(price.length,past.length);
  const pages={};
  for(const name of methods){
    const row=order[name];
    pages[name]=Object.fromEntries(budgets.map(b=>[b,take(row,price,b)]));
  }
  return {positive,pages};
}
module.exports={budgets,methods,orders,take,sunset};
