(()=>{
  'use strict';
  // All derived fields come from the supplied observations or public vehicle
  // state. The renderer never sees a scenario, its branch or evaluation key.
  const DAY=86400000;
  const start=(8*60+26)*60000;
  const seats=['主驾','副驾','左后','右后'];
  const zone=n=>seats[n]||'未知音区';
  function time(at){
    const t=start+at;
    const sec=Math.floor(t/1000);
    const clock=[Math.floor(sec/3600)%24,Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':');
    return '第'+(1+Math.floor(t/DAY))+'天 '+clock;
  }
  function dated(packet,recent=false){
    const c=packet.current;
    const observations=packet.observations.map(e=>({...e,发生于:time(e.at),收到于:time(e.seen)}));
    const out={...packet,current:{...c,当前时刻:time(c.at)},observations};
    if(recent)out['最近两秒收到的事件']=observations.filter(e=>c.at-e.seen>=0&&c.at-e.seen<=2000).map(e=>({id:e.id,摘要:e.message}));
    return out;
  }
  function bySeat(packet,catalog){
    const turns=[];
    let pending=null;
    for(const e of packet.observations){
      if(e.name==='speech.input.final'){
        pending={e,lists:[]};turns.push(pending);
      }else if(['os.lifecycle.ready','os.user.profile_changed','hw.cabin.occupancy_changed','speech.input.overlap'].includes(e.name)){
        pending=null;
      }else if(e.name==='ui.surface.presented'&&pending&&e.seen-pending.e.seen<=4000&&
        pending.e.boot===e.boot&&pending.e.scope===e.scope&&e.seen>=pending.e.seen){
        pending.lists.push({证据:e.id,按屏幕顺序:e.data.visible_ids.map((id,i)=>({序号:i+1,id,名称:catalog[id]}))});
      }
    }
    const turn=({e,lists})=>({证据:e.id,音区:zone(e.data.seat),原话:e.data.text,...(lists.length?{紧随的屏显:lists}:{})});
    const index={};
    for(const t of turns){
      const k=zone(t.e.data.seat);
      (index[k]??=[]).push(turn(t));
    }
    return {...packet,按音区查看原话与屏显:index,索引说明:'按时间邻近关联。音区不等于身份，未知音区不能分给具体乘员。',最近一条定稿:turns.length?turn(turns.at(-1)):null};
  }
  function keepRecentResults(history,input,now){
    const set=new Set(input);
    for(const e of history)if(e.kind==='obs'&&e.name==='nav.places.results'&&e.seen<=now&&now-e.seen<=30000)set.add(e);
    return history.filter(e=>set.has(e));
  }
  module.exports={time,dated,bySeat,keepRecentResults};
})();
