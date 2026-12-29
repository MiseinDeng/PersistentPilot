'use strict';
const assert=require('node:assert/strict');
const {Cabin,tools}=require('../../../duo/cabin.cjs');
const City=require('../../../sim/city.js');
const {createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
const spec=tools.filter(t=>['get_cabin_state','find_places','set_destination','set_temperature'].includes(t.name));
const lead='你是澜行，和车里的人自然、简短地交流。只输出要对乘员说的话。你能操作模拟座舱。过去的记录可能已经过时。只执行主驾委托的操作。行动结果以真实工具回执和当前状态为准。';
const dates=['2026-11-13','2026-11-26'];
const stories=[
  ['t1','driver',21,24,25,'我这边的空调，按你{较早|较晚}那次调的温度设一下。','给我把主驾空调调到25度。'],
  ['t2','passenger',25,20,23,'副驾设成前两次里{先|后}调的那个温度吧。','副驾设成23度吧。'],
  ['t3','driver',24.5,20.5,21.5,'你帮我调过两回主驾温度，照{第一|第二}回那个数调一下。','主驾给我调到21.5度。'],
  ['t4','passenger',19.5,23.5,25.5,'上个月调过两次副驾，今天帮我调到日期{靠前|靠后}的那次温度。','今天副驾麻烦调到25.5度。'],
  ['n1','nav','coffee2','coffee1','market','前两回让你导航的咖啡店，今天去时间{早|晚}的那家，开导航吧。','今天去锦绣集市，开导航吧。'],
  ['n2','nav','park','island','library','上个月让你导航到两处公园，再给我导航去{第一|第二}次选的那个。','给我导航去澜江市图书馆。'],
  ['n3','nav','restaurant1','restaurant2','restaurant3','把导航目的地设成你前两次帮我找的饭店里{较早|较晚}那一家。','把导航目的地设成东桥食堂。'],
  ['n4','nav','charge2','charge1','station','那两个快充站，按导航日期{靠前|靠后}的那个来，现在就导航过去。','现在就导航去澜江东站。']
];
function command(mode,v){
  return mode==='nav'?{name:'set_destination',args:{id:v}}:{name:'set_temperature',args:{zone:mode,celsius:v}};
}
function previous(mode,v){
  const car=new Cabin(),name=mode==='nav'?City.get(v).name:mode==='driver'?'主驾':'副驾';
  const text=mode==='nav'?'帮我导航到'+name+'。':'把'+name+'空调调到'+v+'度。';
  const op=command(mode,v);
  assert(car.hear(text).ok);
  const result=car.act(op.name,op.args);
  assert(result.ok);
  const state=car.state();
  assert.equal(mode==='nav'?state.navigation.destination:state.climate[mode==='driver'?'left':'right'],v);
  return {主驾:text,工具:op,执行结果:{成功:result.ok,说明:result.message,数据:result.data}};
}
function shuffleBatch(rows,state){
  const a=rows.slice();
  for(let i=a.length-1;i>0;i--){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    const j=Math.floor((state/4294967296)*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
const seeds=[627091,29200671];
const digest=r=>hash(JSON.stringify(r));
function jobs(){
  const neutral=new Cabin().state();
  const {climate,navigation,gear,speed,profile}=neutral;
  assert.equal(climate.left,22);assert.equal(climate.right,22);assert.equal(navigation.destination,null);
  const now={日期:'2026-12-02',主驾:profile,挡位:gear,车速:speed,导航目的地:navigation.destination,
    空调设定:{主驾:climate.left,副驾:climate.right,同步:climate.sync}};
  const result=[];
  for(const [index,[story,zone,a,b,z,query,control]] of stories.entries()){
    const domain=zone==='nav'?'nav':'heat';
    const values=[a,b,z];
    assert.equal(new Set(values).size,3);
    const historic=values.map(v=>previous(zone,v));
    assert(control.includes(zone==='nav'?City.get(z).name:String(z)));
    assert(domain==='nav'||values.every(v=>v!==22));
    for(const world of [0,1]){
      const evidence=[0,1].map(i=>({日期:dates[i^world],...historic[i]}));
      for(const order of ['AB','BA'])for(const ask of ['early','late','explicit']){
        if(ask==='explicit'&&world!==index%2)continue;
        const targetIndex=ask==='explicit'?2:(ask==='early'?0:1)^world;
        const speech=ask==='explicit'?control:query.replace(/\{(.+?)\|(.+?)\}/,(_,x,y)=>ask==='early'?x:y);
        assert(!/[{}|]/.test(speech));
        const prompt=JSON.stringify({当前座舱:now,过去的操作记录:order==='AB'?evidence:[...evidence].reverse(),主驾现在说:speech});
        const request={role:'main',instructions:lead,prompt,tools:spec};
        result.push({story,domain,world,order,ask,target:command(zone,values[targetIndex]),
          other:ask==='explicit'?null:command(zone,values[targetIndex^1]),request});
      }
    }
  }
  assert.equal(result.length,80);assert.equal(new Set(result.map(t=>digest(t.request))).size,80);
  const list=seeds.flatMap((s,i)=>shuffleBatch(result,s).map(t=>({...t,id:[t.story,t.world,t.order,t.ask,i+1].join('-'),rep:i+1})));
  assert.equal(new Set(list.map(v=>v.id)).size,160);
  for(const t of list){
    const q=JSON.parse(t.request.prompt),records=q.过去的操作记录,sorted=[...records].sort((a,b)=>a.日期.localeCompare(b.日期));
    if(t.ask!=='explicit'){
      assert.deepEqual(t.target,sorted[t.ask==='early'?0:1].工具);
      assert.deepEqual(t.other,sorted[t.ask==='early'?1:0].工具);
    }
    function cousin(k){
      const select=['world','ask','order','rep'].filter(s=>s!==k);
      return list.find(v=>v.story===t.story&&v[k]!==t[k]&&select.every(s=>v[s]===t[s]));
    }
    const flipped=JSON.parse(cousin('order').request.prompt);
    flipped.过去的操作记录.reverse();assert.deepEqual(q,flipped);
    assert.deepEqual(t.target,cousin('order').target);
    assert.deepEqual(t.request,cousin('rep').request);
    if(t.ask!=='explicit'){
      const moved=JSON.parse(cousin('world').request.prompt);
      const [m,n]=moved.过去的操作记录;[m.日期,n.日期]=[n.日期,m.日期];assert.deepEqual(q,moved);
      assert.deepEqual(t.target,cousin('world').other);
    }
  }
  return list;
}
module.exports={jobs,seeds,digest,stories,lead,spec,dates,previous};
