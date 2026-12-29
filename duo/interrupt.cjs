'use strict';
const assert=require('node:assert/strict');
const {inspect}=require('./report.cjs');
async function exercise(p,started){
  const first=await p.say('我给小书房新添了一把藤椅，想在它旁边放个落地灯。');
  assert(first.ok);
  const original=p.state().live.thread;
  const bg=p.rest('interrupt-check');
  const launched=await Promise.race([started.then(()=>true),bg.then(()=>false)]);
  if(!launched)throw Error('副脑已先结束，未做中断对照');
  // Promise resolution from the transport observer runs after the host callback.
  const keypress=Date.now();
  p.vault.log('foreground-arrived',{at:keypress});
  const next=p.say('等等，那把椅子我准备挪到阳台了，灯先不买。你还记得椅子是什么材质吗？');
  const [side,answer]=await Promise.all([bg,next]);
  assert.equal(side.skipped,'interrupted');
  assert.equal(p.state().book.revision,0);
  assert(answer.ok);
  return {original,answer};
}
function check(directory) {
  const r=inspect(directory),[first,bg,second]=r.steps;
  assert(first?.done&&second?.done&&bg?.error?.cancelled);
  assert.equal(first.request.kind,'main');assert.equal(bg.request.kind,'side');assert.equal(second.request.kind,'main');
  assert(!r.trace.some(e=>e.event==='published'));
  assert(!r.trace.some(e=>e.event==='speech'&&e.run===bg.request.seq));
  const input=r.trace.find(e=>e.event==='foreground-arrived');
  const mid=r.trace.find(e=>e.event==='transport'&&e.run===bg.request.seq&&e.info.type==='start');
  const discarded=r.trace.find(e=>e.event==='discarded'&&e.skipped==='interrupted');
  assert(mid.seq<input.seq&&input.seq<discarded.seq&&discarded.seq<second.request.seq);
  const next=r.trace.find(e=>e.event==='transport'&&e.run===second.request.seq&&e.info.type==='start');
  return {sideTurn:mid.info.turnId,waitToDiscardMs:Date.parse(discarded.utc)-input.at,
    waitToNextRequestMs:Date.parse(second.request.utc)-input.at,waitToTurnIdMs:Date.parse(next.utc)-input.at,
    preserved:first.answer.thread===second.answer.thread,reply:second.done.receipt.text,
    published:false,finishedTurns:r.completed};
}
module.exports={exercise,check};
