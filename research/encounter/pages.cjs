'use strict';
const assert=require('node:assert/strict');
function page(sequence,cost){
  const cap=8;
  let n=0;const ids=[];
  for(const id of sequence){
    assert.ok(cost[id]&&Number.isSafeInteger(id));
    if(ids.length===cap||n+cost[id]>256)break;
    ids.push(id);n+=cost[id];
  }
  assert.equal(ids.length,new Set(ids).size);
  return {ids:ids.sort((a,b)=>a-b),tokens:n};
}
function arrange(rows,order,price,expand){
  assert.ok(order.length<=8);
  const top=order[0],neighbors=[];
  if(expand&&top)for(const n of [top-1,top+1]){
    if(rows[n-1]&&rows[n-1][1]===rows[top-1][1])neighbors.push(n);
  }
  const ids=top?[...new Set([top,...neighbors,...order])].slice(0,8):[];
  const answer=page(ids,price);
  assert.ok(!top||answer.ids.includes(top));
  if(expand)assert.ok(neighbors.every(n=>answer.ids.includes(n)));
  return answer;
}
const sorted=xs=>xs.slice().sort((a,b)=>a-b);
function bySource(edges){
  const index=new Map();
  for(const g of edges)for(const n of g.refs){
    if(!index.has(n))index.set(n,new Set());
    for(const other of g.refs)if(n!==other)index.get(n).add(other);
  }
  return index;
}
function fill(rate,order,limit,seen=new Set()){
  const ids=[];let tokens=0;
  for(const n of order){
    if(seen.has(n))continue;
    if(tokens+rate[n]>limit)break;
    seen.add(n);ids.push(n);tokens+=rate[n];
  }
  return {ids:sorted(ids),tokens};
}
function supplement(first,choices,order,rate){
  const seen=new Set(first.ids),opened=[],already=new Set();
  const groups=choices.map(({n,alternatives})=>({n,alternatives,cursor:0}));
  let tokens=0;
  while(groups.some(x=>x.cursor<x.alternatives.length)){
    for(const row of groups){
      const {n,alternatives}=row;
      while(row.cursor<alternatives.length){
        const other=alternatives[row.cursor++];
        if(other===n||seen.has(other))continue;
        const packet=seen.has(n)?[other]:[n,other];
        const price=packet.reduce((s,i)=>s+rate[i],0);
        if(tokens+price>256)continue;
        tokens+=price;
        opened.push([n,other]);
        for(const j of packet){seen.add(j);already.add(j);}
        break;
      }
    }
  }
  const rest=fill(rate,order,256-tokens,seen);
  const ids=sorted([...already,...rest.ids]);
  assert.equal(first.ids.length+ids.length,new Set([...first.ids,...ids]).size);
  assert.equal(ids.reduce((v,n)=>v+rate[n],0),tokens+rest.tokens);
  return {ids,tokens:tokens+rest.tokens,opened,ordinary:rest.ids};
}
module.exports={arrange,bySource,fill,supplement};
