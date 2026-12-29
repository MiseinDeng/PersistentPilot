'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Visit,review}=require('../journey/visit.cjs');
const {interact}=require('../journey/interview.cjs');
const {PassThrough}=require('node:stream');
const {once}=require('node:events');
const {setImmediate:tick}=require('node:timers/promises');
function stored(t,model){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'journey-visits-test-'));
  const directory=path.join(home,'probe');
  const visible=[];
  const visits=[];
  const open=(resume=false,custom={})=>{
    const v=new Visit({directory,resume,display:s=>visible.push(s),model,...custom});
    visits.push(v);return v;
  };
  t.after(async()=>{
    for(const v of visits)await v.finish();
    for(const entry of ['visit.json','visits.jsonl','feedback.jsonl','drive/drive.sqlite']){
      const target=path.join(directory,entry);if(fs.existsSync(target))fs.unlinkSync(target);
    }
    for(const p of [path.join(directory,'drive'),directory,home])if(fs.existsSync(p))fs.rmdirSync(p);
  });
  return {directory,visible,open};
}
test('one empty visit, a manual change, and a conversation stay separate, without sending feedback to the model',async t=>{
  const queries=[];
  const model={async generate(q){queries.push(q);return {thread:q.thread??'t'+queries.length,text:'听到了。'};},async close(){},async release(){}};
  const {directory,visible,open}=stored(t,model);
  let v=open();
  await v.submit('我在门口等人。');await v.submit('/temp 23');await v.finish();
  v.saveFeedback('月亮形的复查暗号','后来我自己调整了。');
  assert.throws(()=>v.saveFeedback('', ''),/结束后/);
  const silent=open(true);
  await silent.finish();silent.saveFeedback('','');
  const last=open(true);
  await last.submit('还是这里。');await last.finish();last.saveFeedback();
  assert.deepEqual(queries.map(q=>q.thread),[null,null]);
  assert.ok(queries[1].prompt.includes('门口等人'));
  assert.ok(!queries[1].prompt.includes('复查暗号'));
  assert.equal(visible.length,3);
  assert.match(visible[1],/23/);
  const plain=review(directory),detail=review(directory,true);
  assert.match(plain,/这一趟没有输入/);
  assert.match(plain,/跳过回访/);assert.match(plain,/未收集回访/);
  assert.match(plain,/后来我自己调整了/);
  assert.match(plain,/手动.*temp 23/);
  assert.doesNotMatch(plain,/请求|新窗|补入|thread|read_history/);
  assert.match(detail,/新窗/);
  assert.throws(()=>open(true,{mode:'live'}),/不一致/);
});
test('all segments actually delivered are visible together, separate from internal actions',async t=>{
  const {directory,visible,open}=stored(t,{async generate(q){
    const r=q.invoke('report_places',{query:'餐饮',when:'now',limit:3});assert.equal(r.ok,true);
    return {thread:'t',text:'好。'};
  },async close(){},async release(){}});
  const v=open();await v.submit('请报店名。');await v.finish();v.saveFeedback();
  assert.deepEqual(visible.map(s=>s.split('　')[1]),['好。','松林小馆','青禾餐厅','东桥食堂']);
  assert.doesNotMatch(review(directory),/report_places/);
  assert.match(review(directory,true),/report_places 成功/);
});
test('cancelling a live text request neither presents an unplayed answer nor collects a reply',async t=>{
  const started=Promise.withResolvers();
  const {open,visible,directory}=stored(t,{async generate(q){
    started.resolve();await once(q.signal,'abort');return {thread:'x',text:'迟到的话'};
  },async close(){},async release(){}});
  const v=open();const request=v.submit('能听见吗？');await started.promise;
  assert.equal((await v.finish(true)).status,'cancelled');await request;
  assert.throws(()=>v.saveFeedback('不能收集'),/退出/);
  v.saveFeedback();
  assert.deepEqual(visible,[]);assert.doesNotMatch(review(directory),/迟到/);
  assert.match(review(directory),/提前退出/);
});
test('the existing question flow collects optional feedback after the simulator is closed',async t=>{
  const {open,directory}=stored(t);
  const v=open(),input=new PassThrough(),output=new PassThrough();
  let s='';output.on('data',b=>s+=b.toString());
  const conversation=interact(v,input,output);
  input.write('提前到了一会儿。\n');await tick();
  input.write('/quit\n');
  for(let i=0;i<80&&!s.includes('哪儿很顺');i++)await tick();
  assert.ok(v.h.closed);
  assert.match(s,/哪儿很顺/);input.write('没有不顺。\n');await tick();
  assert.match(s,/最后怎么样/);input.write('只是想歇一会儿。\n');
  const summary=await conversation;assert.equal(summary.inputs,1);
  assert.match(review(directory),/只是想歇一会儿/);
  input.end();output.end();
});
