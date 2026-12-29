(()=>{
  'use strict';
  const {$,esc,icon,button,seats,restaurants,restaurantSpeech,place,setOptions,chip}=CabinUI;
  // A same-process, user-opened window. Both panels operate on one virtual clock.
  globalThis.makePartner=ctx=>{
    const {sim,state,run,toast,render}=ctx;
    let partner=null,doc=null,last='',profile=null,oldRate=1,oldPaused=false;
    const field=id=>doc.getElementById(id);
    const markup=()=>`<main class="console-wrap">
      <header><div class="spread"><h2>实验员窗口</h2>${button('finish','','结束体验','chip')}</div>
        <p class="note">你在扮演澜行。主窗口供体验者使用，两个窗口共享一辆模拟车。</p></header>
      <div class="console-status spread"><span id="pairCar"></span><b id="pairClock"></b></div>
      <section class="conversation" id="pairTurns" role="log" aria-label="最近的交流"></section>
      <div class="note" id="pairState"></div>
      <form class="stack" id="replyForm">
        <label for="reply">以澜行的身份回应</label>
        <textarea id="reply" name="reply" required rows="3" maxlength="4096" placeholder="每行一句，按 Ctrl + Enter 发送"></textarea>
        <div class="spread"><select id="duration" aria-label="每句时长">${setOptions([[2000,'每句 2 秒'],[1000,'每句 1 秒'],[3500,'每句 3.5 秒'],[5000,'每句 5 秒']])}</select>
          <button type="submit" class="primary" id="send">${icon('wave')}发出回应</button></div>
      </form>
      <div class="note" role="status" id="pairNote">发送后，体验者会在座舱里看到分段字幕。</div>
      <section class="pair-control stack">
        <div class="row">${chip('preset','','试播三家餐厅')}${chip('call','','周予来电')}${chip('stop','','停止播报')}${chip('clear','','收起选项')}</div>
        <div class="form-row"><select id="destination" aria-label="选择地点">${setOptions(City.places.map(p=>[p.id,p.name]))}</select>
          ${button('route','','设为目的地','secondary tiny')}</div>
        <form id="promise" class="form-row"><input id="reminder" placeholder="到达目的地时提醒主驾…" maxlength="160" aria-label="到达提醒" required>
          <button class="secondary tiny" type="submit">添加提醒</button></form>
      </section>
      <p class="note">这里显示当前主驾可见的交互。来电可以打断播报。换人后，请以新主驾可见的信息为准。</p>
    </main>`;
    function live(){
      try{return !!(partner&&!partner.closed&&partner.document===doc&&doc?.body);}
      catch{return false;}
    }
    function status(message,err=false){
      if(!live())return;
      field('pairNote').textContent=message;field('pairNote').classList.toggle('danger',err);
    }
    function inject(type,p){
      const r=run(type,p,false,true);
      status(r.message,!r.ok);return r.ok;
    }
    function speak(segments,delay){
      if(!segments.length||segments.length>100||segments.some(x=>x.length>512)){
        status('请输入 1 至 100 句，每句不超过 512 字。',true);return false;
      }
      const ok=inject('speak',{segments,segmentMs:delay});
      if(ok)status('已送到座舱，等待分段播完。');
      return ok;
    }
    function actions(event){
      const key=event.target.closest('button[data-do]')?.dataset.do;
      if(!key||!live())return;
      switch(key){
        case 'finish':stop();break;
        case 'preset':
          if(sim.state.call.status!=='idle')return status('请等通话结束后再试。',true);
          if(inject('present',{items:restaurants}))speak(restaurantSpeech,+field('duration').value);
          break;
        case 'stop':inject('speech',{action:'cancel'});break;
        case 'call':inject('call',{action:'incoming',name:'周予'});break;
        case 'route':inject('navigate',{id:field('destination').value,origin:'partner'});break;
        case 'clear':inject('present',{items:[]});break;
      }
      render();
    }
    function start(){
      if(live()){partner.focus();return;}
      if(state.review){toast('请先回到最新时刻再开始双人体验',true);return;}
      const w=window.open('','_blank','popup=yes,width=518,height=820,resizable=yes,scrollbars=yes');
      if(!w){toast('浏览器拦截了实验员窗口，请允许本页弹窗后重试',true);return;}
      partner=w;doc=w.document;
      doc.documentElement.lang='zh-CN';doc.title='澜行 · 实验员窗口';
      for(const source of document.querySelectorAll('style,link[rel="stylesheet"]')){
        const el=source.cloneNode(true);
        if(source.href)el.href=source.href;
        doc.head.append(el);
      }
      doc.body.className='console-body';doc.body.innerHTML=markup();
      doc.addEventListener('click',actions);
      field('replyForm').addEventListener('submit',e=>{
        e.preventDefault();const input=field('reply');
        const segments=input.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
        if(speak(segments,+field('duration').value))input.value='';
        render();
      });
      field('reply').addEventListener('keydown',e=>{
        if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){
          e.preventDefault();field('replyForm').requestSubmit();
        }
      });
      field('promise').addEventListener('submit',e=>{
        e.preventDefault();
        const n=sim.state.nav;
        if(!n.route||n.arrived)return status('请先选择尚未到达的目的地。',true);
        if(inject('remind',{text:field('reminder').value,place:n.destination})){
          field('reminder').value='';status('已为当前主驾创建到达'+place(n.destination)+'的提醒。');
        }
        render();
      });
      last='';profile=sim.state.profile;
      oldRate=state.rate;oldPaused=state.paused;state.paired=true;
      ctx.rate(1);ctx.pause(false);
      document.body.classList.add('participant');$('paired').hidden=false;
      ctx.close();ctx.view('cockpit');
      if(sim.state.power==='on')ctx.open('speech');
      field('reply').focus();update();
    }
    function stop(){
      if(!state.paired)return;
      if(live())partner.close();
      partner=doc=null;state.paired=false;last='';
      document.body.classList.remove('participant');$('paired').hidden=true;
      ctx.rate(oldRate);ctx.pause(oldPaused);
      ctx.close();toast('双人体验已结束，操作留在实验台');
    }
    function update(){
      if(!state.paired)return;
      if(!live()){stop();return;}
      const s=sim.state,v=s.speech;
      field('pairClock').textContent=sim.clock(s.now,true);
      if(s.profile!==profile){
        field('reply').value=field('reminder').value='';profile=s.profile;
        field('destination').selectedIndex=0;
        status('主驾已变更，上一位主驾的对话和草稿已收起。');
      }
      const key=[s.profile,s.power,s.boot,s.gear,sim.events.at(-1)?.id,s.call.status,v.status,v.completed].join('|');
      if(last===key)return;last=key;
      const on=s.power==='on',calling=s.call.status!=='idle';
      field('pairCar').textContent=on?[s.profile||'主驾空位',s.gear+' 挡',s.nav.destination?place(s.nav.destination):'未设路线'].join(' · '):'车机未启动';
      field('pairState').textContent=!on?'等待体验者启动车机':calling?(s.call.status==='ringing'?'来电中':'正在通话'):v.status==='speaking'?
        `正在播报 · 已完成 ${v.completed}/${v.segments.length} 句`:v.status==='interrupted'?'播报中断 · 已完成 '+v.completed+' 句':'可以回应';
      doc.querySelectorAll('form button,section.pair-control button').forEach(el=>el.disabled=!on);
      field('send').disabled=!on||calling;
      const log=field('pairTurns');
      const end=log.scrollHeight-log.clientHeight-log.scrollTop<36;
      const turns=interactionHistory(sim.visibleEvents()).slice(-50);
      log.innerHTML=turns.map(t=>{
        const speaker=t.kind==='person'?seats[t.seat]||'未知音区':t.kind==='cabin'?'澜行':'';
        return `<div class="pair-turn ${t.kind}"><small>${sim.clock(t.at,true)} ${speaker}</small><span>${esc(t.text)}</span></div>`;
      }).join('')||'<p class="note">暂无可见的交互</p>';
      if(end)log.scrollTop=log.scrollHeight;
    }
    window.addEventListener('pagehide',()=>{if(live())partner.close();});
    return {start,update,stop};
  };
})();
