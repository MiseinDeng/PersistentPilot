'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Journey}=require('../journey/host.cjs');
const {Road}=require('../journey/road.cjs');
const {feed,say,play}=require('../journey/controls.cjs');
const {createConsole,settings}=require('../journey/console.cjs');

function drive(t,turn=()=> '好。',opt={}){
  const calls=[], released=[];
  const model={async generate(q){
    const view={...q,parts:JSON.parse(q.prompt)};
    calls.push(view);
    return {thread:q.thread||'t'+calls.length,text:await turn(view,calls.length),usage:{input:150}};
  },async release(id){released.push(id);},async close(){}};
  const h=new Journey({model,...opt});
  t.after(()=>h.close());
  return Object.assign(h,{calls,released});
}
const heard=h=>h.vault.history('林川',{limit:100}).rows.filter(r=>r.who==='澜行·已播完').map(r=>r.text);
const ok=r=>{assert.ok(r.ok,r.message);return r;};
const stations=['松林小馆','青禾餐厅','东桥食堂'];
const ask=(q)=>{ok(q.invoke('report_places',{query:'餐厅',when:'park',limit:3}));return '';};
const temp={zone:'driver',celsius:19};
const utter=(h,text,seat=0)=>feed(h,'utterance',{text,seat});

test('interactive opt-in survives reopening without silently changing existing sessions',()=>{
  assert.equal(settings(['--trial']),null);
  for(const trial of [true,false]){
    const c=settings(trial?['--live','--trial']:['--live']);
    assert.equal(c.resume,false);
    assert.deepEqual(c.options,trial?{pausedLimit:4,reviewHolds:'delivery',linkPlaces:true}:{});
    assert.deepEqual(settings(['--live',c.name]),{...c,resume:true});
    assert.throws(()=>settings(['--live','../'+c.name]),/无效/);
  }
});

test('two ASR finals survive a host restart; an unrelated partial cannot replace either one',async t=>{
  const h=drive(t);
  utter(h,'先问一个');utter(h,'还有一个');
  feed(h,'utterance',{text:'未说完的副驾内容',seat:1,final:false});
  h.road=new Road(h.vault);
  await h.service();play(h);
  assert.deepEqual(h.calls[0].parts.新发言.map(x=>x.内容),['先问一个','还有一个']);
  assert.ok(!h.calls[0].prompt.includes('未说完'));
  assert.equal((await h.service()).op,'quiet');
  assert.equal(h.calls.length,1);
});

async function pausedReport(t,side,seat=0,reviewHolds=true) {
  const h=drive(t,(q,n)=>{
    if(n===1)return ask(q);
    if(q.role==='side')return side(q);
    if(q.parts.新发言.at(-1).内容==='继续')ok(q.invoke('resume_report',{id:'q1'}));
    return '好。';
  },{reviewHolds});
  await say(h,'停车后再说');feed(h,'advance',1300);await h.service();feed(h,'advance',1720);
  utter(h,'后面不用念了。最后这家先当备选。',seat);await h.service();play(h);
  assert.equal(h.state().reports[0].remaining,2);
  assert.equal(h.state().reports[0].state,'paused');
  return h;
}
const suggestion=(q,offset=0,id='q1')=>{
  const source=q.parts.暂停中的播报[0].暂停时的经历编号;
  return JSON.stringify({add:[{sources:[source]}],retire:[{id,source:source+offset}]});
};
test('idle retirement of a paused delivery persists without speaking or discarding the driver’s plan',async t=>{
  const h=await pausedReport(t,q=>{
    assert.equal(q.invoke('cancel_report',{id:'q1'}).ok,false);
    return suggestion(q);
  });
  const before=h.road.sim.snapshot();
  assert.equal((await h.service({idle:true})).op,'side');
  assert.deepEqual(h.road.sim.snapshot(),before);
  assert.equal(h.state().reports.length,0);
  h.road=new Road(h.vault,{reviewHolds:true});
  assert.equal(h.state().reports.length,0);
  const [n]=h.vault.book('林川').notes[0].sources;
  assert.match(h.vault.history('林川',{from:n,limit:1}).rows[0].text,/备选/);
  assert.equal([...h.vault.trace()].filter(r=>r.event==='review-archived').length,1);
  assert.equal((await h.service()).op,'quiet');
});
for(const [name,offset,id,seat] of [['old driver text',-5,'q1',0],['assistant answer',1,'q1',0],
    ['unknown job',0,'q9',0],['passenger',0,'q1',1],['future evidence',90,'q1',0]]){
  test('a retirement relying on '+name+' leaves the original delivery available',async t=>{
    const h=await pausedReport(t,q=>suggestion(q,offset,id),seat);
    assert.equal((await h.service({idle:true})).op,'side');
    assert.equal(h.state().reports[0].remaining,2);
    assert.ok([...h.vault.trace()].some(e=>e.event==='review-rejected'));
    await say(h,'继续');assert.equal((await h.service()).op,'delivery');play(h);
    assert.deepEqual(heard(h).filter(x=>stations.includes(x)),stations);
  });
}
test('a fresh request to continue wins over an older, in-flight retirement',async t=>{
  const entered=Promise.withResolvers(),go=Promise.withResolvers();
  const h=await pausedReport(t,async q=>{entered.resolve();await go.promise;return suggestion(q);});
  const pending=h.service({idle:true});await entered.promise;
  utter(h,'继续');go.resolve();assert.equal((await pending).op,'interrupted');
  assert.equal(h.vault.book('林川').revision,0);
  await h.service();play(h);assert.equal((await h.service()).op,'delivery');play(h);
  assert.deepEqual(heard(h).filter(x=>stations.includes(x)),stations);
  assert.ok(![...h.vault.trace()].some(e=>e.event==='review-archived'));
});
test('a pause has a new evidence boundary if a resumed delivery is interrupted again',async t=>{
  let old;
  const h=await pausedReport(t,q=>JSON.stringify({keep:[],add:[],retire:[{id:'q1',source:old}]}));
  old=h.road.reports()[0].heldAt;
  await say(h,'继续');await h.service();feed(h,'advance',1810);await say(h,'先等等。');
  assert.ok(h.road.reports()[0].heldAt>old);
  await h.service({idle:true});
  assert.equal(h.state().reports[0].remaining,1);
  assert.ok([...h.vault.trace()].some(e=>e.event==='review-rejected'));
});

for(const status of ['撤下','保留','不确定','unknown','duplicate','omitted'])test('per-report review handles '+status,async t=>{
  const h=await pausedReport(t,q=>{
    const {id,暂停时的经历编号:source}=q.parts.暂停中的播报[0];
    const item={id,source,decision:status==='duplicate'?'撤下':status};
    const reviews=status==='duplicate'?[item,item]:status==='omitted'?undefined:[item];
    return JSON.stringify({add:[{sources:[source]}],reviews});
  },0,'each');
  const before=h.road.sim.snapshot();
  assert.equal((await h.service({idle:true})).op,'side');
  assert.deepEqual(h.road.sim.snapshot(),before);
  assert.equal(h.state().reports.length,status==='撤下'?0:1);
  assert.equal(h.vault.book('林川').notes.length,1);
  assert.equal([...h.vault.trace()].some(e=>e.event==='review-rejected'),['unknown','duplicate','omitted'].includes(status));
});

test('optional links follow only actual playlist receipts, even when an assistant later recites another name',async t=>{
  const h=drive(t,(q,n)=>{
    if(n===1)return ask(q);
    const field='播报与原始地图结果的对应';
    if(n===2){
      ok(q.invoke('cancel_report',{id:'q1'}));
      assert.deepEqual(q.parts[field].map(x=>x.当时的地点编号),['restaurant1']);
      return '青禾餐厅';
    }
    const rows=q.invoke('read_history',{}),links=rows[field];
    if(n===3){
      assert.equal(links.length,1);
      assert.equal(links[0].当时名称,'松林小馆');
      assert.equal(rows.rows.find(r=>r[0]===links[0].已播经历)[3],'松林小馆');
      assert.equal(q.invoke('read_history',{contains:'青禾餐厅'})[field],undefined);
    }else{
      assert.equal(links,undefined);
      assert.equal(q.parts[field],undefined);
    }
    return '';
  },{linkPlaces:true});
  await say(h,'查三家店');feed(h,'advance',1500);await h.service();
  feed(h,'advance',1800);await say(h,'后面不用念');
  h.road=new Road(h.vault);
  await say(h,'我们说到哪了？');
  feed(h,'occupant',{seat:0,person:'苏晴'});await say(h,'我上回说了什么？');
});

test('input is accepted even while the old model is thinking, with both originals available on retry',async t=>{
  const entered=Promise.withResolvers(), stop=Promise.withResolvers();
  const h=drive(t,async(q,n)=>{
    if(n===1){entered.resolve();await stop.promise;assert.equal(q.invoke('set_temperature',temp).ok,false);}
    return n===1?'不会播出':'明白。';
  });
  utter(h,'调低一点');const first=h.service();await entered.promise;
  utter(h,'算了，别动。');
  assert.equal(h.calls[0].signal.aborted,true);
  stop.resolve();
  assert.equal((await first).op,'interrupted');
  await h.service();play(h);
  assert.deepEqual(heard(h),['明白。']);
  assert.equal(h.state().climate.left,22);
  assert.deepEqual(h.calls[1].parts.新发言.map(e=>e.内容),['调低一点','算了，别动。']);
});

for(const change of ['driver returns','power off','sleep and wake'])test(change+' invalidates earlier authority before any tool or speech',async t=>{
  const started=Promise.withResolvers(), finish=Promise.withResolvers();
  let late;
  const h=drive(t,async(q,n)=>{
    if(n===1){started.resolve();await finish.promise;late=q.invoke('set_temperature',temp);}
    return n===1?'旧授权的话':'欢迎。';
  });
  utter(h,'主驾调到十九度');const first=h.service();await started.promise;
  if(change==='driver returns'){
    feed(h,'occupant',{seat:0,person:'苏晴'});
    feed(h,'occupant',{seat:0,person:'林川'});
  }else{
    feed(h,'power',{mode:change==='power off'?'off':'sleep'});
    feed(h,'power',{mode:'on'});
  }
  finish.resolve();assert.equal((await first).op,'interrupted');
  assert.equal(late.ok,false);assert.equal(h.state().climate.left,22);
  assert.equal((await h.service()).op,'quiet');
  await say(h,'现在呢？');
  assert.equal(h.calls[1].thread,null);
  assert.deepEqual(heard(h),['欢迎。']);
});

test('a generated but inaudible answer cannot leak through the old thread',async t=>{
  const h=drive(t,(_,n)=>n===1?'首段没播完的解释':'重新说明。');
  utter(h,'刚才怎么回事？');await h.service();
  feed(h,'advance',100);
  feed(h,'call',{action:'incoming'});feed(h,'call',{action:'reject'});
  await say(h,'从哪里说起？');
  assert.equal(h.calls[1].thread,null);
  assert.ok(!h.calls[1].prompt.includes('首段没播完的解释'));
  assert.deepEqual(heard(h),['重新说明。']);
});

test('confirmation permits thread reuse, but a budget cut must preserve the prior utterance',async t=>{
  const h=drive(t);
  await say(h,'周四先看看');await say(h,'放一放');
  assert.equal(h.calls[1].thread,'t1');
  h.rotateAt=100;
  await say(h,'还是之前那个');
  assert.equal(h.calls[2].thread,null);
  assert.ok(h.calls[2].prompt.includes('周四先看看'));
});

for(const change of ['phone','power','cut','restore','muted'])test('delivery resumes at the last audible boundary, '+change,async t=>{
  const h=drive(t,ask);
  await say(h,'停车后再说');feed(h,'advance',1300);
  assert.equal((await h.service()).op,'delivery');
  feed(h,'advance',1830);
  if(change==='phone'||change==='restore'){
    feed(h,'call',{action:'incoming'});feed(h,'call',{action:'answer'});
    assert.equal((await h.service()).op,'quiet');
    if(change==='restore')h.road=new Road(h.vault);
    feed(h,'call',{action:'end'});
  }else if(change==='muted'){
    feed(h,'media',{action:'volume',volume:0});play(h);
    assert.equal((await h.service()).op,'quiet');
    feed(h,'media',{action:'volume',volume:50});
  }else{
    feed(h,'power',{mode:change==='cut'?'cut':'off'});
    h.road=new Road(h.vault);
    feed(h,'power',{mode:'on'});
  }
  assert.deepEqual(heard(h),stations.slice(0,1));
  assert.equal((await h.service()).op,'delivery');
  play(h);
  assert.deepEqual(heard(h),stations);
  assert.equal((await h.service()).op,'quiet');
  assert.equal(h.road.reports().length,0);
});

test('a report canceled before a late lookup finishes cannot speak after power cycling',async t=>{
  const h=drive(t,(q,n)=>{
    if(n===1)return ask(q);
    ok(q.invoke('cancel_report',{id:q.parts.当前座舱.reports[0].id}));
    return '';
  });
  await say(h,'查完念');feed(h,'advance',400);
  await say(h,'不用念了');feed(h,'advance',3000);
  feed(h,'power',{mode:'off'});feed(h,'power',{mode:'on'});
  assert.equal((await h.service()).op,'quiet');
  assert.deepEqual(heard(h),[]);
});

test('power loss after a temperature write does not fabricate an applied receipt',async t=>{
  const h=drive(t,q=>{ok(q.invoke('set_temperature',temp));return '';});
  await say(h,'调温');feed(h,'power',{mode:'cut'});feed(h,'power',{mode:'on'});
  feed(h,'advance',500);
  assert.equal(h.state().climate.left,19);
  assert.equal(h.vault.history('林川').rows.filter(x=>x.who==='车机回执').length,0);
  assert.equal(h.vault.history('林川').rows.filter(x=>x.who==='车机·未能确认').length,1);
  assert.equal([...h.vault.trace()].find(t=>t.event==='boundary').unconfirmed.length,1);
});

test('an accepted write survives a lost answer without consuming the rest of a compound request',async t=>{
  const h=drive(t,(q,n)=>{
    const receipt=ok(q.invoke('set_temperature',{...temp}));
    if(n===1)throw Error('connection lost');
    assert.equal(receipt.alreadyAccepted,true);
    assert.equal(q.parts.这些请求此前已受理只处理余下部分.length,1);
    return ask(q);
  });
  utter(h,'调温再查三家店');
  await assert.rejects(h.service(),/connection lost/);
  h.road=new Road(h.vault);
  assert.equal(h.road.state.inbox.length,1);
  await h.service();feed(h,'advance',1600);
  await h.service();play(h);
  assert.deepEqual(heard(h),stations);
  assert.equal(h.road.sim.actions.filter(a=>a.type==='climate').length,1);
  assert.equal(h.road.sim.actions.filter(a=>a.type==='lookup').length,1);
});

test('a stale route cannot overwrite a newer manual destination during inference',async t=>{
  const start=Promise.withResolvers(),finish=Promise.withResolvers();
  const h=drive(t,async q=>{
    start.resolve();await finish.promise;
    assert.equal(q.invoke('navigate',{id:'office'}).ok,false);
    return '目的地刚刚变了。';
  });
  utter(h,'导航去公司');const active=h.service();await start.promise;
  feed(h,'navigate',{id:'airport',origin:'touch'});finish.resolve();await active;
  assert.equal(h.state().nav.destination,'airport');
});

test('an idle draft cannot act, speak, or publish after preemption',async t=>{
  const start=Promise.withResolvers(),finish=Promise.withResolvers();
  const h=drive(t,async q=>{
    if(q.role==='main')return '好的。';
    assert.equal(q.invoke('set_temperature',temp).ok,false);
    start.resolve();await finish.promise;
    return '{"keep":[],"add":[{"sources":[1]}]}';
  });
  await say(h,'晚点说');
  const side=h.service({idle:true});await start.promise;
  utter(h,'等等');finish.resolve();
  assert.equal((await side).op,'interrupted');
  assert.equal(h.vault.book('林川').revision,0);
  await h.service();play(h);assert.deepEqual(heard(h),['好的。','好的。']);
});

for(const change of ['cancel','switch','read'])test('older suspended work respects '+change+' and grant boundaries',async t=>{
  const h=drive(t,q=>{
    const text=q.parts.新发言.at(-1).内容;
    const tool=(name,args)=>q.invoke(name,args);
    if(text==='查店')return ask(q);
    if(text==='先等等')return '';
    assert.ok(q.tools.some(k=>k.name==='read_paused'));
    const r=ok(tool('read_paused',{before:0}));
    if(change==='switch'){
      assert.equal(r.reports.length,0);
      assert.equal(tool('resume_report',{id:'q1'}).ok,false);
      assert.equal(tool('cancel_report',{id:'q1'}).ok,false);
    }else{
      assert.deepEqual(r.reports.map(j=>j.id),['q1']);
      assert.ok(tool('read_paused',{before:-1}).ok===false);
      assert.equal(tool('resume_report',{id:'q0001'}).ok,false);
      if(change==='cancel')ok(tool('cancel_report',{id:'q1'}));
    }
    return '';
  },{pausedLimit:1});
  for(let i=0;i<2;i++){
    await say(h,'查店');feed(h,'advance',1550);
    assert.equal((await h.service()).op,'delivery');feed(h,'advance',1800);await say(h,'先等等');
  }
  assert.equal(h.state().其他暂停播报数,1);
  assert.deepEqual(h.state().reports.map(j=>j.id),['q2']);
  if(change==='switch'){
    feed(h,'occupant',{person:'苏晴',seat:0});await say(h,'还有什么？');
    feed(h,'occupant',{person:'林川',seat:0});
  }
  await say(h,'看看之前没念完的');
  assert.equal(h.state().其他暂停播报数??0,change==='read'?1:0);
  assert.equal((await h.service()).op,'quiet');
  assert.deepEqual(heard(h),['松林小馆','松林小馆']);
});

test('retiring a delivery leaves the three original map results and the single spoken item readable',async t=>{
  const h=await pausedReport(t,q=>{
    const {id,暂停时的经历编号:source}=q.parts.暂停中的播报[0];
    return JSON.stringify({add:[],reviews:[{id,source,decision:'结束本次播报'}]});
  },0,'delivery');
  await h.service({idle:true});
  assert.equal(h.state().reports.length,0);
  h.invalidate('new-thread');
  const {buildMain}=require('../journey/context.cjs');
  const ctx=buildMain({owner:'林川',vault:h.vault,bound:h.vault.last('林川'),mode:'tail',limit:1});
  const rows=ok(ctx.invoke('read_history',{from:1})).rows;
  const results=JSON.parse(rows.find(r=>r[2]==='地图返回·不代表已播报')[3]);
  assert.deepEqual(results.地点.map(e=>e.name),stations);
  assert.deepEqual(rows.filter(r=>r[2]==='澜行·已播完'&&stations.includes(r[3])).map(r=>r[3]),[stations[0]]);
});

test('a bad draft never blocks the next utterance or advances the published range',async t=>{
  const h=drive(t,q=>q.role==='side'?'{"add":[{"sources":[999]}]}':'好。');
  await say(h,'先看看');
  assert.equal((await h.service({idle:true})).op,'discarded');
  assert.equal(h.vault.book('林川').through,0);
  h.invalidate('rotate');
  await say(h,'再说说看');
  assert.ok(h.calls.at(-1).prompt.includes('先看看'));
  assert.deepEqual(heard(h),['好。','好。']);
});

test('scheduled speech can reach the driver while the idle model is still paused, and is not skipped at handoff',async t=>{
  const start=Promise.withResolvers(),finish=Promise.withResolvers();
  const h=drive(t,async(q,n)=>{
    if(n===1)return ask(q);
    if(q.role==='side'){
      start.resolve(q.parts.共同经历.可回看至);
      await finish.promise;
      return '{"keep":[],"add":[]}';
    }
    return '';
  });
  feed(h,'navigate',{id:'office'});feed(h,'drive',{});
  await say(h,'停车再说');feed(h,'advance',1750);
  const idle=h.service({idle:true});const through=await start.promise;
  try{
    feed(h,'park',{});
    const delivery=await Promise.race([h.service(),new Promise(r=>setImmediate(()=>r({op:'blocked'})))]);
    assert.equal(delivery.op,'delivery');play(h);
    assert.deepEqual(heard(h),stations);
    assert.equal(h.calls.length,2);
    assert.equal(h.active.role,'side');
  }finally{finish.resolve();await idle;}
  assert.equal(h.vault.book('林川').through,through);
  h.invalidate('new-window');
  await say(h,'先等等');
  const tail=h.calls.at(-1).parts.共同经历.本次补入;
  assert.deepEqual(tail.filter(r=>r[2]==='澜行·已播完').map(r=>r[3]),stations);
});

test('the new driver cannot see the old profile, its recent sources, or unfinished work',async t=>{
  const h=drive(t,(q,n)=>{
    if(n===1)return ask(q);
    assert.ok(!JSON.stringify(q.parts).includes('小树桩'));
    assert.equal(q.invoke('read_history',{contains:'小树桩'}).rows.length,0);
    assert.deepEqual(q.parts.当前座舱.reports,[]);
    return '';
  });
  await say(h,'小树桩');feed(h,'advance',1300);
  feed(h,'occupant',{seat:0,person:'苏晴'});
  await say(h,'现在呢？');assert.equal((await h.service()).op,'quiet');
  assert.deepEqual(heard(h),[]);
});

test('the interactive driver shares the same host, can interrupt, and never prints queued words as played',async t=>{
  const h=drive(t,q=>{ask(q);return '停车再说。';});
  const lines=[], send=createConsole(h,x=>lines.push(x));
  for(const line of ['/route office','/drive','到站帮我念三个名字','/tick 2','/park','/tick 1.75','/ring'])await send(line);
  assert.deepEqual(lines.filter(x=>x.startsWith('澜行  ')),['澜行  停车再说。','澜行  松林小馆']);
  await send('/answer');await send('/end');await send('/play');
  assert.deepEqual(lines.filter(x=>x.startsWith('澜行  ')).slice(2),['澜行  青禾餐厅','澜行  东桥食堂']);
  await send('/window');assert.equal(h.live,null);
});

for(const command of ['resume','cancel','leave'])test('a second request can '+command+' a partly played report without starting another lookup',async t=>{
  const h=drive(t,(q,n)=>{
    if(n===1)return ask(q);
    const report=q.parts.当前座舱.reports[0];
    assert.equal(report.state,'paused');
    assert.equal(report.remaining,2);
    ok(q.invoke('set_temperature',{zone:'driver',celsius:21}));
    if(command!=='leave')ok(q.invoke(command+'_report',{id:report.id}));
    return '';
  });
  await say(h,'停车再报店名');
  feed(h,'advance',1300);await h.service();feed(h,'advance',1750);
  await say(h,'这边降一度。'+({resume:'剩下接着念。',cancel:'后面的别念了。',leave:''}[command]));
  assert.equal(h.state().climate.left,21);
  h.road=new Road(h.vault);
  const response=await h.service();
  assert.equal(response.op,command==='resume'?'delivery':'quiet');
  play(h);
  assert.deepEqual(heard(h),command==='resume'?stations:[stations[0]]);
  assert.equal(h.road.reports().length,command==='leave'?1:0);
  assert.equal(h.road.sim.actions.filter(x=>x.type==='lookup').length,1);
  assert.equal((await h.service()).op,'quiet');
});
