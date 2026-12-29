'use strict';
// Hardware-free stress fixture. The injected model deliberately never
// decides to close a report and only follows mechanically stated commands.
// Byte counts are for JSON, never tokens, latency or in-car capacity.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {Journey}=require('./host.cjs');
const {say,feed,play}=require('./controls.cjs');
const bytes=x=>Buffer.byteLength(typeof x==='string'?x:JSON.stringify(x));
const ask='查三家店报名字。', pause='先等等。', later='接着说最早搁下的那份。';
async function trail(days,pausedLimit){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lanxing-backlog-'));
  let h,first,clock=0,last,pages=0,pageBytes=0,readJobs=0,toolBytes;
  const checkpoints=[];
  const model={
    async generate(q){
      const input=JSON.parse(q.prompt),line=input.新发言.at(-1).内容;
      const call=(name,args)=>{const r=q.invoke(name,args);assert.ok(r.ok,r.message);return r;};
      if(line===ask){
        first??=q.prompt;
        call('report_places',{query:'餐饮',when:'now',limit:3});
      }else if(line===pause){
        last={prompt:q.prompt,car:input.当前座舱};
        toolBytes=bytes(q.tools);
      }else {
        assert.equal(line,later);
        const jobs=input.当前座舱.reports.slice();
        if(input.当前座舱.其他暂停播报数){
          let before=0;
          do{
            const r=call('read_paused',{before});
            pageBytes+=bytes(r);pages++;
            assert.equal(pages<=Math.ceil(Math.max(...days)/8),true);
            jobs.push(...r.reports);
            before=r.next;
          }while(before!==null);
        }
        readJobs=jobs.length;
        assert.equal(new Set(jobs.map(j=>j.id)).size,Math.max(...days));
        assert.ok(jobs.every(j=>j.remaining===2&&j.state==='paused'));
        const e=jobs.sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1)))[0];
        assert.equal(e.id,'q1');
        assert.equal(call('resume_report',{id:e.id}).remaining,2);
      }
      return {thread:q.thread??'fixture'+(++clock),text:''};
    },async release(){},async close(){}
  };
  const open=resume=>new Journey({directory:dir,resume,model,mode:'tail',limit:4,
    pausedLimit:resume?undefined:pausedLimit});
  try{
    h=open(false);
    for(let day=1;day<=Math.max(...days);day++){
      await say(h,ask);feed(h,'advance',1500);
      assert.equal((await h.service()).op,'delivery');
      feed(h,'advance',1700);await say(h,pause);
      const visible=last.car.reports.length, other=last.car.其他暂停播报数??0;
      assert.equal(day,visible+other);
      if(pausedLimit)assert.ok(visible<=pausedLimit);
      if(days.includes(day))checkpoints.push({day,visible,other,
        carBytes:bytes(last.car),inputBytes:bytes(last.prompt),toolBytes,
        savedWorkBytes:bytes(h.vault.get('journey')),liveEvents:h.road.engine.forUser('林川').history.length});
      feed(h,'power',{mode:'off'});feed(h,'advance',86396800);feed(h,'power',{mode:'on'});
      assert.equal((await h.service()).op,'quiet');
    }
    const before=h.state();
    await h.close();h=open(true);
    assert.deepEqual(h.state(),before);
    const n=h.vault.last('林川');
    await say(h,later);
    assert.equal((await h.service()).op,'delivery');
    assert.equal(h.road.state.voice.trigger.ready[0],'q1');
    play(h);
    assert.equal((await h.service()).op,'quiet');
    const heard=h.vault.history('林川',{from:n+1}).rows.filter(r=>r.who==='澜行·已播完').map(r=>r.text);
    assert.deepEqual(heard,['青禾餐厅','东桥食堂']);
    assert.equal(h.road.sim.actions.filter(a=>a.type==='lookup').length,Math.max(...days));
    assert.equal(h.state().reports.length+(h.state().其他暂停播报数??0),readJobs-1);
    return {first,checkpoints,pages,pageBytes,readJobs,heard,world:h.road.sim.snapshot()};
  }finally{
    if(h)await h.close();
    const file=path.join(dir,'drive.sqlite');
    if(fs.existsSync(file))fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
}
async function compare(days=[1,4,12,24,48,96],limit=4){
  const unpaged=await trail(days),paged=await trail(days,limit);
  assert.deepEqual(unpaged.world,paged.world);
  assert.equal(unpaged.first,paged.first);
  const compact=({world,first,...stats})=>stats;
  return {limit,identicalVehicle:true,unpaged:compact(unpaged),paged:compact(paged)};
}
if(require.main===module)compare().then(result=>console.log(JSON.stringify(result,null,2))).catch(e=>{
  console.error(e.stack?.slice(0,1100));process.exitCode=1;
});
module.exports={compare};
