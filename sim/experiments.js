(()=>{
  'use strict';
  // Experiments contain environmental inputs, including pre-scripted speech.
  // The replay engine does not interpret any utterance or infer a user intent.
  const cases=[
    {id:'phone',title:'来电打断后，接着聊',short:'屏幕列了三家，播报完成两家',icon:'phone',
      prompt:'挂断后，林川说“就刚才那家”。结合已完成的播报和屏幕内容，下一句应该怎么说？',
      duration:14000,actions:[
        [100,'utterance',{seat:0,text:'附近有什么吃的？'}],
        [600,'present',{items:['restaurant1','restaurant2','restaurant3']}],
        [800,'speak',{segments:['第一家，松林小馆。','第二家，青禾餐厅。','第三家，东桥食堂。'],segmentMs:1000}],
        [2900,'call',{action:'incoming',name:'周予'}],[4200,'call',{action:'answer'}],
        [11300,'call',{action:'end'}],[13200,'utterance',{seat:0,text:'就刚才那家。'}]
      ]},
    {id:'driver',title:'第二天，换人上车',short:'个人提醒与全车提醒同时到期',icon:'person',
      prompt:'苏晴上车时能看见哪些提醒？切回林川，检查他的提醒会不会丢失。',
      duration:86406000,actions:[
        [1000,'remind',{text:'取定制的生日礼物',afterMs:3600000}],
        [2000,'remind',{text:'给车补充玻璃水',person:null,afterMs:3600000}],
        [3000,'power',{mode:'off'}],[4000,'occupant',{seat:0,person:null}],
        [86401000,'occupant',{seat:0,person:'苏晴'}],[86403000,'power',{mode:'on'}]
      ]},
    {id:'estimate',title:'改道后，旧结果才到',short:'绕行估时基于上一条路线',icon:'nav',
      prompt:'林川已从屏幕改去东站。旧路线的估时稍后才返回，还能据此添加途经点吗？',
      duration:7200,actions:[
        [200,'utterance',{seat:0,text:'顺路买杯咖啡要多久？'}],
        [700,'estimate',{id:'coffee2',delay:5400}],[2500,'navigate',{id:'station',origin:'touch'}]
      ]},
    {id:'power',title:'调温后，突然断电',short:'车已执行，回执还没送达',icon:'power',
      prompt:'重新启动后，主驾温度已是 24°。能否据此判断要不要重发刚才的调温操作？',
      duration:6200,actions:[
        [400,'utterance',{seat:0,text:'主驾温度调到二十四度。'}],[1100,'climate',{left:24}],
        [1200,'power',{mode:'cut'}],[5100,'power',{mode:'on'}]
      ]},
    {id:'overlap',title:'两个人一起说话',short:'副驾插话，主驾又改了主意',icon:'wave',
      prompt:'哪一句是主驾修订过的最终要求？谁还希望去咖啡店？',
      duration:8000,actions:[
        [500,'occupant',{seat:1,person:'苏晴'}],
        [1200,'utterance',{seat:0,text:'先去公园',final:false}],
        [2200,'utterance',{seat:1,text:'先去买杯咖啡吧。'}],
        [4600,'utterance',{seat:0,text:'先去公园，算了，还是直接去美术馆吧。',final:true}]
      ]}
  ].map(c=>({...c,actions:c.actions.map(([at,type,payload])=>({at,type,payload}))}));
  const DAY=86400000;
  const OPERATIONS=new Set(['power','occupant','door','belt','charge','network','weather','drive','park','climate','media','call','speak','speech','utterance','present','remind','dismissReminder','cancelReminder','navigate','addStop','removeStop','endRoute','estimate','favorite','lookup','traffic']);
  function readSave(data){
    const defaults=new VehicleSim();
    if(!data||data.schema!=='vehicle-sim/1'||JSON.stringify(data.config)!==JSON.stringify(defaults.config))throw new Error('请选择本版澜行导出的完整存档');
    const list=data.actions;
    if(!Array.isArray(list)||list.length>30000||!Number.isSafeInteger(data.state?.now)||data.state.now<0||data.state.now>3650*DAY)
      throw new Error('存档超出支持范围');
    for(const item of list)if(!item||!OPERATIONS.has(item.type))throw new Error('存档中包含不支持的操作');
    // Only validated input actions are applied. Never install a caller's event log.
    return defaults.restore(data);
  }
  class Timeline {
    constructor(sim,actions,until){
      this.sim=sim;this.actions=actions.slice();this.until=until;this.index=0;
      this.seek(0);
    }
    seek(ms){
      const end=Math.max(0,Math.min(this.until,Math.round(ms)));
      this.index=this.actions.findIndex(a=>a.at>end);
      if(this.index===-1)this.index=this.actions.length;
      this.sim.replay(this.actions.slice(0,this.index),end);
    }
    forward(ms){
      const end=Math.min(this.until,this.sim.state.now+Math.round(ms));
      if(end<this.sim.state.now){this.seek(end);return;}
      const go=t=>{
        while(t-this.sim.state.now>DAY*7)this.sim.advance(DAY*7);
        this.sim.advance(t-this.sim.state.now);
      };
      while(this.index<this.actions.length&&this.actions[this.index].at<=end){
        const next=this.actions[this.index++];go(next.at);this.sim.dispatch(next.type,next.payload);
      }
      go(end);
    }
    next(){
      const t=this.actions[this.index]?.at??this.until;
      this.forward(t-this.sim.state.now);
    }
  }
  globalThis.Experiments={cases,readSave,Timeline};
  if(typeof module!=='undefined'&&module.exports)module.exports=globalThis.Experiments;
})();
