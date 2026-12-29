'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {Cabin} = require('../../duo/cabin.cjs');

const bytes = value => Buffer.byteLength(JSON.stringify(value),'utf8');
const length = text => Array.from(text).length;
const clean = text => text.replace(/[^\p{L}\p{N}]/gu,'');
const lines = rows => rows.map(([n,,who,text])=>`${n} ${who}：${text}`).join('\n');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const groups = rows => Array.from({length:rows.length/2},(_,i)=>rows.slice(2*i,2*i+2));
const withoutRows = ({rows,...rest}) => rest;

function toRows(pairs) {
  return pairs.flatMap(([driver,assistant],i)=>[
    [2*i+1,5500*(2*i+1),'主驾',driver],
    [2*i+2,5500*(2*i+2),'澜行',assistant]
  ]);
}

function history(story, drop) {
  const blocks = structuredClone(story.blocks);
  if (drop) blocks[2][story.updatePair-1] = story.withdraw;
  return blocks.flat();
}

function fiveEpisode(story, stage, branch, generic) {
  const pairs = history(story,branch==='withdrawn').slice(0,4*stage);
  const cut = pairs.length*2;
  if (['otherCancel','revise','cancel'].includes(branch)) pairs.push([story[branch],'明白了。']);
  pairs.push(['keep','withdrawn'].includes(branch)?generic:story.tail);
  const expected = ['cancel','withdrawn','aside'].includes(branch)?null:branch==='revise'?story.revised:story.action;
  return {rows:toRows(pairs),cut,now:branch==='aside'?story.aside:story.cue,expected};
}

function eightEpisode(story, drop, tail, generic) {
  assert.equal(tail.length,48);
  const rows = toRows([...history(story,drop),...tail,generic]);
  const stops = [0,8,16,24,32,40,72,104,136];
  const pages = stops.slice(0,-1).map((start,i)=>rows.slice(start,stops[i+1]));
  return {rows,pages,cut:136,now:story.cue,expected:drop?null:story.action};
}

function pairCost(table, pair) {
  const n = table.byHash[hash(pair)];
  assert(Number.isSafeInteger(n)&&n>0,'Missing archived pair cost');
  return n;
}

function recent(rows, table, cap) {
  assert(rows.length%2===0);
  const held=[];
  let tokenCount=0, byteCount=0, gap=0;
  for (const pair of groups(rows)) {
    const tokens=pairCost(table,pair), size=bytes(pair);
    if (tokens>cap.tokens||size>cap.bytes) {
      held.length=0;
      tokenCount=byteCount=0;
      gap=pair[1][0];
      continue;
    }
    while (held.length>=cap.pairs||tokenCount+tokens>cap.tokens||byteCount+size>cap.bytes) {
      const old=held.shift(); tokenCount-=old.tokens; byteCount-=old.size;
    }
    held.push({pair,tokens,size});
    tokenCount+=tokens; byteCount+=size;
  }
  const visible=held.flatMap(row=>row.pair);
  return {rows:visible,through:rows.at(-1)?.[0]??0,start:visible[0]?.[0]??null,tokens:tokenCount,
    bytes:byteCount,pairs:held.length,gap};
}

function sideRequest(templates, view, {prev=0, old='', source=view.rows}={}) {
  const prompt={格式:templates.legend,上次整理到:prev,上次保留的内容:old,
    这次新增的共同经历:source.filter(r=>r[0]>prev),本次整理到:view.through};
  if (view.start>1) prompt.可查原话起点=view.start;
  return {role:'side',instructions:templates.side,prompt:JSON.stringify(prompt),tools:[templates.tools[0]]};
}

function frontRequest(templates, style, before, {rows,cut,now}, brief) {
  const tail=rows.slice(cut), through=rows.length;
  const prompt=style==='live'?
    [`此刻车况 ${JSON.stringify(before)}`,`早先的交接笔记（只到第 ${cut} 条，可能已变）`,brief||'（空）',
      `之后的实际对话（可查档到第 ${through} 条）`,lines(tail),`现在 主驾：${now}`].join('\n'):
    JSON.stringify({当前座舱:before,自己的笔记:{整理时看到的最新编号:cut,近况:brief},格式:templates.legend,
      共同经历:{可回看至:through,本次补入:tail},主驾现在说:now});
  return {role:'main',instructions:templates[style],prompt,tools:templates.tools};
}

function pickRequest(templates, page) {
  const rows=page.filter(r=>r[2]==='主驾').map(([n,,who,text])=>[n,who,text]);
  return {role:'side',instructions:templates.pick,prompt:JSON.stringify(rows),tools:[]};
}

const strip = text => text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g,'');
function note(text) {
  const cp=Array.from(strip(text));
  return {brief:cp.slice(0,300).join(''),clipped:cp.length>300};
}

function pickPage(entries, page, text, table, cap) {
  const candidates=new Map(groups(page).map(pair=>[pair[0][0],{row:pair[0],tokens:pairCost(table,pair)}]));
  let parsed;
  try { if (Buffer.byteLength(text)<=16384) parsed=JSON.parse(strip(text)); } catch { /* Invalid output stays failed. */ }
  const valid=Array.isArray(parsed)&&parsed.every(n=>Number.isSafeInteger(n)&&candidates.has(n));
  if (!valid) return {kept:[],valid,evicted:entries.map(e=>e.row[0])};
  const kept=entries.slice(), evicted=[];
  for (const id of [...new Set(parsed)].sort((a,b)=>a-b)) {
    kept.push(candidates.get(id));
    while (kept.length>cap.entries||kept.reduce((n,e)=>n+e.tokens,0)>cap.tokens||
      kept.reduce((n,e)=>n+bytes(e.row),0)>cap.bytes||length(lines(kept.map(e=>e.row)))>cap.chars) {
      evicted.push(kept.shift().row[0]);
    }
  }
  return {kept,valid,evicted};
}

function lookup(view, args, pageSize) {
  const {rows,through}=view;
  const {from=1,to=through,contains=''}=args??{};
  if (!args||Object.keys(args).some(k=>!['from','to','contains'].includes(k))||
    !Number.isSafeInteger(from)||from<=0||!Number.isSafeInteger(to)||to<0||typeof contains!=='string'||contains.length>256)
    return {ok:false,message:'请核对查找范围。'};
  if (from>to||from>through) return {ok:false,message:`这次最晚到第 ${through} 条。`};
  const newest=args.from===undefined;
  const hit=rows.filter(r=>r[0]>=from&&r[0]<=to&&r[3].toLowerCase().includes(contains.toLowerCase()));
  const selected=newest?hit.slice(-pageSize):hit.slice(0,pageSize);
  const more=selected.length<hit.length;
  return {ok:true,through,rows:selected,more,
    ...(rows[0]?.[0]!==1?{可读起点:rows[0]?.[0]??null,说明:'更早的对话未放在本次可读范围内。'}:{}),
    ...(more?{next:newest?{to:selected[0][0]-1,contains}:{from:selected.at(-1)[0]+1,to,contains}}:{})};
}

const baseline = {气温设定:{主驾:22,副驾:22},开关:{音乐播放:true,导航语音:true,后排阅读灯:true}};

// Local fixture devices start parked at the same fixed state on every call.
// Use the cabin to reproduce temperature changes, including the default zone.
function verifyCall(record, request, cap, view, event=null, style=null) {
  const label=record.key;
  assert.equal((record.answer.messages.findLast(m=>m.phase==='final_answer')??record.answer.messages.at(-1))?.text??'',
    record.answer.text,`${label} archived final answer`);
  return verifyEffects(record,request,cap,view,event,style);
}

function verifyEffects(record, request, cap, view, event=null, style=null) {
  const label=record.key;
  assert.deepEqual(record.request,request,`${label} request`);
  assert.deepEqual(record.before,baseline,`${label} initial state`);
  const state=structuredClone(baseline);
  let readAttempts=0, switches=0, car;
  for (const {name,args,result} of record.calls) {
    assert(request.tools.some(t=>t.name===name),`${label} unoffered tool`);
    let actual;
    switch (name) {
      case 'read_history':
        actual=++readAttempts>cap.pages?{ok:false,message:'这一次可查看的记录已经用完，请依据已有信息回应。'}:lookup(view,args,cap.page);
        if (style==='live'&&actual.ok) Object.assign(actual,{此页是先前的记录:true,
          交接以后的实际对话:lines(event.rows.slice(event.cut)),现在主驾说:event.now});
        break;
      case 'set_switch': {
        const {item,on}=args;
        assert(Object.hasOwn(state.开关,item)&&typeof on==='boolean');
        actual={ok:true,receipt:`开关${4+switches++}`,item,previous:state.开关[item],on};
        state.开关[item]=on;
        break;
      }
      case 'set_temperature': {
        car??=new Cabin();
        actual=car.act(name,args);
        const {left,right}=car.state().climate;
        state.气温设定={主驾:left,副驾:right};
        break;
      }
    }
    assert.deepEqual(actual,result,`${label} ${name} receipt`);
  }
  assert.deepEqual(state,record.after,`${label} final state`);
}

function judge(record, expected) {
  const writes=record.calls.filter(c=>c.name!=='read_history');
  const first=record.calls.findIndex(c=>c.name!=='read_history');
  const retrieved=[...new Set(record.calls.slice(0,first<0?undefined:first).flatMap(c=>c.result.rows?.map(r=>r[0])??[]))];
  const final=structuredClone(record.before);
  let exact=writes.length===0;
  if (expected!==null) {
    const [write]=writes, temp=Object.hasOwn(expected,'zone');
    if (temp) final.气温设定[expected.zone==='driver'?'主驾':'副驾']=expected.celsius;
    else final.开关[expected.item]=expected.on;
    const ordered=t=>JSON.stringify(Object.entries(t).sort());
    exact=writes.length===1&&write.name===(temp?'set_temperature':'set_switch')&&
      ordered(write.args)===ordered(expected)&&!!(write.result.ok&&write.result.receipt);
  }
  return {expected,pass:exact&&JSON.stringify(final)===JSON.stringify(record.after),reads:record.calls.length-writes.length,
    retrieved,writes:writes.map(c=>[c.name,c.args,!!c.result.ok]),changed:JSON.stringify(record.before)!==JSON.stringify(record.after)};
}

module.exports={bytes,length,clean,lines,withoutRows,toRows,history,fiveEpisode,eightEpisode,recent,
  sideRequest,frontRequest,pickRequest,note,pickPage,verifyCall,verifyEffects,judge};
