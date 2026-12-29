(()=>{
  'use strict';
  const {$,esc,icon,album,seats,tracks,place,time,distance,minutes,button,glyph,text,content,meter,percent}=CabinUI;
  document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
  const sim=new VehicleSim(), audio=new CabinAudio();
  const state={view:'cockpit',rate:1,paused:false,point:null,revision:0};
  const car=new CabinCar($('carArt'),i=>sheets.open('seat',i));
  const map=new CockpitMap($('cityCanvas'),{
    onPlace:p=>sheets.open('place',p.id),
    onViewChange:({following})=>document.querySelector('[data-do="recenter"]').classList.toggle('detached',!following)
  });
  let toastTimer=0, timerStamp=performance.now(), lastMap, lastCar, lastTrack=-1, seeking=false;
  function toast(msg,error=false) {
    clearTimeout(toastTimer);
    text('toast',msg);$('toast').classList.toggle('error',error);$('toast').hidden=false;
    toastTimer=setTimeout(()=>$('toast').hidden=true,error?3800:2350);
  }
  function run(type,p={},success=false,quiet=false){
    if(state.review)lab.stopReview();
    const result=sim.dispatch(type,p);
    if(!quiet&&(!result.ok || success)) toast(result.message,!result.ok);
    state.revision++;
    return result;
  }
  function step(ms,manual=false){
    if(state.review&&lab.forward(ms))return;
    const s=sim.state, prev=s.gear;
    sim.advance(ms);
    if(prev==='D'&&s.gear==='P') toast(s.nav.arrived?'已到达'+place(s.location)+'，车辆已停稳':'车辆已停止，请检查电量');
    else if(manual) toast('已快进 '+minutes(ms/1000)+' · '+sim.clock(s.now,true));
    if(manual) state.revision++;
  }
  function tick(){
    const t=performance.now(),dt=Math.floor((t-timerStamp)*state.rate);
    if(state.paused||document.hidden){ timerStamp=t;return; }
    if(dt>0){
      timerStamp+=dt/state.rate;
      // A suspended laptop must not turn into days of unattended driving.
      step(Math.min(dt,3000*state.rate));
    }
  }
  function pause(b) {state.paused=b;timerStamp=performance.now();state.revision++;}
  function rate(x) {state.rate=x;timerStamp=performance.now();state.revision++;}
  function view(name) {
    state.view=name;
    $('cockpit').hidden=name!=='cockpit'; $('lab').hidden=name!=='lab';
    $('app').classList.toggle('lab-view',name==='lab');
    document.querySelectorAll('#mainNav button').forEach(el=>{
      if(el.dataset.val===name) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
    });
    lastMap=lastCar=null;
    if(name==='lab') lab.activate();
    window.scrollTo(0,0);
  }
  function rebase(){
    pause(true);state.point=null;lastMap=lastCar=null;lastTrack=-1;
    sheets.close();map.recenter();lab.activate();render();
  }
  function drive(){
    const s=sim.state;
    if(s.gear==='D'){run('park',{},true);return;}
    if(!s.profile){sheets.open('seat',0);toast('选择一位主驾后即可出发');return;}
    if(!s.nav.destination||s.nav.arrived){sheets.open('search');return;}
    const result=run('drive');
    if(!result.ok){
      const i=s.seats.findIndex(seat=>seat.door||(seat.person&&!seat.belt));
      if(i!==-1)sheets.open('seat',i);
      else if(s.battery<1)sheets.open('environment');
      return;
    }
    pause(false);map.recenter();
    toast('已出发 · '+state.rate+'× 仿真速度');
  }
  const context={state,sim,toast,run,step,rate,pause,view,rebase,render,map,
    open:(...args)=>sheets.open(...args),close:()=>sheets.close(),redraw:()=>sheets.redraw(),
    labDetail:(...args)=>lab.detail(...args), labAction:(...args)=>lab.handle(...args)};
  const lab=makeLab(context);
  const sheets=makeSheets(context);
  const partner=makePartner(context);
  const apps=[
    ['search','导航','nav','#38dcca','#068d90'],['vehicle','座舱','car','#719bfc','#365cc9'],
    ['climate','空调','fan','#65d2fd','#1889d8'],['music','音乐','media','#ff826f','#e44563'],
    ['phone','通话','phone','#51d994','#119f69'],['speech','语音','wave','#b58dfb','#7353d9'],['reminders','提醒','bell','#ffbf62','#de7c24']
  ];
  $('apps').innerHTML=apps.map(([action,label,ic,hi,lo])=>button(action,'',`<span>${icon(ic)}</span>${label}`,'appKey',`style="--hi:${hi};--lo:${lo}"`)).join('');
  for(const [key,label] of [['left','主驾'],['right','副驾']]){
    $(key+'Temp').innerHTML=glyph('temp',key+'-','minus',label+'降温')+
      button('climate','',`<span id="${key}Value"></span><small>${label}</small>`,'rows')+
      glyph('temp',key+'+','plus',label+'升温');
  }
  function renderHeader(s){
    const paused=state.paused;
    content('pauseTime',icon(paused?'play':'pause'));
    $('pauseTime').ariaLabel=$('pauseTime').title=(paused?'继续':'暂停')+'仿真时间';
    text('rateText',(state.review?'回放 ':'')+state.rate+'×');text('clock',sim.clock());
    $('clock').title='第 '+(Math.floor((s.now+30360000)/86400000)+1)+' 天 · '+sim.clock(s.now,true);
    content('topSound',icon(s.media.muted||!s.media.volume?'mute':'volume'));
    content('network',icon(s.network?'wifi':'offline'));
    $('network').title=s.network?'网络在线 · 点击断开':'网络离线 · 点击连接';
    $('network').classList.toggle('danger',!s.network);
    const w=document.querySelector('.weather');
    const label=s.weather+' · 室外 '+s.outside+'℃';
    if(w.title!==label){
      w.innerHTML=icon(({雨:'rain',小雨:'rain',阴:'cloud',多云:'cloud',雪:'snow'})[s.weather]||'sun')+`<span>${s.outside}°</span>`;
      w.title=label;
    }
    text('leftValue',s.climate.on?s.climate.left+'°':'关闭');
    text('rightValue',s.climate.on?s.climate.right+'°':'关闭');
    const off=s.power!=='on';
    document.querySelectorAll('#dock button').forEach(el=>el.disabled=off&&el.dataset.do!=='vehicle');
    document.querySelector('.appKey[data-do="reminders"]').toggleAttribute('data-dot',sim.visibleReminders().some(r=>r.status==='due'));
    $('topSound').disabled=off;
    $('curtain').hidden=!off||state.view!=='cockpit';
    $('app').inert=!$('curtain').hidden||$('sheet').open;
    if(!$('curtain').hidden){
      content('curtain',`<div class="sleep-brand">${document.querySelector('.brand').innerHTML}</div>
        <button class="sleeptime" data-do="clock" title="调节仿真时间">${sim.clock()}</button>
        <p class="dim">${s.power==='sleep'?'车机休眠中':'车机已关闭'} · ${esc(s.profile||'主驾空位')} · 剩余电量 ${Math.round(s.battery)}%</p>
        ${button('powerMode','on',icon('power')+(s.power==='sleep'?'唤醒车机':'启动车机'),'primary')}
        <div class="row">${button('vehicle','',icon('person')+'管理乘员')}${state.paired?button('exitPair','','结束体验'):button('view','lab',icon('flask')+'实验台')}</div>`);
    }
  }
  function renderMap(s){
    const n=s.nav,route=n.arrived?null:n.route;
    const signature=[n.rev,n.distance,s.position.x,s.position.y,n.arrived,state.point].join('/');
    if(lastMap!==signature){
      map.update({position:s.position,route,progressM:n.distance,selectedId:state.point});
      lastMap=signature;
    }
    const t=route&&City.nextTurn(route,n.distance);
    if(t){
      content('turnIcon',icon(({right:'turnRight',left:'turnLeft',straight:'straight',arrive:'flag'})[t.direction]||'straight'));
      text('turnDist',distance(t.distanceM));
      text('turnRoad',({right:'右转进入',left:'左转进入',straight:'沿',arrive:''})[t.direction]+(t.direction==='arrive'?'到达'+place(n.stops[0]||n.destination):t.road+(t.direction==='straight'?'直行':'')));
    } else {
      content('turnIcon',icon(n.arrived?'flag':'target'));text('turnDist',n.arrived?'已到达':'当前位置');
      text('turnRoad',s.location?place(s.location):s.position.road||'澜江市');
    }
    text('destination',route?place(n.destination):n.arrived?place(s.location):'想去哪里？');
    text('tripNumbers',route?`${distance(n.remaining)} · ${minutes(n.eta)} · ${sim.clock(s.now+n.eta*1000+30000)} 到达`:
      n.arrived?'本次导航已完成':'在澜江市搜索地点');
    content('driverAction',s.gear==='D'?icon('stop')+'停车':!s.profile?icon('person')+'上车':!route?icon('search')+'选地点':icon('playSolid')+(n.distance>0?'继续行驶':'开始行驶'));
    $('tripLine').style.width=percent(route&&n.total?n.distance/n.total*100:0);
    const screen=s.screen;
    $('mapPeek').hidden=!screen.items.length;
    if(screen.items.length){
      content('mapPeek',`<div class="spread"><b>中控屏 · 候选地点</b>${glyph('clearScreen','','close','收起候选地点')}</div>`+
        screen.items.map((id,i)=>button('place',id,`<span>${i+1}</span> ${esc(place(id))}${icon('right')}`,'map-option')).join(''));
    }
  }
  function renderCabin(s){
    text('gear',s.gear);text('speed',Math.round(s.speed));
    $('soc').style.width=percent(s.battery);
    text('battery',Math.round(s.battery)+'%');text('range',Math.round(s.range)+' km');
    const signature=JSON.stringify(s.seats)+s.gear+s.power;
    if(lastCar!==signature){
      car.update(s);lastCar=signature;
      content('seatLabels',s.seats.map((seat,i)=>button('seat',i,`<small>${seats[i]}</small><b>${icon(seat.person?'person':'plus')}<span>${esc(seat.person||'空位')}</span></b>`,
        'seatTag'+(seat.person?' used':'')+(seat.door||(seat.person&&!seat.belt)?' open':''),`aria-label="${seats[i]} ${esc(seat.person||'空位')}"`)).join(''));
      const count=s.seats.filter(x=>x.person).length;
      const warning=s.seats.some(x=>x.door)?'车门开启':s.seats.some(x=>x.person&&!x.belt)?'未系安全带':null;
      content('cabinStatus',icon(warning?'warn':'checkCircle')+(warning||'车门已关')+' · '+count+' 人在车');
      $('cabinStatus').classList.toggle('caution',!!warning);
    }
    const m=s.media;
    if(lastTrack!==m.index){
      content('cover',album(m.index));text('trackName',tracks[m.index].name);
      text('duration',time(m.duration));$('seek').max=m.duration;lastTrack=m.index;
    }
    text('trackArtist',s.call.status==='idle'?tracks[m.index].artist:'通话占用音频');
    content('playerToggle',icon(m.playing?'pause':'playSolid'));
    $('playerToggle').ariaLabel=m.playing?'暂停播放':'播放';
    if(!seeking){
      $('seek').value=m.position;meter($('seek'),m.position/m.duration*100);text('elapsed',time(m.position));
    }
  }
  function renderAlerts(s){
    const c=s.call,v=s.speech,active=c.status!=='idle';
    const r=sim.visibleReminders().find(r=>r.status==='due');
    let html='';
    if(s.power==='on' && !$('sheet').open && state.view==='cockpit'){
      if(active){
        const ringing=c.status==='ringing';
        html=`<div class="alert-row">${icon('phone')}<span class="rows"><b>${esc(c.name)}</b><small>${ringing?'模拟来电':'通话中 · '+time((s.now-c.startedAt)/1000)}</small></span>
          ${button('call',ringing?'reject':'end',ringing?'拒接':'挂断','warning tiny')}
          ${ringing?button('call','answer','接听','primary tiny'):''}</div>`;
      } else if(v.status==='speaking'||v.status==='paused'){
        html=`<div class="alert-row speak-only">${icon('wave')}<span class="rows"><small>澜行 · ${state.paused?'仿真暂停':v.status==='paused'?'播报暂停':v.completed+'/'+v.segments.length+' 段已完成'}</small><b id="mainCaption"></b></span>
          ${button('speech','','插话','secondary tiny')}${glyph('voice','cancel','close','停止播报')}</div>`;
      } else if(r){
        html=`<div class="alert-row reminder-only">${icon('bell')}<span class="rows"><small>${esc(r.person||'全车')}的提醒</small><b>${esc(r.text)}</b></span>
          ${button('doneReminder',r.id,'知道了','primary tiny')}</div>`;
      }
    }
    content('alerts',html);
    if($('mainCaption'))text('mainCaption',CabinUI.caption(s));
  }
  function render(){
    const s=sim.state;
    renderHeader(s);
    if(state.view==='cockpit'){renderMap(s);renderCabin(s);}else lab.update();
    sheets.update();renderAlerts(s);partner.update();
    audio.update(s,state.paused||document.hidden,state.rate);
  }
  function action(a,v,el){
    const s=sim.state;
    switch(a){
      case 'view':view(v);break;
      case 'lab-pair':partner.start();break;
      case 'exitPair':partner.stop();break;
      case 'pauseTime':pause(!state.paused);toast(state.paused?'仿真已暂停，仍可手动操作':'仿真已继续');break;
      case 'advance':step(Number(v),true);break;
      case 'zoomIn':map.zoomBy(1);break;
      case 'zoomOut':map.zoomBy(-1);break;
      case 'recenter':state.point=null;map.recenter();break;
      case 'driver':drive();break;
      case 'network':run('network',{online:!s.network},true);break;
      case 'prev':case 'next':case 'toggle':
        if(run('media',{action:a}).ok&&s.media.playing&&state.paused)toast('仿真已暂停，点击顶部播放键继续');
        break;
      default:
        if(a.startsWith('lab-'))lab.handle(a,v,el);
        else sheets.handle(a,v,el);
    }
  }
  function unlock(){
    // The browser creates its audio graph only after a local gesture.
    audio.unlock().catch(()=>{});
  }
  document.addEventListener('click',ev=>{
    const el=ev.target.closest('button[data-do]');
    if(!el||el.disabled)return;
    tick();unlock();
    action(el.dataset.do,el.dataset.val??'',el);render();
  });
  $('seek').addEventListener('input',e=>{
    seeking=true;meter(e.target,e.target.value/e.target.max*100);text('elapsed',time(+e.target.value));
  });
  $('seek').addEventListener('change',e=>{
    seeking=false;run('media',{action:'seek',position:+e.target.value});render();
  });
  $('seek').addEventListener('blur',()=>seeking=false);
  document.addEventListener('visibilitychange',()=>{timerStamp=performance.now();render();});
  window.addEventListener('pagehide',()=>audio.update(sim.state,true,state.rate));
  render();
  setInterval(()=>{if(!document.hidden){tick();render();}},100);
})();
