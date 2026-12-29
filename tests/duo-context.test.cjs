'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Pilot}=require('../duo/pilot.cjs');
const {inspect,writeReport}=require('../duo/report.cjs');
const M=require('../duo/memory.cjs');
const {Vault,emptyBook}=require('../duo/vault.cjs');
const {parse,command,fixture}=require('../duo/run.cjs');

function model(fn) {
  const seen=[];
  return {seen,async generate(args){
    const ctx=JSON.parse(args.prompt);
    const row={...args,ctx,id:args.thread||'t'+seen.length};
    seen.push(row);
    const text=await fn(row,seen.length);
    return {thread:row.id,text,usage:{input:150,output:20,cached:0}};
  },async close(){},async release(){}};
}
function setup(t,fn,config={},directory=null){
  const fake=model(fn);
  const pilot=new Pilot({model:fake,config:{idleMs:0,...config},directory});
  t.after(()=>pilot.close());
  return {fake,pilot};
}
test('first turn, continuation, notebook change and boot construct different inputs',async t=>{
  const {fake,pilot:p}=setup(t,({role,invoke,ctx})=>{
    if(role==='side')return '先前两个人聊过塘边。';
    if(ctx.主驾现在说==='改个温度')assert(invoke('set_temperature',{zone:'driver',celsius:25}).ok);
    return '收到。';
  },{recent:2});
  await p.say('聊聊塘边');
  await p.say('改个温度');
  await p.rest();
  await p.say('又过了一会');
  await p.control('restart');
  await p.say('我回来了');
  const [first,next,side,continued,newWindow]=fake.seen;
  assert.equal(first.thread,null);
  assert.equal(next.thread,first.id);
  assert.equal(next.ctx.自己的笔记,undefined);
  assert.deepEqual(next.ctx.共同经历.本次补入,[]);
  assert.equal(side.role,'side');
  assert.equal(side.thread,null);
  assert(side.ctx.这次新增的共同经历.some(r=>r[2]==='车机'&&r[3].includes('set_temperature')));
  assert.equal(continued.ctx.自己的笔记.版本,1);
  assert.equal(continued.thread,first.id);
  assert.equal(continued.ctx.当前座舱.climate.left,25);
  assert.equal(newWindow.thread,null);
  assert.notEqual(newWindow.id,first.id);
  assert.equal(newWindow.ctx.自己的笔记.版本,1);
  assert.equal(newWindow.ctx.共同经历.本次补入.length,2);
  assert.deepEqual(newWindow.ctx.共同经历.本次未展开,[1,6]);
});
test('no recent text mode can read any authorized earlier range and paginate both directions',t=>{
  const v=new Vault();t.after(()=>v.close());
  for(let n=1;n<=8;n++)v.append({profile:'甲',at:n*100,boot:1},'主驾',(n%2?'散步':'下雨')+n);
  v.append({profile:'乙',at:1,boot:2},'主驾','不共享');
  const x={vault:v,owner:'甲',bound:7,book:emptyBook(),role:'main',page:2};
  const call=args=>M.useMemory(x,'read_history',args);
  const got=call({});
  assert.deepEqual(got.rows.map(x=>x[0]),[6,7]);
  assert.deepEqual(call(got.next).rows.map(x=>x[0]),[4,5]);
  assert.deepEqual(call({from:1,to:40,contains:'散步'}).rows.map(x=>x[0]),[1,3]);
  assert.deepEqual(call(call({from:1,contains:'散步'}).next).rows.map(x=>x[0]),[5,7]);
  assert.deepEqual(call({contains:'不共享'}).rows,[]);
  assert.deepEqual(call({contains:'8'}).rows,[]);
  assert.equal(call({owner:'乙'}).ok,false);
  assert.equal(call({from:0}).ok,false);
  assert.equal(M.useMemory(x,'revise_note',{key:'a',text:'b'}).ok,false);
  const z=M.mainInput({...x,car:{profile:'甲'},text:'说说上次',settings:M.settings({recent:0})});
  assert.equal(z.shown.length,0);
  assert.deepEqual(JSON.parse(z.prompt).共同经历.本次未展开,[1,7]);
});
test('no repeated compaction: rotate a main window without scheduling side inference',async t=>{
  const {fake,pilot:p}=setup(t,()=> '嗯。',{window:2,recent:0});
  for(let i=0;i<5;i++)await p.say('原话'+i);
  assert.deepEqual(fake.seen.map(r=>r.id),['t0','t0','t2','t2','t4']);
  assert(fake.seen.every(r=>r.role==='main'));
  assert(!fake.seen[2].prompt.includes('原话1'));
  assert.equal(p.state().book.revision,0);
  assert.equal(p.state().entries,10);
});
test('side reads one contiguous batch, changes a long-term note, and actually sees a bounded snapshot',async t=>{
  const {pilot:p,fake}=setup(t,({role,invoke,ctx})=>{
    if(role==='main')return '好';
    const i=ctx.这次新增的共同经历[0][0];
    assert.equal(invoke('revise_note',{key:'左边',text:'肯定',sources:[i+2]}).ok,false);
    const response=invoke('read_history',{to:100});
    assert.equal(response.rows.at(-1)[0],i+1);
    assert(invoke('revise_note',{key:'左边',text:i===1?'试一试':'',sources:[i]}).ok);
    return '近况'+i;
  },{page:2});
  await p.say('想试试左边');await p.say('还是算了');
  assert.equal((await p.rest()).pending,2);
  assert.deepEqual(p.state().book.notes[0].sources,[1]);
  assert.equal((await p.rest()).pending,0);
  assert.deepEqual(p.state().book.notes,[]);
  assert.equal((await p.rest()).skipped,'current');
  assert.deepEqual(fake.seen.filter(r=>r.role==='side').map(r=>r.ctx.这次新增的共同经历.map(x=>x[0])),[[1,2],[3,4]]);
});
test('a turn failure after applying a vehicle command leaves a durable receipt and no automatic replay',async t=>{
  const {pilot:p,fake}=setup(t,({invoke},n)=>{
    if(n===1){
      assert(invoke('save_on_arrival',{place:'office',text:'拿茶叶'}).ok);
      throw Error('connection closed');
    }
    assert.equal(invoke('read_arrivals',{}).reminders.length,1);
    return '你之前设过了。';
  });
  await assert.rejects(p.say('到公司拿茶叶'),e=>e.effects?.length===1);
  assert.equal(fake.seen.length,1);
  await assert.rejects(p.step({op:'retry'}),/没有可安全重试/);
  assert.equal(fake.seen.length,1);
  await p.say('那件事办过了吗？');
  assert.equal(fake.seen[1].thread,null);
  assert(fake.seen[1].prompt.includes('拿茶叶'));
  assert.equal(p.state().reminders.length,1);
});
test('retry after a transport failure asks once, without another car action or duplicate user row',async t=>{
  const {pilot:p,fake}=setup(t,(_r,i)=>{
    if(i===1)throw Object.assign(Error('timeout'),{code:'LUNA_TURN_TIMEOUT'});
    return '收到了。';
  });
  await assert.rejects(p.say('这个颜色如何'),/timeout/);
  assert.equal(p.state().entries,1);
  const r=await p.step({op:'retry'});
  assert.equal(r.ok,true);
  assert.equal(p.state().entries,2);
  assert.equal(fake.seen[0].prompt,fake.seen[1].prompt);
  assert.equal([...p.vault.trace()].filter(x=>x.event==='heard').length,1);
  await assert.rejects(p.step({op:'retry'}),/没有可安全重试/);
});
test('a stale main handle can be reopened before dispatch without duplicating the utterance',async t=>{
  const {pilot:p,fake}=setup(t,(_r,n)=>{
    if(n===2)throw Object.assign(Error('unavailable'),{code:'LUNA_STALE_THREAD'});
    return '收到。';
  });
  await p.say('前一句');await p.say('后一句');
  assert.equal(fake.seen.length,3);
  assert.equal(fake.seen[2].thread,null);
  assert.equal(p.state().entries,4);
});
test('the lab script, checks and future lines never enter the model. Export is replayable',async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'duo-check-'));
  const script=fixture('outing');
  const {pilot:p,fake}=setup(t,({role})=>role==='side'?'空档整理结果':'收到。',{},directory);
  p.vault.log('fixture',{source:script});
  for(const step of script.steps)assert((await p.step(step)).ok);
  for(const x of fake.seen){
    assert(!x.prompt.includes(script.inspect[0]));
    if(x!==fake.seen.at(-1))assert(!x.prompt.includes(script.steps.at(-1).text));
  }
  await p.close();
  const a=writeReport(directory),b=inspect(directory);
  assert.equal(a.completed,5);
  assert.equal(a.threads,3);
  assert.deepEqual(a.steps,b.steps);
  assert.equal(fs.readFileSync(path.join(directory,'trace.jsonl'),'utf8').trim().split('\n').length,a.trace.length);
});
test('console commands stay outside the model',()=>{
  assert.deepEqual(command('/advance 1.5'),{op:'advance',ms:90000});
  assert.deepEqual(command('/once 试一下'),{op:'once',text:'试一下'});
  assert.deepEqual(command('普通用户的一句话'),{op:'say',text:'普通用户的一句话'});
  assert.throws(()=>command('/unsupported'));
  assert.throws(()=>parse(['--station','outing']));
  assert.throws(()=>parse(['--recent=-1']));
  assert.equal(parse(['--station']).station,true);
});

test('the context inspector reports only this driver, includes tool evidence, and ignores the one-off turn',async t=>{
  const {pilot:p}=setup(t,({ctx,invoke})=>{
    if(ctx.主驾现在说==='上次呢')assert(invoke('read_history',{}).ok);
    return '好的';
  });
  await p.say('花园里有一把伞');
  await p.say('上次呢');
  const view=p.vault.lastMain('林川');
  assert.equal(view.沿用此前请求.length,1);
  assert.equal(view.本轮实际追加.主驾现在说,'上次呢');
  assert.equal(view.本轮调用与结果[0].result.rows[0][3],'花园里有一把伞');
  await p.say('演示结束',{once:true});
  assert.deepEqual(p.vault.lastMain('林川'),view);
  await p.control('switch',{profile:'苏晴'});
  assert.equal(p.vault.lastMain(p.state().car.profile),null);
  assert.deepEqual(command('/context'),{op:'context'});
});

test('one idle gap triggers one independent side call and no unsolicited speaking',async t=>{
  const published=Promise.withResolvers();
  const {pilot:p,fake}=setup(t,({role})=>role==='side'?'记下今天的事':'听到了',{idleMs:20});
  p.notify=event=>{if(event.role==='side'&&event.event==='done')published.resolve();};
  await p.say('今天天气不错');
  const deadline=setTimeout(()=>published.reject(Error('idle did not run')),2000);
  try{await published.promise;}finally{clearTimeout(deadline);}
  await new Promise(resolve=>setTimeout(resolve,55));
  assert.deepEqual(fake.seen.map(s=>s.role),['main','side']);
  assert.equal(p.state().entries,2);
  assert.equal(p.state().book.brief,'记下今天的事');
  assert.equal([...p.vault.trace()].filter(t=>t.event==='speech').length,1);
});

test('resume restores new events after the last side pass even if a temporary id is reused',async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'duo-resume-'));
  const p=setup(t,({role})=>role==='side'?'已整理前半段':'已收到',{},directory).pilot;
  await p.say('前半段');
  await p.rest();
  await p.say('后半段');
  await p.close();
  const resumedFake=model(()=> '接着说。');
  const resumed=new Pilot({model:resumedFake,directory,resume:true});
  t.after(()=>resumed.close());
  await resumed.say('刚才说到哪了');
  const view=resumedFake.seen[0];
  assert.equal(view.thread,null);
  assert.equal(view.ctx.自己的笔记.近况,'已整理前半段');
  assert(view.ctx.共同经历.本次补入.some(r=>r[3]==='后半段'));
  await resumed.say('继续');
  assert.equal(resumed.vault.lastMain('林川').沿用此前请求.length,1);
  await resumed.close();
  const proof=inspect(directory);
  assert.equal(proof.completed,5);
  assert.equal(proof.threads,3);
  assert.deepEqual(proof.steps.at(-1).previous,[proof.steps.at(-2).request.seq]);
});

test('the interruption exercise waits for the side turn to start before submitting the next utterance',async t=>{
  const {exercise,check}=require('../duo/interrupt.cjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'duo-rapid-'));
  const started=Promise.withResolvers();
  const {pilot:p}=setup(t,async ({role,onEvent,signal},i)=>{
    onEvent({type:'start',role,turnId:'call'+i,at:new Date().toISOString()});
    if(role==='side')await new Promise((_,reject)=>{
      signal.addEventListener('abort',()=>reject(Object.assign(Error('cancelled'),{name:'AbortError'})),{once:true});
    });
    return '藤椅。';
  },{},dir);
  p.notify=e=>{if(e.event==='inference-start'&&e.role==='side')started.resolve();};
  await exercise(p,started.promise);
  await p.close();
  const result=check(dir);
  assert.equal(result.sideTurn,'call2');
  assert.equal(result.preserved,true);
  assert.equal(result.finishedTurns,2);
});
