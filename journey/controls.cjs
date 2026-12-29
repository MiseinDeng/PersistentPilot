'use strict';
const assert=require('node:assert/strict');
function feed(h,type,args){
  const r=h.feed(type,args);
  assert.ok(r.ok,type+' '+r.message);
  return r;
}
function play(h){
  const v=h.road.state.voice;
  if(v)feed(h,'advance',v.until-h.state().at);
}
async function say(h,text){
  feed(h,'utterance',{seat:0,text});
  const r=await h.service();
  assert.equal(r.op,'main');
  play(h);
  return r;
}
module.exports={feed,play,say};
