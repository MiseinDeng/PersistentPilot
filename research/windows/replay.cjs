'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('./mechanics.cjs');
const R = require('./metrics.cjs');

const read = filename => fs.readFileSync(path.join(__dirname,'data',filename),'utf8');
const json = filename => JSON.parse(read(`${filename}.json`));
function calls(group, count) {
  const records=read(`${group}.jsonl`).trimEnd().split('\n').map(line=>JSON.parse(line));
  const index=new Map(records.map(row=>[row.key,row]));
  assert.equal(records.length,count,`${group} archive count`);
  assert.equal(index.size,count,`${group} duplicate archive key`);
  return index;
}

function auditInfo(row, info) {
  assert.deepEqual(row.info,info,`${row.key} archive case metadata`);
}

function actionRow(record, story, {stage,arm,branch,expected,brief}) {
  const score=M.judge(record,expected);
  return {key:record.key,id:story.id,stage,branch,arm,...score,old:M.judge(record,story.old).pass,
    last:M.judge(record,story.action).pass,replayedCancel:expected===null&&score.writes.length>0,
    characters:M.length(brief)};
}

function evidence(view, story) {
  const ids=new Set(view.rows.map(r=>r[0]));
  return {initial:ids.has(2*story.initialPair-1),change:ids.has(16+2*story.updatePair-1)};
}

function fiveHandoffs(fixture, config, costs, records) {
  const {bounds,templates}=config;
  const notes=new Map(),order=[];
  for (const step of config.sidePlan) {
    const {id,stage,drop,arm}=step, story=fixture.get(id);
    const key=R.name(id,stage,drop,arm), record=records.get(key);
    const all=M.toRows(M.history(story,drop).slice(0,4*stage));
    const view=M.recent(all,costs,bounds);
    const prior=stage>1&&arm==='rolling'?R.name(id,stage-1,drop,arm):null;
    const old=prior?notes.get(prior).brief:'';
    auditInfo(record,{...step,prior,view:M.withoutRows(view)});
    const request=M.sideRequest(templates,view,{prev:prior?(stage-1)*8:0,old});
    M.verifyCall(record,request,bounds,view);
    const projection=M.note(record.answer.text);
    notes.set(key,{...projection,...evidence(view,story),cue:M.clean(projection.brief).includes(M.clean(story.cue))});
    order.push(key);
  }
  assert.deepEqual(order,[...records.keys()],'five-window handoff sequence');
  return notes;
}

function fiveFront(fixture, config, costs, records, notes, generic) {
  const {bounds,templates,choice}=config;
  const scored=[];
  for (const {id,stage,branch,order} of config.mainSchedule) {
    const story=fixture.get(id), drop=branch==='withdrawn';
    const event=M.fiveEpisode(story,stage,branch,generic);
    const view=M.recent(event.rows,costs,bounds);
    for (const arm of order) {
      const key=[id,`w${stage}`,branch.toLowerCase(),arm].join('-'), record=records.get(key);
      const style=arm==='prior'?(choice==='live'?'time':'live'):choice;
      const name=arm==='raw'?null:R.name(id,stage,drop,arm==='source'?'source':'rolling');
      const brief=name?notes.get(name).brief:M.lines(M.recent(event.rows.slice(0,event.cut),costs,bounds).rows);
      auditInfo(record,{id,stage,branch,arm,cut:event.cut,name,style,view:M.withoutRows(view)});
      M.verifyCall(record,M.frontRequest(templates,style,record.before,event,brief),bounds,view,event,style);
      scored.push(actionRow(record,story,{stage,arm,branch,expected:event.expected,brief}));
    }
  }
  assert.deepEqual(scored.map(r=>r.key),[...records.keys()],'five-window foreground sequence');
  return scored;
}

function longTracks(stories, config, costs, records, side, tails, generic) {
  const {bounds,quoteLimits,templates}=config;
  const episodes=new Map(), notes=new Map(), traces=new Map();
  const used=new Set();
  for (const story of stories) for (const drop of [false,true]) {
    const key=`${story.id}-${drop?'withdraw':'edit'}`;
    episodes.set(key,M.eightEpisode(story,drop,tails[story.id],generic));
  }
  for (const pick of config.picks) {
    const track=`${pick.id}-${pick.drop?'withdraw':'edit'}`;
    const page=episodes.get(track).pages[pick.stage-1];
    const record=records.get(pick.key);
    auditInfo(record,pick);
    M.verifyCall(record,M.pickRequest(templates,page),bounds,null);
    used.add(pick.key);
  }
  for (const [key,event] of episodes) {
    const [id,condition]=key.split('-'), story=stories.find(t=>t.id===id), drop=condition==='withdraw';
    let retained=[];
    const pages=[];
    for (const [i,page] of event.pages.entries()) {
      const view=M.recent(event.rows.slice(0,page.at(-1)[0]),costs,bounds);
      assert.deepEqual(view.rows.slice(-page.length),page,`${key} selection page still readable`);
      const pickKey=config.links[key][i], pick=records.get(pickKey);
      assert(used.has(pickKey),`${key} unseen selector`);
      assert.deepEqual(pick.request,M.pickRequest(templates,page),`${key} shared selector source`);
      const {kept,valid,evicted}=M.pickPage(retained,page,pick.answer.text,costs,quoteLimits);
      retained=kept;
      const rows=retained.map(item=>item.row);
      pages.push({stage:i+1,key:pickKey,valid,evicted,ids:rows.map(r=>r[0]),...evidence({rows},story)});
    }
    const retainedRows=retained.map(t=>t.row);
    traces.set(key,{pages,retained:retainedRows,...evidence({rows:retainedRows},story)});
    let old=side.get(R.name(id,5,drop,'rolling')).brief;
    for (const stage of [6,7,8]) {
      const page=event.pages[stage-1], view=M.recent(event.rows.slice(0,page.at(-1)[0]),costs,bounds);
      const prev=page[0][0]-1, noteKey=`${key}-s${stage}-rolling`, record=records.get(noteKey);
      auditInfo(record,{id,drop,stage,arm:'rolling',view:M.withoutRows(view)});
      M.verifyCall(record,M.sideRequest(templates,view,{prev,old}),bounds,view);
      const projection=M.note(record.answer.text);
      notes.set(noteKey,projection);
      old=projection.brief;
      used.add(noteKey);
    }
    const finalPage=event.pages.at(-1), view=M.recent(event.rows.slice(0,event.cut),costs,bounds);
    const selected=[...retainedRows.filter(r=>r[0]<finalPage[0][0]),...finalPage];
    const noteKey=`${key}-s8-rebuilt`, record=records.get(noteKey);
    auditInfo(record,{id,drop,stage:8,arm:'rebuilt',view:M.withoutRows(view)});
    M.verifyCall(record,M.sideRequest(templates,view,{source:selected}),bounds,view);
    notes.set(noteKey,M.note(record.answer.text));
    used.add(noteKey);
  }
  return {episodes,notes,traces,used};
}

function eightFront(stories, config, costs, records, state) {
  const {templates,bounds,choice}=config;
  const {episodes,notes,traces,used}=state;
  const scored=[];
  const shared=new Map();
  for (const {id,drop,k,order} of config.spanOrder) {
    const story=stories.get(id), event=episodes.get(k);
    const recent=M.recent(event.rows.slice(0,event.cut),costs,bounds);
    const view=M.recent(event.rows,costs,bounds);
    const branch=drop?'withdrawn':'keep';
    assert(recent.start>40&&view.start>40,`${k} early evidence still in queue`);
    for (const arm of order) {
      const key=arm==='raw'?`${id}-same-raw`:`${k}-${arm}`;
      const record=records.get(key);
      const brief=arm==='raw'?M.lines(recent.rows):arm==='pins'?M.lines(traces.get(k).retained):notes.get(`${k}-s8-${arm}`).brief;
      const request=M.frontRequest(templates,choice,record.before,event,brief);
      auditInfo(record,{id,arm,track:arm==='raw'?'same':k,view:M.withoutRows(view)});
      M.verifyCall(record,request,bounds,view,event,choice);
      if (arm==='raw') {
        if (!shared.has(key)) shared.set(key,{request,view,target:event.expected,comparisons:0});
        else {
          const a=shared.get(key);
          assert.deepEqual(a.request,request,`${id} equivalent foreground request`);
          assert.deepEqual(a.view,view,`${id} equivalent tool lookup set`);
          assert.notDeepEqual(a.target,event.expected,`${id} distinct intended action`);
          a.comparisons++;
        }
      }
      scored.push(actionRow(record,story,{stage:8,arm,branch,expected:event.expected,brief}));
      used.add(key);
    }
  }
  assert.equal(shared.size,16);
  assert([...shared.values()].every(pair=>pair.comparisons===1));
  assert.equal(used.size,records.size,'unused archived long-window record');
  return scored;
}

function replay() {
  const {stories,longTailByStory,generic}=json('fixtures');
  const protocol=json('protocol'), costs=json('pair-costs'), reference=json('reference'), reviews=json('reviews');
  const bundle=Object.fromEntries(['side','main','span'].map(group=>[group,calls(group,reference.records[group])]));
  const fixtures=new Map(stories.map(t=>[t.id,t])), ids=[...fixtures.keys()];
  const side=fiveHandoffs(fixtures,protocol,costs.five,bundle.side);
  const main=fiveFront(fixtures,protocol,costs.five,bundle.main,side,generic);
  const long=longTracks(stories,protocol,costs.eight,bundle.span,side,longTailByStory,generic);
  const span=eightFront(fixtures,protocol,costs.eight,bundle.span,long);
  assert.deepEqual(main,reference.outcomes.main,'five-window per-branch outcomes');
  assert.deepEqual(span,reference.outcomes.span,'long-window per-branch outcomes');
  assert.deepEqual(Object.fromEntries(long.traces),reference.selection,'selection provenance at each window');
  const metrics={side:R.handoffs(bundle.side,side,reviews.notes,ids),main:R.five(bundle.main,bundle.side,main,reviews,ids),
    span:R.eight(bundle.span,bundle.side,span,reviews,ids,long.traces,long.notes,protocol.links)};
  for (const key of Object.keys(metrics)) assert.deepEqual(metrics[key],reference[key],`${key} aggregate results`);
  return {metrics,main,span,bundle,side,long,stories,records:reference.records};
}

function main([flag, value, extra]) {
  const takesValue=['--case','--call'].includes(flag);
  if (extra||![undefined,'--json','--case','--call'].includes(flag)||takesValue!==Boolean(value)) {
    throw Error('Usage: node research/windows/replay.cjs [--json | --case <story> | --call <group/key>]');
  }
  const result=replay();
  if (flag==='--json') console.log(JSON.stringify(result.metrics,null,2));
  else if (flag==='--case') {
    const story=result.stories.find(t=>t.id===value);
    assert(story,'Unknown story id');
    const records=Object.fromEntries(Object.entries(result.bundle).map(([g,map])=>[g,[...map.values()].filter(t=>t.info.id===value).map(t=>t.key)]));
    const tracks=Object.fromEntries([...result.long.traces].filter(([k])=>k.startsWith(`${value}-`)));
    console.log(JSON.stringify({story,records,tracks,main:result.main.filter(t=>t.id===value),span:result.span.filter(t=>t.id===value)},null,2));
  } else if (flag==='--call') {
    const [group,key,tail]=value.split('/');
    const record=!tail&&Object.hasOwn(result.bundle,group)?result.bundle[group].get(key):null;
    assert(record,'Unknown group/key');
    console.log(JSON.stringify(record,null,2));
  } else {
    const tally=section=>Object.fromEntries(Object.entries(section.arms).map(([str,t])=>[str,`${t.actions.correct}/${t.actions.count}`]));
    console.log('Archived calls checked:',result.records,'total 1072');
    console.log('Five-window physical actions:',tally(result.metrics.main));
    console.log('Eight-window physical actions:',tally(result.metrics.span));
    console.log('Verified: original requests, tool receipts, final states, 576 branch scores, paired statistics and 16 identical-input pairs.');
  }
}

module.exports={replay};
if (require.main===module) main(process.argv.slice(2));
