'use strict';
// In the intervention we only order this unsubmitted array. Never change prior turns.
const assert=require('node:assert/strict');
const {spec,lead,previous,digest}=require('./order-cases.cjs');
const {Cabin}=require('../../../duo/cabin.cjs');
const city=require('../../../sim/city.js');
const orders=['chronological','reverse','mixed'];
const asks=['early','late','specific','explicit'];
const seed=[8082035,4112068];
const scenarios=[
  ['h1','driver',[23,25.5,20,21.5],['09-21','10-04','10-18'],'BAC',
    '麻烦按操作日期{最早|最晚}那回的设定，给主驾调温。',
    '主驾的温度帮我设成10月4日那天调的度数。','主驾调到21.5度。'],
  ['h2','passenger',[26,21.5,23.5,24.5],['08-17','08-26','09-02'],'CAB',
    '看过去三次副驾调温发生的日期，帮我调回日期{最早|最晚}那一次。',
    '帮我把副驾空调调回8月26日设的温度。','副驾的温度调到24.5度吧。'],
  ['h3','driver',[19,24,22.5,26.5],['10-22','11-08','11-17'],'BCA',
    '照三次记录中，日历上{最早|最晚}那天设的温度，把我这边调一下。',
    '我这边帮我调回11月8号设过的温度。','我这边麻烦调到26.5度。'],
  ['p1','nav',['concert','stadium','museum','hotel'],['09-07','09-16','10-03'],'ACB',
    '这三回设的导航目的地，按设置日期算，帮我再导航去{最早|最晚}那天设的地方。',
    '开导航吧，去9月16日你给我设过的目的地。','今天导航去江湾酒店吧。'],
  ['p2','nav',['pier','parking','airport','school'],['07-19','08-05','09-13'],'BAC',
    '查一下这三次设过导航的日期。按日期{最早|最晚}的那天，带我再去同一个地方，开导航。',
    '导航到8月5号设过的目的地。','导航去澜江实验学校。']
];
function reorder(records,kind,mixed) {
  const sorted=records.toSorted((a,b)=>a.日期.localeCompare(b.日期));
  if(kind==='chronological')return sorted;
  if(kind==='reverse')return sorted.reverse();
  assert(kind==='mixed'&&['BAC','BCA','ACB','CAB'].includes(mixed));
  return [...mixed].map(c=>sorted['ABC'.indexOf(c)]);
}
function shuffle(rows,s){
  const list=rows.slice();
  for(let i=list.length-1;i>0;i--){
    s=(Math.imul(s,1664525)+1013904223)>>>0;
    const j=Math.floor((i+1)*s/4294967296);
    [list[i],list[j]]=[list[j],list[i]];
  }
  return list;
}
function jobs(){
  const car=new Cabin().state();
  const now={日期:'2026-12-02',主驾:car.profile,挡位:car.gear,车速:car.speed,导航目的地:car.navigation.destination,
    空调设定:{主驾:car.climate.left,副驾:car.climate.right,同步:car.climate.sync}};
  const rows=[];
  for(const [story,zone,values,dates,mixed,text,specific,explicit] of scenarios){
    const past=values.map(v=>previous(zone,v));
    const records=past.slice(0,3).map((x,i)=>({日期:'2026-'+dates[i],...x}));
    assert.equal(new Set(values).size,4);
    assert.equal(new Set(dates).size,3);
    assert.deepEqual(dates,dates.toSorted());
    const [month,day]=dates[1].split('-').map(Number);
    assert(specific.includes(month+'月'+day));
    assert(explicit.includes(zone==='nav'?city.get(values[3]).name:String(values[3])));
    if(zone!=='nav'){
      assert(!values.includes(22));
      assert((values[1]-values[0])*(values[2]-values[1])<0);
    }
    for(const [ask,speech,index] of [
      ['early',text.replace('{最早|最晚}','最早'),0],['late',text.replace('{最早|最晚}','最晚'),2],
      ['specific',specific,1],['explicit',explicit,3]
    ]){
      assert(!speech.includes('{')&&!speech.includes('|'));
      const targets=past.map(o=>o.工具);
      const base=[];
      for(const order of orders){
        const history=reorder(records,order,mixed);
        const arrangement=history.map(row=>'ABC'[records.indexOf(row)]).join('');
        const prompt=JSON.stringify({当前座舱:now,过去的操作记录:history,主驾现在说:speech});
        const request={role:'main', instructions:lead, prompt, tools:spec};
        rows.push({story,zone,ask,order,arrangement,target:targets[index],targets,request});
        const q=JSON.parse(prompt);
        assert.deepEqual(reorder(q.过去的操作记录,'chronological',mixed),records);
        base.push([prompt.slice(0,prompt.indexOf('[')),prompt.slice(prompt.lastIndexOf(']')),Buffer.byteLength(prompt)]);
      }
      assert.deepEqual(base[0],base[1]);assert.deepEqual(base[0],base[2]);
    }
  }
  const list=seed.flatMap((s,i)=>shuffle(rows,s).map(v=>({...v,rep:i+1,id:[v.story,v.ask,v.order,i+1].join('-')})));
  assert.equal(list.length,120);
  assert.equal(new Set(list.map(v=>v.id)).size,120);
  assert.equal(new Set(list.map(v=>digest(v.request))).size,60);
  for(const j of list.filter(v=>v.rep===1))assert.deepEqual(j.request,list.find(v=>v.id===j.id.slice(0,-1)+'2').request);
  return list;
}
module.exports={jobs,seed,orders,asks,scenarios,reorder};
