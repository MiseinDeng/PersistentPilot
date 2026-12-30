'use strict';
const assert=require('node:assert/strict');
// Shared by the offline studies. Each row contains [id, trip, user, reply].
function terms(s) {
  const out=new Set();
  const words=s.normalize('NFKC').toLowerCase().match(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu)||[];
  for(const word of words){
    if(/\p{Script=Han}/u.test(word)){
      const letters=Array.from(word);
      for(let i=1;i<letters.length;i++)out.add(letters[i-1]+letters[i]);
    }else if(word.length>=2&&word.length<=80)out.add(word);
  }
  return [...out];
}
const words=s=>new Set(terms(s));
function dictionary(rows){
  const freq=new Map(),corpus=rows.map(([n,d,u,r])=>{
    const person=words(u),reply=words(r),both=new Set([...person,...reply]);
    for(const term of both)freq.set(term,(freq.get(term)??0)+1);
    return {n,d,u,r,person,reply,both};
  });
  const N=rows.length;
  const df=t=>freq.get(t)??0;
  const idf=t=>(1+Math.log((N+1)/(1+df(t))))**2;
  const mult=t=>Math.log(1+(N-df(t)+.5)/(df(t)+.5));
  const mass=xs=>{let m=0;for(const t of xs)m+=idf(t);return m;};
  const avg={};
  for(const key of ['person','reply','both']){
    avg[key]=corpus.reduce((s,v)=>s+v[key].size,0)/N;
    for(const v of corpus)v[key+'Mass']=mass(v[key]);
  }
  return {corpus,N,df,idf,mult,mass,avg};
}
function scores(dict,recent,query,explain=new Set()){
  const {corpus,df,idf,mult,mass,avg}=dict;
  const q=words(query),e=words(recent),joint=new Set([...q,...e]);
  const mq=mass(q),me=mass(e);
  const methods=['max','user','sum','userSum','round','roundSum','bm','bmUser','bmQuery','maxQuery'];
  const ranks=Object.fromEntries(methods.map(k=>[k,[]])),audit=[];
  for(const doc of corpus){
    const evidence={n:doc.n};
    function score(key){
      const vocab=doc[key],d=doc[key+'Mass'];
      let a=0,b=0,z=0,queryOnly=0;
      const detail=[];
      for(const token of vocab){
        if(!joint.has(token))continue;
        const ia=idf(token),bm=mult(token);
        if(q.has(token)){a+=ia;queryOnly+=bm;}
        if(e.has(token))b+=ia;
        z+=bm;
        if(explain.has(doc.n))detail.push({token,query:q.has(token),recent:e.has(token),df:df(token),weight:ia});
      }
      const x=a?a/Math.sqrt(mq*d):0,y=b?b/Math.sqrt(me*d):0;
      const norm=2.2/(1+1.2*(.25+.75*vocab.size/avg[key]));
      const result={q:x,e:y,bm:norm*z,queryOnly:norm*queryOnly};
      if(explain.has(doc.n))evidence[key]={words:vocab.size,mass:d,detail,score:result};
      return result;
    }
    const u=score('person'),r=score('reply'),round=score('both');
    const direct=Math.max(u.q,r.q),echo=Math.max(u.e,r.e);
    const values={max:[Math.max(direct,echo),direct],user:[Math.max(u.q,u.e),u.q],
      sum:[direct+echo,direct],userSum:[u.q+u.e,u.q],
      round:[Math.max(round.q,round.e),round.q],roundSum:[round.q+round.e,round.q],
      bm:[round.bm,round.queryOnly],bmUser:[u.bm,u.queryOnly],
      bmQuery:[round.queryOnly,round.queryOnly],maxQuery:[direct,direct]};
    for(const k of methods)ranks[k].push({n:doc.n,v:values[k][0],tie:values[k][1]});
    if(explain.has(doc.n))audit.push({...evidence,mq,me,spoken:[doc.u,doc.r]});
  }
  for(const k of methods)ranks[k].sort((a,b)=>b.v-a.v||b.tie-a.tie||b.n-a.n);
  return {ranks,audit};
}
function space(rows){
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length);
  const source=new Map(rows.map(([n,,u,r])=>[n,[words(u),words(r)]]));
  const frequency=new Map();
  for(const pair of source.values())for(const t of new Set([...pair[0],...pair[1]]))
    frequency.set(t,(frequency.get(t)||0)+1);
  const w=t=>(1+Math.log((rows.length+1)/(1+(frequency.get(t)||0))))**2;
  function similarity(a,b,min){
    let common=0,count=0,sumA=0,sumB=0;
    for(const t of a){
      sumA+=w(t);
      if(b.has(t)){common+=w(t);count++;}
    }
    if(!count||count<min)return 0;
    for(const t of b)sumB+=w(t);
    return common/Math.sqrt(sumA*sumB);
  }
  return {source,similarity};
}
module.exports={terms,dictionary,scores,space};
