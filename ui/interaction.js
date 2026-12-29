(()=>{
  'use strict';
  const {$,esc,icon,seats,place,button,chip,glyph,text,content,setOptions,restaurants,restaurantSpeech}=CabinUI;
  globalThis.interactionPages=ctx=>{
    const {sim,state,redraw,run,toast,close}=ctx;
    function history(){
      const turns=interactionHistory(sim.visibleEvents()).slice(-100);
      if(!turns.length)return '<div class="empty"><span class="voice-disc">'+icon('wave')+'</span><b>跟澜行说句话</b><small>'+(state.paired?'在下方输入你想说的话。':'用文字模拟发言，或试播一组餐厅选项。')+'</small></div>';
      return turns.map(t=>{
        if(t.kind!=='cabin'&&t.kind!=='person')return `<div class="aside-turn">${esc(t.text)} · ${sim.clock(t.at,true)}</div>`;
        const who=t.kind==='cabin'?'澜行':seats[t.seat]||'未知音区';
        return `<article class="turn-${t.kind}"><small>${who} · ${sim.clock(t.at,true)}</small><p>${esc(t.text)}</p></article>`;
      }).join('');
    }
    function speech(){
      const s=sim.state;
      return ['与澜行交流',`<div id="callNotice" hidden></div>
        <div class="conversation" id="dialogHistory" role="log" aria-label="交互记录"></div>
        <div id="dialogOptions" class="row" hidden></div>
        <div id="speakingNow" hidden></div>
        <form class="stack" id="utterance">
          <div class="spread"><select name="seat" aria-label="发言位置">${setOptions(s.seats.map((v,i)=>[i,seats[i]+(v.person?' · '+v.person:'')]).concat([['unknown','未知音区']]))}</select>
            <label class="switch" ${state.paired?'hidden':''}><input name="interrupt" type="checkbox" checked>插话时打断</label></div>
          <div class="form-row"><input name="words" placeholder="${state.paired?'跟澜行说…':'例如，就刚才那家'}" aria-label="模拟发言" maxlength="2048" required autocomplete="off"><button type="submit" class="primary">说完</button></div>
          <div class="row" ${state.paired?'hidden':''}>${chip('partial','','识别到一半')}${chip('demoSpeech','','试播三家餐厅')}${chip('phone','','模拟来电')}</div>
        </form>
        <div class="note">${state.paired?'双人体验中，澜行由实验员扮演。':'文字模拟收音和分段播报，尚未接入智能体。这里只记录最近的交互，实验台可手动模拟澜行的回复。'}</div>`];
    }
    function operator(){
      return ['模拟澜行的回复',`<p class="note">在实验中扮演同一个交流对象。每行作为一段播报，界面按仿真时间显示字幕。乘员可以随时打断。</p>
        <form id="operatorForm" class="stack">
        <label>播报内容<textarea name="segments" rows="4" maxlength="4096" placeholder="每行一句" required>${restaurantSpeech.join('\n')}</textarea></label>
        <label>每段时长<select name="duration">${setOptions([[2400,'2.4 秒'],[1000,'1 秒'],[5000,'5 秒'],[10000,'10 秒']])}</select></label>
        <label class="switch"><input type="checkbox" name="show">同时在中控屏显示三家餐厅</label>
        <button class="primary" type="submit">${icon('wave')}开始模拟播报</button></form>
        <div class="row wide">${chip('showScreen','','仅显示三家餐厅')}${chip('clearScreen','','清空选项')}</div>
        <div id="speakingNow" hidden></div>`];
    }
    function reminders(){
      const s=sim.state;
      const choices=[['60000','1 分钟后'],['300000','5 分钟后'],['1800000','30 分钟后'],['3600000','1 小时后'],['86400000','明天此刻'],...(s.profile?[['board','明天本人第一次上车']]:[]),['custom','自定义分钟数'],['at','到达指定地点时']];
      const locations=[...City.places].sort((a,b)=>Number(b.id===s.nav.destination)-Number(a.id===s.nav.destination));
      return ['提醒',`<div class="list" id="pendingReminders"></div>
        <form id="newReminder" class="stack">
          <label>提醒内容<input name="words" maxlength="512" required placeholder="下车记得带伞" autocomplete="off"></label>
          <div class="form-row"><select name="when" id="when" aria-label="提醒条件">${setOptions(choices)}</select>
          <select name="forWhom" aria-label="提醒对象">${setOptions([...(s.profile?[['driver',s.profile+' · 个人']]:[]),['shared','全车共享']])}</select></div>
          <label id="customTime" hidden>多少分钟后<input type="number" name="minutes" min="1" max="525600" value="10" step="1"></label>
          <label id="whenPlace" hidden>到达地点<select name="place">${setOptions(locations.map(p=>[p.id,p.name]))}</select></label>
          <button type="submit" class="primary">${icon('bell')}添加提醒</button></form>
        <p class="note">个人提醒仅在对应主驾使用车辆时出现。到过提醒时间后重新上车，未处理的提醒会再次出现。</p>`];
    }
    function update(page){
      const s=sim.state,v=s.speech;
      if(page.key==='reminders'){
        const reminders=sim.visibleReminders().filter(r=>r.status==='pending'||r.status==='due');
        content('pendingReminders',reminders.map(r=>{
          const due=r.status==='due', when=r.onBoardDay?'第 '+r.onBoardDay+' 天本人第一次上车':r.place?'到达'+place(r.place):'第 '+(Math.floor((r.due+30360000)/86400000)+1)+' 天 '+sim.clock(r.due,true);
          return `<div class="dialog-row reminder-line"><span class="dialog-icon">${icon('bell')}</span><span class="rows"><b>${esc(r.text)}</b>
            <small>${esc(r.person||'全车')} · ${due?'已到提醒时间':esc(when)}</small></span>${button(due?'doneReminder':'cancelReminder',r.id,due?'知道了':'取消',due?'primary tiny':'chip')}</div>`;
        }).join('')||'<p class="note">暂无待办提醒</p>');
      }
      if(page.key==='speech'||page.key==='operator'){
        const stamp=[sim.events.at(-1)?.id,s.profile,s.power].join('/');
        if(page.key==='speech'&&page.stamp!==stamp){
          page.stamp=stamp;
          const c=s.call,ringing=c.status==='ringing';
          $('callNotice').hidden=c.status==='idle';
          if(c.status!=='idle')content('callNotice',`<div class="alert-row">${icon('phone')}<div class="rows"><b>${esc(c.name)}</b><small>${ringing?'模拟来电':'通话中'}</small></div>
            ${button('call',ringing?'reject':'end',ringing?'拒接':'挂断','warning tiny')}${ringing?button('call','answer','接听','primary tiny'):''}</div>`);
          $('dialogOptions').hidden=!s.screen.items.length;
          content('dialogOptions',s.screen.items.map(id=>chip('place',id,place(id))).join(''));
          const box=$('dialogHistory'),anchor=box.scrollHeight-box.scrollTop-box.clientHeight<35;
          content('dialogHistory',history());if(anchor)box.scrollTop=box.scrollHeight;
        }
        const talking=v.status==='speaking'||v.status==='paused',pr=v.input&&!v.input.final;
        $('speakingNow').hidden=!talking&&!pr;
        if(talking||pr)content('speakingNow',`<div class="detail-box stack">
          ${talking?`<div class="spread"><b>澜行 · ${v.status==='paused'?'已暂停':state.paused?'仿真暂停中':'正在播报'}</b><span class="pill">已完成 ${v.completed}/${v.segments.length} 段</span></div>
          <p class="note" id="speechCaption"></p><div class="row">
          ${chip('voice',v.status==='paused'?'resume':'pause',v.status==='paused'?'继续播报':'暂停播报')}${chip('voice','cancel','停止')}
          ${state.paused?chip('continueTime','','继续仿真'):''}</div>`:''}
          ${pr?`<p class="note">识别中 · ${esc(v.input.text)}</p>`:''}</div>`);
        if(talking)text('speechCaption',CabinUI.caption(s));
      }
    }
    function say(final){
      const form=$('utterance'), d=new FormData(form);
      const result=run('utterance',{seat:d.get('seat')==='unknown'?null:+d.get('seat'),text:d.get('words'),interrupt:d.has('interrupt'),final});
      if(result.ok&&final)form.elements.words.value='';
      if(result.ok){form.elements.words.focus();$('dialogHistory').scrollTop=$('dialogHistory').scrollHeight;}
    }
    function start(segments,segmentMs,show){
      if(!segments.length||segments.length>100||segments.some(x=>x.length>512))return toast('请输入 1 至 100 句，每句最多 512 字',true);
      if(sim.state.call.status!=='idle')return toast('请先挂断电话',true);
      if(show&&!run('present',{items:restaurants}).ok)return;
      if(run('speak',{segments,segmentMs}).ok){
        if(state.paused)toast('仿真已暂停，继续仿真后可播放字幕');
        close();ctx.view('cockpit');
      }
    }
    function handle(action,val){
      switch(action){
        case 'partial':say(false);break;
        case 'continueTime':ctx.pause(false);break;
        case 'voice':run('speech',{action:val});break;
        case 'demoSpeech':start(restaurantSpeech,3200,true);break;
        case 'showScreen':if(run('present',{items:restaurants},true).ok){close();ctx.view('cockpit');}break;
        case 'clearScreen':run('present',{items:[]},true);break;
        case 'cancelReminder':run('cancelReminder',{id:val},true);break;
        case 'doneReminder':run('dismissReminder',{id:val});break;
        default:return false;
      }
      return true;
    }
    function submit(form,data){
      if(form.id==='utterance')say(true);
      if(form.id==='operatorForm')start(data.get('segments').split(/\r?\n/).map(t=>t.trim()).filter(Boolean),+data.get('duration'),data.has('show'));
      if(form.id==='newReminder'){
        const when=data.get('when');
        const condition=when==='board'?{onBoardInDays:1}:when==='at'?{place:data.get('place')}:{afterMs:when==='custom'?+data.get('minutes')*60000:+when};
        if(run('remind',{text:data.get('words'),person:data.get('forWhom')==='shared'?null:sim.state.profile,...condition},true).ok)redraw();
      }
    }
    return {pages:{speech,operator,reminders},update,handle,submit};
  };
})();
