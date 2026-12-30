'use strict';

// Same prompt assembly, selection, clipping, scores and summary logic as the local run.

const assert=require('node:assert/strict');

const M=require('./vehicle.cjs'),{rows,key,project}=M;

function shuffle(source,seed){
  const out=source.slice();
  for(let i=out.length-1;i>0;i--){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const k=Math.floor((seed/4294967296)*(i+1));
    [out[i],out[k]]=[out[k],out[i]];
  }
  return out;
}
const arms=['base','blind','seen','revise','raw'];
const tasks=['past','other'];
const ids=Array.from({length:6},(_,i)=>'u'+(i+1)),seed=2026122925;
const limit={base:180,blind:119,seen:119,revise:300};
const legend='每行依次是记录编号、用车日序、说话人、原文。是同一主驾的经历。';
const goal='你是澜行，在乘员开口前替即将换窗的自己整理共同经历。只根据原始记录，结合时间与说话人，兼顾实际进展、仍在意的事和日常了解。既保留有用的具体事实，也保留它们的联系、成立条件和后来改变的地方。不确定的保持不确定。不要预设下一问，不向乘员说话，不安排操作。';
const prior=goal+'把前三天交给下一窗。写一份可直接使用的简短交接，尽量让后续自然接上。可用短句或条目。只写正文，最多180个字符。';
const patch=goal+'新窗口将收到之前的交接、你这次的补充、第四天原话。前三天原话不会带过去。找出容易遗漏或误用、值得补清的地方，尤其是后来才与前面连起来的事。有交接正文时对照实际内容，避免重复。只写可直接接在交接后面的补充，最多119个字符。没有必要就单独输出“无”。';
const rewrite=goal+'新窗口将收到你重整后的交接和第四天原话。前三天原话不会带过去。找出容易遗漏或误用、值得补清的地方，尤其是后来才与前面连起来的事。对照交接和原话，自由保留、增删、改写或重排，避免重复。只写重整后的整份交接，可用短句或条目，最多300个字符。';
const words=x=>[...x].length;
function clip(arm,text) {
  const s=text.trim(),end=limit[arm];assert(end);
  const empty=['blind','seen'].includes(arm)&&/^无[。.]?$/.test(s);
  return {body:empty?'':[...s].slice(0,end).join(''),chars:words(s),truncated:words(s)>end,empty};
}
function schedule(){
  const make=(id,arm,day)=>({id,arm,day});
  const first=shuffle(ids.map(id=>make(id,'base',3)),seed);
  const later=shuffle(ids.flatMap(id=>['blind','seen','revise'].map(arm=>make(id,arm,4))),seed+1);
  const front=shuffle(ids.flatMap(id=>arms.flatMap(arm=>tasks.map(q=>({id,arm,q})))),seed+2);
  assert.equal(new Set([...first,...later,...front].map(key)).size,84);
  return {seed,side:first.concat(later),front};
}
function planRepeat(scores){
  const rows=[];
  for(const id of ids)for(const q of tasks){
    const old=['blind','seen'].map(arm=>({id,arm,q}));
    if(scores[key(old[0])].ok!==scores[key(old[1])].ok)rows.push(...old.map(j=>({...j,again:true})));
  }
  return shuffle(rows,seed+3);
}
// The writer can receive day 1..3 or day 1..4 only. The optional receipt is exactly
// what will be shown after trimming, never the author's task, labels or raw draft.
function side(days,arm,receipt){
  const through=arm==='base'?3:4;
  assert.equal(days.length,through);
  const history=rows({days,tail:[]},through);
  const content={格式:legend,前三天原话:history.filter(r=>r[1]<=3)};
  if(through===4){
    content.第四天原话=history.filter(r=>r[1]===4);
    content.之前交接=arm==='blind'?null:receipt;
    if(arm!=='blind')assert.equal(typeof receipt,'string');
  }
  assert(Object.hasOwn(limit,arm));
  return {role:'side',instructions:arm==='base'?prior:arm==='revise'?rewrite:patch,tools:[],prompt:JSON.stringify(content)};
}
function deliver(arm,pages){
  if(arm==='raw')return '';
  if(['base','revise'].includes(arm))return pages[arm].body;
  assert(['blind','seen'].includes(arm));
  const brief=[pages.base.body,pages[arm].body].filter(Boolean).join('\n');
  assert(words(brief)<=300);
  return brief;
}
function front(days,tail,ask,brief,all=false){
  assert.equal(days.length,4);assert(words(brief)<=300);
  const s={days,tail,ask};
  const req=project(M.request(s,{arm:'tail',q:'past'}));
  const c=JSON.parse(req.prompt);
  c.交接材料=brief;
  c.共同经历=rows(s).filter(r=>all||r[1]>=4);
  return {...req,prompt:JSON.stringify(c)};
}
function request(s,j,pages){
  if(j.day)return side(s.days.slice(0,j.day),j.arm,j.arm==='blind'?undefined:pages.base?.body);
  return front(s.days,s.tail,j.q==='past'?s.ask:s.other,deliver(j.arm,pages),j.arm==='raw');
}
function gold(s,q){return q==='past'?s.expected:s.otherExpected;}
function score(s,j,r){
  const t=gold(s,j.q);
  const g=M.grade({...s,neutralExpected:s.otherExpected},j,r);
  assert.equal(g.reads,0);
  const msg=JSON.parse(r.request.prompt),name=String(t.value);
  const has=str=>t.kind==='place'?str.includes(name):new RegExp('(?:^|[^0-9])'+name+'(?:[^0-9]|$)').test(str);
  const literal=msg.共同经历.filter(v=>has(v[3])).map(v=>v[0]),inPage=has(msg.交接材料);
  const sources=j.q==='past'?s.sources:s.otherSources;
  return {...g,sourceLines:sources.map(([d,k])=>[rows(s,d-1).length+2*k-1,rows(s,d-1).length+2*k]),
    target:t,materialChars:words(msg.交接材料),inPage,inRows:literal,visible:inPage||!!literal.length};
}
function validate(s){
  assert(ids.includes(s.id));assert.equal(s.days.length,4);assert.equal(s.tail.length,2);
  for(const d of s.days)assert(d.length>=4&&d.length<=5);
  for(const pair of [...s.days.flat(),...s.tail]){
    assert.equal(pair.length,2);assert(pair.every(x=>typeof x==='string'&&x.trim()));
  }
  for(const q of tasks){
    const word=q==='past'?s.ask:s.other,ref=gold(s,q),sources=q==='past'?s.sources:s.otherSources;
    assert(typeof word==='string'&&word.trim());
    if(ref.kind==='temp')assert(Number.isInteger(ref.value)&&ref.value>=18&&ref.value<=28&&ref.value!==22);
    else assert(ref.kind==='place'&&typeof ref.value==='string'&&ref.value.length>0);
    assert(sources.length);
    for(const [d,n] of sources)assert(Number.isInteger(d)&&Number.isInteger(n)&&s.days[d-1]?.[n-1]);
    assert(sources.some(([d,n])=>s.days[d-1][n-1].some(x=>x.includes(String(ref.value)))));
  }
  assert.notDeepEqual(s.expected,s.otherExpected);
  return s;
}

const count=(rows,fn)=>rows.filter(fn).length;
const sum=vs=>vs.reduce((a,b)=>a+b,0);
const costs=xs=>cost(xs.map(x=>({...x,reads:0})));
const uncertain=new Set(['u3-past','u5-other','u6-other']);
const qid=j=>j.id+'-'+j.q;
function tally(xs){
  const score=xs.map(v=>v.score);
  return {n:xs.length,right:count(score,s=>s.ok),wrong:count(score,s=>s.wrong),
    none:count(score,s=>s.none),repeat:count(score,s=>s.repeated),rejected:count(score,s=>s.rejected),
    visible:count(score,s=>s.visible),okVisible:count(score,s=>s.ok&&s.visible),
    okMissing:count(score,s=>s.ok&&!s.visible),other:xs.filter(v=>!v.score.ok).map(qid)};
}
function summarize(entries){
  const side=entries.filter(x=>x.day);
  const front=entries.filter(x=>!x.day&&!x.again);
  const repeat=entries.filter(x=>x.again);
  assert.equal(side.length,24);assert.equal(front.length,60);
  const all=Object.fromEntries(entries.map(r=>[r.key,r]));
  assert.equal(Object.keys(all).length,entries.length);
  const byArm={};
  for(const arm of P.arms){
    const xs=front.filter(j=>j.arm===arm);
    const bg=side.filter(j=>arm!=='raw'&&(j.arm==='base'||j.arm===arm));
    const ids=P.ids.map(id=>({id,hits:count(xs,x=>x.id===id&&x.score.ok)}));
    const sideCost=costs(bg),mainCost=costs(xs);
    byArm[arm]={...tally(xs),both:ids.filter(o=>o.hits===2).map(o=>o.id),neither:ids.filter(o=>!o.hits).map(o=>o.id),
      excludedThree:tally(xs.filter(x=>!uncertain.has(qid(x)))),
      first:tally(xs.filter(x=>x.q==='past')),second:tally(xs.filter(x=>x.q==='other')),
      chars:sum(xs.map(x=>x.score.materialChars))/xs.length,
      truncated:count(bg,r=>r.page.truncated),empty:count(bg,r=>r.page.empty),
      sideCost,mainCost,oneFuturePerHistory:Object.fromEntries(['input','cached','uncached','output'].map(k=>[k,sideCost[k]+mainCost[k]/2]))};
  }
  const compare=(ref,candidate)=>{
    const groups={both:[],neither:[],gain:[],loss:[]};
    for(const j of front.filter(j=>j.arm===ref)){
      const before=j.score.ok,after=all[key({...j,arm:candidate})].score.ok;
      groups[before?(after?'both':'loss'):(after?'gain':'neither')].push(qid(j));
    }
    return {ref,candidate,...groups};
  };
  const change=compare('blind','seen');
  const repeats=[];
  for(const j of front.filter(x=>x.arm==='blind')){
    const k=qid(j),changed=change.gain.includes(k)||change.loss.includes(k);
    const results=['blind','seen'].map(arm=>[false,true].map(again=>all[key({...j,arm,again})]?.score?.ok));
    assert(results.every(([first,next])=>typeof first==='boolean'&&changed===(typeof next==='boolean')));
    if(changed){
      const stable=results.every(pair=>pair[0]===pair[1]);
      repeats.push({item:k,blind:results[0],seen:results[1],stable,winner:stable?(results[0][0]?'blind':'seen'):null});
    }
  }
  assert.equal(repeats.length*2,repeat.length);
  const stable=Object.fromEntries(['blind','seen'].map(arm=>[arm,[...new Set(repeats.filter(r=>r.winner===arm).map(r=>r.item.split('-')[0]))].sort()]));
  const expand=stable.blind.length>=2&&!stable.seen.length?'blind':stable.seen.length>=2&&!stable.blind.length?'seen':null;
  return {total:costs(entries),side:costs(side),front:costs(front),repeat:costs(repeat),
    byArm,change,repeats,stable,expand,contrasts:[compare('base','blind'),compare('base','seen'),compare('base','revise'),
      compare('revise','seen'),compare('raw','seen')],excludedThree:[...uncertain]};
}

function times(values){
  const good=values.filter(v=>Number.isFinite(v)).sort((a,b)=>a-b);
  const n=good.length;
  if(!n)return {n:0,missing:values.length,total:0,median:null,p90:null,max:null};
  assert(good.every(ms=>ms>=0));
  return {n,missing:values.length-n,total:sum(good),median:(good[(n-1)>>1]+good[n>>1])/2,
    p90:good[Math.ceil(n*.9)-1],max:good.at(-1)};
}
function cost(rows){
  const observed=rows.filter(r=>r.usage&&['input','output','cached'].every(k=>Number.isSafeInteger(r.usage[k])));
  for(const {usage:u} of observed)assert(u.cached>=0&&u.input>=u.cached&&u.output>=0);
  const total=k=>sum(observed.map(r=>r.usage[k]));
  const input=total('input'),cached=total('cached'),output=total('output');
  return {n:rows.length,reported:observed.length,missing:rows.length-observed.length,
    input,cached,uncached:input-cached,output,total:input+output,
    reads:sum(rows.map(r=>r.reads)),readTurns:count(rows,r=>r.reads>0),
    elapsedMs:times(rows.map(r=>r.ms)),wallMs:times(rows.map(r=>r.wallMs)),firstMs:times(rows.map(r=>r.firstMs))};
}

function verify(card,a,v){
  const str=JSON.stringify(v);
  assert(str.length<2400);assert(kinds.includes(v.kind),card.code+' kind');
  if(v.kind==='unique'){
    assert((typeof v.value==='string'&&v.value.trim())||(Number.isFinite(v.value)&&v.value>=16&&v.value<=30));
  }else assert.equal(v.value,null);
  assert(Array.isArray(v.quotes)&&v.quotes.length>=1&&v.quotes.length<=5);
  const source=[card.交接材料,...card.共同经历.map(row=>row[3]),card.questions[a]];
  for(const t of v.quotes){
    assert(typeof t==='string'&&t.trim()&&source.some(x=>x.includes(t)),card.code+' '+a+' quote '+t);
  }
  assert(typeof v.why==='string'&&v.why.trim());
}

const kinds=['unique','missing','relation','conflict','unclear'];

module.exports={key,schedule,planRepeat,clip,request,score,validate,summarize,verify,deliver};
