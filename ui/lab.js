(()=>{
  'use strict';
  const {$,esc,icon,chip,button,row,glyph,place,time,distance,download,content,text,meter}=CabinUI;
  const {cases,readSave,Timeline}=Experiments;
  const KEY='lanxing.vehicle.save.1';
  const kinds={obs:'观察',lab:'注入',call:'请求'};
  const powerLabel={on:'已启动',sleep:'休眠',off:'已关闭'};
  const duration=ms=>{
    const s=Math.floor(ms/1000);
    return (s>=86400?Math.floor(s/86400)+' 天 ':'')+[Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':');
  };
  const compact=s=>({...s,nav:{...s.nav,route:s.nav.route?{nodes:s.nav.route.points.length,distanceM:s.nav.total}:null}});
  globalThis.makeLab=ctx=>{
    const {state,sim,toast,run,pause,open,rebase}=ctx;
    const ports=createCabinPorts(sim);
    let tab='cases',filter='all',query='',signature=null,lastTools='',shown=120,focusCase=null,history=null,review=null;
    let scrubbing=false,savedLabel='',detailItem=null;
    const readLabel=()=>{
      try {const saved=localStorage.getItem(KEY);savedLabel=saved?'本机已有一份存档':'本机暂未存档';}
      catch {savedLabel='浏览器不允许本机存档，请用文件保存';}
    };
    readLabel();
    $('lab').innerHTML=`<aside class="lab-tools panel">
        <div class="lab-tabs" id="labTabs">${[['cases','场景'],['compare','对照'],['control','控制'],['files','存档']].map(([id,t])=>button('lab-tab',id,t,'lab-tab')).join('')}</div>
        <section id="labTools"></section><div class="undo-area" id="undoArea"></div>
      </aside>
      <section class="lab-events panel">
        <div class="lab-title"><div><h2>事件记录 <span id="eventCount"></span></h2><small id="labSummary"></small></div>
          <div class="lab-helpers">${button('lab-inspect','',icon('list')+'车辆状态','chip')}${button('lab-log','',icon('download')+'导出记录','chip')}</div>
        </div>
        <div class="lab-filters"><div id="filters">${[['all','全部'],['obs','当前可见'],['call','接口请求'],['lab','实验输入']].map(([a,b])=>chip('lab-filter',a,b,a==='all')).join('')}</div>
          <div class="form-row searchbox">${icon('search')}<input id="eventQuery" type="search" maxlength="80" placeholder="筛选事件" aria-label="筛选事件"></div></div>
        <p class="lab-notice" id="scopeNote"></p>
        <div id="eventFeed" class="event-feed" tabindex="0" aria-label="最新事件在前"></div>
        <div class="lab-time">
          <div class="bar-top"><b id="timeTitle">操作回放</b><span id="timeSpan"></span></div>
          <div class="time-controls">${glyph('lab-play','','play','从头回放')}<input type="range" min="0" value="0" max="0" step="1" id="timeline" aria-label="回放位置">
            ${button('lab-next','','下一步','chip')}${button('lab-tail','','回到最新','chip')}</div>
        </div>
      </section>
      <input type="file" id="importFile" accept=".json,application/json" hidden>`;
    const play=$('lab').querySelector('[data-do="lab-play"]');
    const btnNext=$('lab').querySelector('[data-do="lab-next"]');
    const btnTail=$('lab').querySelector('[data-do="lab-tail"]');
    function tools(){
      const s=sim.state;
      document.querySelectorAll('#labTabs button').forEach(el=>el.classList.toggle('selected',el.dataset.val===tab));
      const current=[tab,focusCase?.id,focusCase?.branch,history?.title,s.power,s.network,s.call.status,s.gear,s.location,s.profile,savedLabel].join('|');
      if(lastTools===current)return;
      lastTools=current;
      let html='';
      if(tab==='cases'){
        html=`<p class="note">${focusCase&&!focusCase.conditions?esc(focusCase.prompt):'选择场景，停在需要作判断的时刻。点下方回放键可重看经过。'}</p><div class="list case-list">`+
          cases.map(c=>row('lab-case',c.id,c.icon,c.title,c.short,focusCase?.id===c.id)).join('')+'</div>';
        if(focusCase&&!focusCase.conditions&&s.power==='on')html+=`<div class="row wide">${button('speech','',icon('wave')+'看对话','chip')}${button('operator','','模拟回复','chip')}</div>`;
      }else if(tab==='compare'){
        const spec=focusCase?.conditions?focusCase:null;
        html=spec?`<div class="pair-invite"><b>${spec.id} · ${esc(spec.title)}</b>
          <p class="note">${esc(spec.prompt)}</p>
          <div class="branches">${spec.conditions.map((name,i)=>chip('lab-condition',spec.id+'-'+i,(i?'乙':'甲')+' · '+name,spec.branch===i)).join('')}</div>
          ${s.power==='on'?'<div class="row wide">'+chip('speech','','看对话')+chip('operator','','模拟回复')+'</div>':''}
          ${spec.id==='11'&&s.power==='on'&&s.gear==='P'&&s.location===(spec.branch?'home':'school')?button('lab-second','','前往第二站并快进','secondary tiny'):''}</div>`:
          '<p class="note">每组只改一个条件。选组后切换甲、乙，比较同一句话需要怎样接下去。切换会重新载入该分支。</p>';
        html+='<div class="list case-list">'+Comparisons.definitions.map(c=>button('lab-condition',c.id+'-0',
          '<span class="dialog-icon">'+c.id+'</span><span class="rows"><b>'+esc(c.title)+'</b><small>'+esc(c.short)+'</small></span>'+icon('right'),
          'dialog-row'+(spec?.id===c.id?' active':''))).join('')+'</div>';
      }else if(tab==='control'){
        html=`<div class="pair-invite"><b>双人体验</b><p class="note">体验者使用座舱，实验员在单独窗口扮演澜行。操作记录留在本机。</p>${button('lab-pair','',icon('person')+'打开实验员窗口','primary tiny wide')}</div>
          <div class="detail-box stack"><div class="spread"><h3>${powerLabel[s.power]} · ${s.gear} 挡</h3><span class="pill">启动 ${s.boot}</span></div>
          <p class="note" id="controlSummary"></p><div class="row">
          ${s.power==='on'?chip('powerMode','sleep','休眠'):chip('powerMode','on',s.power==='off'?'启动车机':'唤醒')}
          ${s.power!=='off'?chip('powerMode','off','关机')+button('lab-cut','','突然断电','warning tiny'):''}
          ${s.gear==='D'?chip('lab-park','','停车'):''}</div></div>
          <div class="list">${row('environment','','sun','环境与电量',s.network?'网络在线':'网络已断开')}${row('vehicle','','car','乘员与车门',s.profile?'主驾 · '+s.profile:'主驾空位')}
            ${s.power==='on'?row('phone','','phone',s.call.status==='idle'?'模拟来电':'管理通话','观察媒体和播报被打断')+row('speech','','mic','乘员发言','插话、识别中间结果、定稿')+row('operator','','wave','模拟澜行的回复','手动指定播报与屏显内容'):''}
            ${row('clock','','clock','控制时间','暂停、调速与快进')}</div>`;
      }else{
        html=`<div class="detail-box stack"><b>本机存档</b><p class="note">${savedLabel}。刷新会重新开始，保存后可从这里恢复。</p><div class="row wide">${button('lab-save','','保存进度','primary tiny')}${button('lab-load','','读取进度','secondary tiny')}</div></div>
          <div class="list">${row('lab-export','','download','下载完整存档','包含所有账号、操作和实验事件')}
          ${row('lab-import','','upload','导入存档','选择本模拟器导出的 JSON 文件')}
          ${row('lab-reset','','reset','恢复初始车辆','回到云栖里，主驾为林川')}</div>
          <p class="note">完整存档和全部事件可能包含私人发言。只分享虚构的数据。导入时按操作顺序重新建车，核对车辆状态。</p>`;
      }
      content('labTools',html);
      content('undoArea',history?button('lab-undo','',icon('reset')+'撤回'+esc(history.title),'secondary tiny wide'):'');
      $('undoArea').hidden=!history;
    }
    function rows(){
      let list=filter==='obs'?ports.observe().events:filter==='all'?sim.events:sim.events.filter(e=>e.kind===filter);
      if(query)list=list.filter(e=>(e.message+' '+e.name+' '+e.id+' '+(e.ref||'')).toLowerCase().includes(query));
      return list;
    }
    function feed(){
      const sig=[sim.events.at(-1)?.id,sim.events.length,sim.droppedEvents,filter,query,shown,sim.state.power,sim.state.profile].join('/');
      if(signature===sig)return;
      signature=sig;
      const events=rows(),list=$('eventFeed'),old=list.scrollTop,prevHeight=list.scrollHeight;
      text('eventCount',events.length+' 条');
      text('scopeNote',(filter==='obs'?'仅当前账号可见的公共和个人观察，按收到时间排列。':'实验者视图包含跨账号数据，按收到时间倒序。')+(sim.droppedEvents?' 已裁剪最早 '+sim.droppedEvents+' 条。':''));
      const html=events.slice(-shown).reverse().map(e=>button('lab-event',e.id,`<time>${sim.clock(e.seen,true)}<small>.${String(e.seen%1000).padStart(3,'0')}</small></time>
        <span class="kind ${esc(e.kind)}">${kinds[e.kind]}</span><span class="rows"><b>${esc(e.message)}</b><small>${esc(e.name)} · ${esc(e.id)}${e.ref?' ↩ '+esc(e.ref):''}</small></span>${icon('right')}`,'log-row')).join('');
      list.innerHTML=html+(events.length>shown?button('lab-more','','再显示 120 条','chip wide'):'')||`<div class="empty">${icon('list')}<b>没有符合条件的事件</b><small>${sim.state.power!=='on'&&filter==='obs'?'唤醒车机后才能接收观察。':'试试其他类别或关键词。'}</small></div>`;
      if(old>3)list.scrollTop=old+Math.max(0,list.scrollHeight-prevHeight);
    }
    function showTime(t,end){text('timeSpan',duration(t)+' / '+duration(end));meter($('timeline'),end?t/end*100:0);}
    function update(){
      tools();feed();
      const s=sim.state;
      text('labSummary',`第 ${1+Math.floor((s.now+30360000)/86400000)} 天 · ${sim.clock(s.now,true)} · ${s.profile||'主驾空位'} · ${powerLabel[s.power]} · ${s.gear} 挡`);
      text('controlSummary',`${s.location?place(s.location):s.position.road} · ${distance(s.odometer)} · 剩余 ${Math.round(s.battery)}%`);
      text('timeTitle',review?(state.paused?'回放暂停 · 操作车辆可从这里继续':'回放中 · '+state.rate+'×'):`操作回放 · ${sim.actions.length} 次操作`);
      if(!scrubbing){
        const end=review?review.until:s.now;
        $('timeline').max=end;$('timeline').value=s.now;showTime(s.now,end);
      }
      const label=review?state.paused?'继续回放':'暂停回放':'从头回放';
      if(play.title!==label){play.ariaLabel=play.title=label;play.innerHTML=icon(review&&!state.paused?'pause':'play');}
      btnNext.disabled=!review&&!sim.actions.length;
      btnTail.disabled=!review;play.disabled=!review&&!s.now;
    }
    function activate(){
      signature=lastTools=null;
      if(state.view==='lab')update();
    }
    function checkpoint(title){
      history={title,actions:review?review.actions:sim.actions.slice(),now:review?review.until:sim.state.now,focusCase};
    }
    function stopReview(){
      if(!review)return;
      checkpoint('回放分支');
      review=null;state.review=false;focusCase=null;signature=lastTools=null;
      pause(true);toast('从此刻继续实验，原记录可在实验台撤回');
    }
    function loadScript(actions,until){
      sim.replay(actions,until);review=null;state.review=false;
      rebase();$('eventFeed').scrollTop=0;
    }
    function seek(t){
      pause(true);
      if(!review)review=new Timeline(sim,sim.actions,sim.state.now);
      review.seek(t);state.review=true;
      if(sim.state.now===review.until){review=null;state.review=false;}
      rebase();
    }
    function forward(ms,next=false){
      if(!review)return false;
      if(next)review.next();else review.forward(ms);
      if(sim.state.now>=review.until){
        review=null;state.review=false;pause(true);
        toast('已回放至最新时刻');
      }
      return true;
    }
    function detail(){
      const e=detailItem;
      if(!e)return ['车辆状态',`<p class="note">实验者读取的静态快照，包含所有乘员数据。路线坐标已简写，完整数据见存档。</p>
        <pre>${esc(JSON.stringify(compact(sim.state),null,2))}</pre>`];
      return ['事件详情',`<div class="detail-box stack"><b>${esc(e.message)}</b>
        <p class="note">${esc(e.name)} · ${esc(e.id)}${e.ref?' · 来源 '+esc(e.ref):''}</p>
        <p class="note">记录时刻 +${e.at} ms<br>收到时刻 +${e.seen} ms<br>第 ${e.boot} 次启动</p></div><pre>${esc(JSON.stringify(e.data,null,2))}</pre>`];
    }
    function plainSave(){
      const saved=sim.snapshot();delete saved.events;delete saved.dropped;
      return JSON.stringify(saved);
    }
    function load(data,title){
      const check=readSave(data);
      checkpoint(title);focusCase=null;loadScript(check.actions,check.state.now);
      toast('存档已恢复 · 仿真暂停中');
    }
    function handle(a,v){
      switch(a){
        case 'lab-tab':tab=v;break;
        case 'lab-filter':
          filter=v;shown=120;$('eventFeed').scrollTop=0;
          document.querySelectorAll('#filters button').forEach(b=>b.classList.toggle('active',b.dataset.val===v));break;
        case 'lab-more':shown+=120;signature=null;$('eventFeed').scrollTop=0;break;
        case 'lab-event':detailItem=sim.events.find(e=>e.id===v);if(detailItem)open('detail');break;
        case 'lab-inspect':detailItem=null;open('detail');break;
        case 'lab-condition':{
          const [key,b]=v.split('-'),c=Comparisons.build(key,Number(b));
          checkpoint('条件切换');focusCase=c;query='';$('eventQuery').value='';handle('lab-filter','all');
          loadScript(c.actions,c.duration);toast('已载入 '+key+' '+(c.branch?'乙':'甲')+' · '+c.conditions[c.branch]);break;
        }
        case 'lab-second':{
          const dest=focusCase.branch?'school':'home';
          if(run('navigate',{id:dest,origin:'touch'}).ok&&run('drive').ok){
            const after=new VehicleSim().replay(sim.actions,sim.state.now+3600000);
            const arrive=after.events.find(e=>e.name==='nav.route.arrived'&&e.seen>sim.state.now&&e.data.place===dest);
            ctx.step(arrive?arrive.seen-sim.state.now:3600000);
          }
          break;
        }
        case 'lab-case':{
          const c=cases.find(i=>i.id===v);
          checkpoint('场景切换');focusCase=c;query='';$('eventQuery').value='';handle('lab-filter','all');
          loadScript(c.actions,c.duration);toast('场景已就绪 · 已暂停在关键时刻');break;
        }
        case 'lab-undo':{
          if(!history)break;
          const h=history;history=null;focusCase=h.focusCase;loadScript(h.actions,h.now);toast('已恢复切换前的进度');break;
        }
        case 'lab-park':run('park',{},true);break;
        case 'lab-cut':run('power',{mode:'cut'},true);break;
        case 'lab-play':
          if(review)pause(!state.paused);
          else if(sim.state.now){seek(0);pause(false);}
          break;
        case 'lab-next':
          if(!review)seek(0);
          pause(true);forward(0,true);break;
        case 'lab-tail':if(review)seek(review.until);break;
        case 'lab-log':{
          const events=rows();
          if(!events.length){toast('当前筛选下没有事件',true);break;}
          download('澜行-事件-'+filter+'-'+sim.state.now+'.jsonl',events.map(e=>JSON.stringify(e)).join('\n')+'\n','application/x-ndjson');
          toast('导出当前筛选的 '+events.length+' 条事件');break;
        }
        case 'lab-save':
          try{
            localStorage.setItem(KEY,plainSave());readLabel();toast('已保存至当前浏览器');
          }catch{toast('浏览器未能保存，请改用“下载完整存档”',true);}
          break;
        case 'lab-load':
          try{const entry=localStorage.getItem(KEY);if(!entry){toast('没有找到本机存档',true);break;}load(JSON.parse(entry),'读取进度');}
          catch{toast('无法读取本机存档，当前进度未改变',true);}
          break;
        case 'lab-reset':checkpoint('重置');focusCase=null;loadScript([],0);break;
        case 'lab-export':download('澜行-完整存档-'+sim.state.now+'.json',JSON.stringify(sim.snapshot()));break;
        case 'lab-import':$('importFile').click();break;
      }
    }
    $('eventQuery').addEventListener('input',ev=>{
      query=ev.target.value.trim().toLowerCase();shown=120;$('eventFeed').scrollTop=0;feed();
    });
    $('timeline').addEventListener('input',e=>{
      scrubbing=true;pause(true);showTime(+e.target.value,+e.target.max);
    });
    $('timeline').addEventListener('change',e=>{
      scrubbing=false;seek(+e.target.value);ctx.render();
    });
    $('timeline').addEventListener('blur',()=>{scrubbing=false;});
    $('importFile').addEventListener('change',async ev=>{
      const file=ev.target.files?.[0];if(!file)return;
      ev.target.value='';
      if(file.size>32*1024*1024)return toast('存档超过 32 MB，无法导入',true);
      try{load(JSON.parse(await file.text()),'导入存档');ctx.render();}
      catch(err){toast('存档校验失败，当前进度未改变',true);}
    });
    return {handle,update,activate,detail,stopReview,forward};
  };
})();
