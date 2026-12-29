'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

const header = {early:'早先的经历\n',old:'早先的共同经历\n',later:'后来的经历\n',
  recent:'这次上车最近三轮\n',question:'现在 主驾：',note:'上一次自己留下的备忘，可能判断有误，原话优先\n'};
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const line = (id,row,driver=false) => `第${id}轮 主驾：${row[0]}\n${driver?'':`澜行：${row[1]}\n`}`;
const tabulate = (rows, start) => rows.map((row,i)=>({id:start+i,row}));
const format = (rows, driver=false) => rows.map(({id,row})=>line(id,row,driver)).join('');
const sorted = rows => rows.slice().sort((a,b)=>a.id-b.id);
const merge = items => sorted(items).map(t=>t.text).join('');
const byId = rows => new Map(rows.map(t=>[t.id,t.row]));

function parseTurns(text) {
  const rows=[...text.matchAll(/^第(\d+)轮 主驾：([^\n]*)\n澜行：([^\n]*)\n/gm)]
    .map(([,id,driver,assistant])=>({id:Number(id),row:[driver,assistant]}));
  assert.equal(format(rows),text,'Unrecognized archived dialogue format');
  assert(rows.every((r,i)=>i===0||r.id>rows[i-1].id),'Out-of-order archived candidate');
  return rows;
}

function episode(story, variant, bankSize) {
  const later=tabulate([...story.before,story.replace[variant],...story.after],bankSize+1);
  const recent=tabulate(story.recent,bankSize+later.length+1);
  assert.equal(later.length,9);
  assert.equal(recent.length,3);
  const late=header.later+format(later), tail=header.recent+format(recent);
  return {later,recent,late,tail,buffer:late+tail,question:story.tests[0].q};
}

function choose(text, allowed) {
  const s=text.normalize('NFKC');
  const ids=((s.match(/\[[^\]]*\]/)?.[0]??s).match(/\d+/g)??[]).map(Number);
  return {rank:[...new Set(ids.filter(id=>allowed.includes(id)))].slice(0,8),bad:ids.filter(id=>!allowed.includes(id))};
}

function items(ids, rows, driver=false) {
  const known=byId(rows);
  return ids.map(id=>({id,text:line(id,known.get(id),driver)}));
}

function compactItems(text) {
  return text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map((s,i)=>({id:i+1,text:`${s}\n`}));
}

function grams(row) {
  const words=row.join('\n').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
  const features=new Set();
  for (const word of words) for (let i=0;i<word.length-1;i++)
    for (let n=2;n<=4&&i+n<=word.length;n++) features.add(word.slice(i,i+n));
  return features;
}

function rankWords(fixed, events) {
  const documents=fixed.map(t=>grams(t.row)), queries=events.map(t=>grams(t.row));
  const counts=new Map();
  for (const doc of documents) for (const term of doc) counts.set(term,(counts.get(term)??0)+1);
  const weight=term=>Math.log((fixed.length+1)/counts.get(term));
  return fixed.map((turn,i)=>({id:turn.id,score:Math.max(...queries.map(q=>
    [...documents[i]].reduce((n,term)=>n+(q.has(term)?weight(term):0),0)))}))
    .sort((a,b)=>Math.round((b.score-a.score)*1e8)||b.id-a.id).map(t=>t.id);
}

function fit(input, cap, price) {
  const kept=[];
  for(const item of input) if(price(merge([...kept,item]))<=cap) kept.push(item);
  const text=merge(kept);
  return {text,kept:kept.map(item=>item.id),dropped:input.length-kept.length,tokens:price(text)};
}

function observedCharges(input, kept, add) {
  const chosen=[];
  for(const item of input) {
    add(merge([...chosen,item]));
    if(kept.includes(item.id)) chosen.push(item);
  }
  add(merge(chosen));
}

function note(value) {
  return `${header.note}${value.trim()}\n`;
}

function request(role,instructions,prompt) {
  return {role,instructions,prompt,tools:[]};
}

module.exports={header,digest,line,format,parseTurns,episode,choose,items,compactItems,merge,fit,observedCharges,note,request,rankWords};
