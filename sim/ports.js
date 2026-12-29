(()=>{
  'use strict';
  // Narrow in-process API for a future policy. The host still owns time and the
  // experiment. This is a data contract for cooperative code, not a JS sandbox.
  const copy=value=>JSON.parse(JSON.stringify(value));
  const writes=new Set(['navigate','addStop','removeStop','endRoute','estimate','favorite','climate',
    'media','speech','speak','present','remind','cancelReminder','dismissReminder','lookup']);
  const denied=message=>({ok:false,message});
  function createCabinPorts(sim){
    function read(){
      const s=sim.state;
      if(s.power!=='on')return {available:false};
      const {route,...nav}=s.nav;
      const {status,completed,id,progress,input}=s.speech;
      return copy({available:true,at:s.now,clock:sim.clock(s.now,true),boot:s.boot,profile:s.profile,
        network:s.network,gear:s.gear,speed:s.speed,position:s.position,location:s.location,battery:s.battery,
        weather:s.weather,outside:s.outside,
        seats:s.seats.map(x=>({occupied:!!x.person,belt:x.belt,door:x.door})),
        climate:s.climate,media:s.media,call:s.call,screen:s.screen,nav,
        speech:{status,completed,id,progress,input},reminders:sim.visibleReminders(),favorites:sim.visibleFavorites()});
    }
    function observe(afterId=null){
      const events=sim.visibleEvents();
      const index=afterId===null?-1:events.findIndex(e=>e.id===afterId);
      return {available:sim.state.power==='on',cursor:events.at(-1)?.id??null,
        cursorMissing:afterId!==null&&index===-1,events:events.slice(index+1)};
    }
    function places(query){
      if(sim.state.power!=='on'||typeof query!=='string')return [];
      return copy(sim.city.search(query));
    }
    function act(type,args={}){
      if(sim.state.power!=='on')return denied('车机不可用');
      if(!writes.has(type))return denied('该操作不在座舱服务范围内');
      if(!args||typeof args!=='object'||Array.isArray(args))return denied('请输入参数对象');
      const p=copy(args);
      if(type==='speak')delete p.origin;
      if(type==='remind'&&p.person!==undefined&&p.person!==null&&p.person!==sim.state.profile)return denied('只能为当前主驾或全车设置提醒');
      if(['addStop','removeStop'].includes(type)&&!Number.isInteger(p.rev))return denied('修改途经点需指定所依据的路线版本');
      if(['navigate','addStop','removeStop','endRoute','estimate'].includes(type))p.origin='assistant';
      if(type==='estimate'||type==='lookup')delete p.delay;
      return sim.dispatch(type,p);
    }
    return Object.freeze({read,observe,places,act});
  }
  globalThis.createCabinPorts=createCabinPorts;
  if(typeof module!=='undefined'&&module.exports)module.exports=createCabinPorts;
})();
