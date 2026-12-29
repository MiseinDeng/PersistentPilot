(()=>{
  'use strict';
  const {$,esc,icon,button,chip,glyph,row,seats,time,tracks,album,distance,content,text,meter}=CabinUI;
  globalThis.vehiclePages=ctx=>{
    const {sim,state,run,pause,rate,redraw,close,open,toast}=ctx;
    const tempDial = (side,label,current,actual)=>`<div class="detail-box"><span class="dim">${label}</span>
      <div class="climate-dial">${glyph('temp',side+'-','minus',label+'调低 0.5 度')}<b>${current}°</b>${glyph('temp',side+'+','plus',label+'调高 0.5 度')}</div>
      <span class="dim" id="actual${side}">舱温 ${actual.toFixed(1)}°</span></div>`;
    const musicVolume = m=>`<div class="detail-box stack"><div class="spread"><b>媒体音量</b><span class="pill" id="volumeLabel">${m.muted?'静音':m.volume+'%'}</span></div>
      <div class="form-row">${glyph('mute','',m.muted?'mute':'volume',m.muted?'取消静音':'静音')}
      <input id="volumeSlider" type="range" min="0" max="100" value="${m.volume}" style="--stop:${m.volume}%" aria-label="媒体音量"></div></div>`;
    const pages={
      vehicle(){
        const s=sim.state;
        return ['车辆与乘员',`<div class="detail-box spread"><div class="rows"><b>${s.gear==='P'?'已停车':'行驶中'}</b><small id="odo">已行驶 ${distance(s.odometer)}</small></div>
          ${button('environment','',icon('charge')+Math.round(s.battery)+'% · '+s.range+' km','chip')}</div>
          <div class="list">${s.seats.map((x,i)=>row('seat',i,x.person?'person':'plus',seats[i]+' · '+(x.person||'空位'),
            (x.door?'车门开启':'车门关闭')+(x.person?(x.belt?' · 已系安全带':' · 未系安全带'):' · 选择乘员'))).join('')}</div>
          <div class="row wide">${button('power','',icon('power')+'电源')}${button('environment','',icon('sun')+'模拟环境')}</div>`];
      },
      seat(page){
        const s=sim.state,i=Number(page.val),seat=s.seats[i],driving=s.gear==='D';
        const here=seat.person;
        return [seats[i]+'座位',`<div class="detail-box stack">
          <div class="spread"><h3>${esc(here||'空位')}</h3><span class="pill">${seat.door?'车门开启':'车门关闭'}${here?(seat.belt?' · 已系带':' · 未系带'):''}</span></div>
          <div class="row">${chip('door',i,seat.door?'关闭车门':'打开车门',seat.door,driving)}
          ${here?chip('belt',i,seat.belt?'解开安全带':'系好安全带',!seat.belt,driving):''}</div></div>
          ${driving?'<p class="note">请先停车，再让乘员上下车或换座。</p>':
            `<b>${here?'切换乘员':'选择乘员上车'}</b><div class="row">${s.people.map(person=>{
              const position=s.seats.findIndex(x=>x.person===person);
              return chip('person',person,person+(position!==-1&&position!==i?' · '+seats[position]:''),here===person);
            }).join('')}</div>
            <form class="form-row" id="newPerson"><input name="person" required autocomplete="off" placeholder="输入新乘员的名字" maxlength="32" aria-label="新乘员姓名"><button class="secondary" type="submit">上车</button></form>
            <p class="note">入座时自动系好安全带。选择车内已有的乘员可交换座位。${i===0?'切换主驾会清除当前路线和媒体进度，个人提醒跟随主驾。':''}</p>
            ${here?button('leave',i,esc(here)+' 下车','warning'):''}`}`];
      },
      climate(){
        const c=sim.state.climate;
        return ['空调',`<div class="spread"><b>${c.on?'空调运行中':'空调已关闭'}</b><div class="row">${chip('sync','','双区同步',c.sync)}${button('ac','',icon('power')+(c.on?'关闭':'开启'),c.on?'chip active':'chip')}</div></div>
          <div class="dual">${tempDial('left','主驾',c.left,c.actualLeft)}${tempDial('right','副驾',c.right,c.actualRight)}</div>
          <div class="detail-box stack"><div class="spread"><b>风量</b><span class="pill">${c.fan} 挡</span></div><div class="fan-row">${[1,2,3,4,5,6,7].map(n=>chip('fan',n,n,n===c.fan)).join('')}</div></div>
          <div class="note">舱温会随室外温度和空调设定逐渐变化，可快进观察。</div>${button('advance','60000',icon('fast')+'快进 1 分钟')}`];
      },
      power(){
        const s=sim.state,on=s.power==='on',sleep=s.power==='sleep';
        return ['电源管理',`<div class="detail-box spread"><h3>${on?'车机运行中':sleep?'已休眠':'电源已关闭'}</h3><span class="pill">第 ${s.boot} 次启动</span></div>
          ${s.gear==='D'?'<p class="note">请先停车，再休眠或关闭电源。</p>':''}
          <div class="list">${on?row('powerMode','sleep','moon','进入休眠','暂停当前播放，唤醒后继续使用车机'):row('powerMode','on','power',sleep?'唤醒车机':'启动车机',sleep?'恢复本次使用':'重新启动本地服务')}
          ${on||sleep?row('powerMode','off','power','关闭电源','保留同一主驾的路线与温度设定'):''}
          ${row('vehicle','','person','上下车与换人','即使车机关机也可以更换乘员')}</div>`];
      },
      clock(){
        const s=sim.state;
        return ['仿真时间',`<div class="detail-box spread"><div class="rows"><b id="preciseTime">${sim.clock(s.now,true)}</b><small id="dayIndex"></small></div>
          ${button('clockToggle','',icon(state.paused?'play':'pause')+(state.paused?'继续仿真':'暂停仿真'),'secondary tiny')}</div>
          <b>时间倍率</b><div class="row wide">${[1,5,15,60].map(n=>chip('rate',n,n+'×',state.rate===n)).join('')}</div>
          <b>快进</b><div class="row">${[[1,'1 秒'],[10,'10 秒'],[60,'1 分钟'],[300,'5 分钟'],[900,'15 分钟'],[3600,'1 小时'],[28800,'8 小时'],[86400,'1 天']].map(([n,t])=>chip('advance',n*1000,'+'+t)).join('')}</div>
          <p class="note">车辆、来电和提醒共用这只时钟。仿真暂停时仍可快进。切到其他标签页时，时间自动停走。</p>`];
      },
      environment(){
        const s=sim.state;
        return ['模拟环境',`<div class="spread"><b>网络</b>${button('envNet','',icon(s.network?'wifi':'offline')+(s.network?'在线 · 断开':'离线 · 连接'),'chip'+(s.network?' active':''))}</div>
          <p class="note">断网会影响绕行估时。地图、音乐和车内控制可离线使用。</p>
          <b>天气</b><div class="row wide">${['晴','多云','雨','雪'].map(t=>chip('weather',t,t,s.weather===t)).join('')}</div>
          <label>室外温度 <b id="outsideLabel">${s.outside}℃</b><input id="outsideSlider" type="range" min="-30" max="50" value="${s.outside}" style="--stop:${(s.outside+30)/.8}%" aria-label="室外温度"></label>
          <label>模拟电量 <b id="chargeLabel">${Math.round(s.battery)}%</b><input id="chargeSlider" type="range" min="0" max="100" value="${s.battery}" style="--stop:${s.battery}%" ${s.gear==='D'?'disabled':''} aria-label="模拟电量"></label>
          <p class="note">停车时可调整电量，低电量行驶至耗尽会自动停车。所有变化仅影响模拟车辆。</p>`];
      },
      music(){
        const m=sim.state.media;
        return ['澜行电台',`<div id="musicList" class="list"></div>`+musicVolume(m)+`<p class="note">5 首离线合成曲。以 1× 速度试听，来电时音乐自动暂停。</p>`];
      },
      volume(){return ['音量',musicVolume(sim.state.media)+row('music','','media','澜行电台','选曲和播放')];},
      phone(){
        const c=sim.state.call;
        return ['通话',c.status!=='idle'?
          `<div class="detail-box stack"><h3>${esc(c.name)}</h3><p id="callTime" class="dim"></p></div>
          <div class="row wide">${c.status==='ringing'?button('call','answer','接听','primary')+button('call','reject','拒接','warning'):button('call','end','挂断','warning')}</div>`:
          `<div class="detail-box stack"><b>模拟一个来电</b><p class="note">不会拨打真实电话。来电时音乐暂停，语音播报中断，30 秒无人接听会自动结束。</p></div>
          <div class="list">${['周予','方晓','配送员'].map(name=>row('incoming',name,'phone',name,'模拟来电')).join('')}</div>
          <form id="newCall" class="form-row"><input aria-label="来电人" name="name" placeholder="输入来电人" maxlength="40" required><button class="secondary" type="submit">发起来电</button></form>`];
      }
    };
    function update(page){
      const s=sim.state;
      if(page.key==='vehicle')text('odo','已行驶 '+distance(s.odometer));
      if(page.key==='climate'){
        text('actualleft','舱温 '+s.climate.actualLeft.toFixed(1)+'°');
        text('actualright','舱温 '+s.climate.actualRight.toFixed(1)+'°');
      }
      if(page.key==='clock'){
        text('preciseTime',sim.clock(s.now,true));text('dayIndex','第 '+(1+Math.floor((s.now+30360000)/86400000))+' 天 · '+(state.paused?'已暂停':state.rate+'×'));
      }
      if(page.key==='phone'){
        if(page.call!==s.call.status){redraw();return;}
        if($('callTime'))text('callTime',s.call.status==='ringing'?'来电中…':'通话中 · '+time((s.now-s.call.startedAt)/1000));
      }
      if(page.key==='music'){
        const m=s.media;
        if(page.track!==m.index+'-'+m.playing){
          page.track=m.index+'-'+m.playing;
          content('musicList',tracks.map((t,i)=>button('song',i,`<span class="cover-list">${album(i)}</span><span class="rows">
            <b>${t.name}</b><small>${t.artist} · ${time(sim.config.tracks[i])}</small></span>${icon(m.index===i&&m.playing?'pause':'playSolid')}`,'dialog-row'+(m.index===i?' active':''))).join(''));
        }
      }
    }
    function slide(target,apply=false){
      const key=target.id,n=+target.value;
      if(key==='volumeSlider'){
        meter(target,n);text('volumeLabel',n+'%');
        if(apply){run('media',{action:'volume',volume:n});redraw();}
      }else if(key==='outsideSlider'){
        meter(target,(n+30)/.8);text('outsideLabel',n+'℃');
        if(apply)run('weather',{outside:n});
      }else if(key==='chargeSlider'){
        meter(target,n);text('chargeLabel',n+'%');
        if(apply)run('charge',{percent:n});
      }
    }
    function handle(action,val,page){
      const s=sim.state,c=s.climate;
      switch(action){
        case 'person':case 'leave': {
          const i=+page.val;
          if(run('occupant',{seat:i,person:action==='leave'?null:val},true).ok){
            state.point=null;
            if(page.previous==='vehicle')ctx.back();else close();
          }
          return true;
        }
        case 'door':run('door',{seat:+val,open:!s.seats[val].door});break;
        case 'belt':run('belt',{seat:+val,fastened:!s.seats[val].belt});break;
        case 'temp':{
          const side=val.slice(0,-1);
          run('climate',{[side]:c[side]+(val.endsWith('+')?.5:-.5)});break;
        }
        case 'sync':run('climate',{sync:!c.sync});break;
        case 'ac':run('climate',{on:!c.on});break;
        case 'fan':run('climate',{fan:+val});break;
        case 'powerMode':if(run('power',{mode:val},true).ok)close();return true;
        case 'rate':rate(+val);break;
        case 'clockToggle':pause(!state.paused);break;
        case 'envNet':run('network',{online:!s.network},true);break;
        case 'weather':run('weather',{weather:val});break;
        case 'mute':run('media',s.media.muted&&s.media.volume===0?{action:'volume',volume:30}:{action:'mute'});break;
        case 'song':
          if(run('media',s.media.index===+val?{action:'toggle'}:{action:'select',index:+val}).ok&&state.paused&&s.media.playing)toast('仿真已暂停，继续后可听到音乐');
          return true;
        case 'incoming':if(run('call',{action:'incoming',name:val}).ok){close();ctx.view('cockpit');}return true;
        case 'call':if(run('call',{action:val}).ok&&page?.key!=='speech')close();return true;
        default:return false;
      }
      if(page)redraw();
      return true;
    }
    return {pages,handle,update,slide};
  };
})();
