(()=>{
  'use strict';
  const {$,esc,icon,place,placeIcon,minutes,distance,button,chip,row,glyph,content}=CabinUI;
  globalThis.navigationPages=ctx=>{
    const {state,sim,run,map,toast,close}=ctx;
    function list(query){
      const saved=query.trim()==='收藏';
      const destinations=saved?sim.visibleFavorites().map(id=>City.get(id)):City.search(query.trim());
      content('destList',destinations.map(p=>row('place',p.id,placeIcon(p),p.name,
        `${p.category} · ${p.address}`,false,sim.state.location===p.id?'<span class="pill">当前位置</span>':icon('right'))).join('')||
        (saved?'<p class="note empty">暂无个人收藏。在地点详情页点「收藏地点」即可保存。</p>':'<p class="note empty">在澜江市没有匹配的地点，试试“咖啡”或“快充”。</p>'));
      document.querySelectorAll('[data-do="tag"]').forEach(b=>b.classList.toggle('active',b.dataset.val===query.trim()));
    }
    function route(){
      const s=sim.state,n=s.nav;
      const now=s.location?place(s.location):s.position.road||'当前道路';
      let html=`<div class="detail-box stack"><div class="spread"><span class="dim">${n.arrived?'已到达':n.route?'目的地':'当前位置'}</span><span class="pill">${s.gear==='D'?'行驶中':'已停车'}</span></div>
        <h3>${esc(n.route?place(n.destination):now)}</h3><p class="note" id="routeInfo"></p></div>`;
      if(n.route&&!n.arrived){
        html+=`<div class="list"><div class="dialog-row">${icon('target')} 从 ${esc(now)} 出发</div>`+
          n.stops.map(id=>`<div class="dialog-row">${icon('pin')}<span class="rows">${esc(place(id))}<small>途经点</small></span>${button('removeStop',id,'移除','chip')}</div>`).join('')+
          `<div class="dialog-row">${icon('flag')} ${esc(place(n.destination))}</div></div>
          <div class="row">${button('search','via',icon('plus')+'添加途经点')}${button('search','','更改目的地')}</div>
          ${button('endRoute','','结束导航'+(s.gear==='D'?'并停车':''),'warning')}`;
      }else html+=button('search','',icon('search')+'选择目的地','primary');
      return ['行程路线',html];
    }
    function search(page){
      return [page.val==='via'?'添加途经点':'搜索地点',`<div class="form-row searchbox">${icon('search')}<input type="search" id="query" value="${esc(page.query)}" aria-label="输入地点" placeholder="搜索澜江市的地点、类别或地址" maxlength="80" autocomplete="off"></div>
        <div class="row tag-row">${['收藏','家','公司','咖啡','快充','餐厅','公园'].map(q=>chip('tag',q,q)).join('')}</div>
        <div class="list" id="destList"></div>`];
    }
    function destination(page){
      const p=City.get(page.val),s=sim.state,n=s.nav;
      const here=p.id===s.location, same=p.id===n.destination, via=n.stops.includes(p.id);
      const options=n.route&&!n.arrived&&!same&&!here;
      let info=here?'当前车辆就在此处':'';
      if(!here) {
        try {
          const r=City.route(s.position,p.id);
          info=`距当前位置 ${distance(r.distanceM)} · 预计 ${minutes(r.durationS)}`;
        } catch {info='暂无可用路线';}
      }
      let html=`<div class="detail-box stack"><div class="spread"><div><h3>${esc(p.name)}</h3><p class="note">${esc(p.category)} · ${esc(p.address)}</p></div><span class="dialog-icon">${icon(placeIcon(p))}</span></div>
        <p>${info}</p></div>`;
      if(!here) html+=same?button('route','',icon('nav')+'查看当前路线','primary'):button('navigate',p.id,icon('nav')+(n.route&&!n.arrived?'改为目的地':'导航到这里'),'primary');
      if(options){
        html+= via?button('removeStop',p.id,'移除途经点','warning') :
          `<div class="row wide">${button('estimate',p.id,icon('clock')+'查询绕行时间')}${button('addStop',p.id,icon('plus')+'设为途经点')}</div><p class="note" id="detour"></p>`;
      }
      const saved=sim.visibleFavorites().includes(p.id);
      html+='<div class="row wide">'+button('locate',p.id,icon('target')+'查看地图','chip')+
        button('favorite',p.id,icon('star')+(saved?'取消收藏':'收藏地点'),saved?'chip active':'chip')+'</div>';
      return ['地点详情',html];
    }
    function update(page){
      const s=sim.state,n=s.nav;
      if(page.key==='route'){
        content('routeInfo',n.arrived?'已自动停车，可以选择下一个目的地。':n.route?
          `剩余 ${distance(n.remaining)} · ${minutes(n.eta)} · ${sim.clock(s.now+n.eta*1000+30000)} 到达`:'还没有设定目的地。');
        if(page.rev!==n.rev+'-'+n.stops.length+'-'+n.arrived)ctx.redraw();
      }
      if(page.key==='place'){
        const result=n.estimate;
        if(page.rev!==n.rev+'-'+n.stops.length+'-'+n.arrived){ctx.redraw();return;}
        if($('detour')){
          let msg=`现有目的地为${esc(place(n.destination))}。查询估时不会更改路线。`;
          if(n.pending)msg='正在查询绕行时间…'+(state.paused?' '+chip('advance','2000','仿真已暂停 · 快进 2 秒'):'');
          else if(result?.place===page.val){
            const extra=result.extra>=60?Math.floor(result.extra/60)+' 分 '+result.extra%60+' 秒':result.extra+' 秒';
            msg=result.stale?'原估时已失效，请重新查询绕行时间。':result.extra?`经过这里预计多用 <strong>${extra}</strong>。`:'经过这里预计无需增加时间。';
          }
          else if(!s.network)msg='网络已断开，地点搜索和本地导航仍可用。';
          content('detour',msg);
        }
      }
    }
    function handle(action,val,page){
      switch(action){
        case 'tag':page.query=$('query').value=val;list(val);break;
        case 'favorite':
          if(run('favorite',{id:val,saved:!sim.visibleFavorites().includes(val)},true).ok)ctx.redraw();
          break;
        case 'locate':close();ctx.view('cockpit');map.focusOn(val);state.point=val;break;
        case 'estimate': run('estimate',{id:val,rev:sim.state.nav.rev});break;
        case 'addStop':case 'navigate':case 'removeStop':case 'endRoute':{
          const next=run(action,{...(val?{id:val}:{}),rev:sim.state.nav.rev});
          if(next.ok){
            close();state.point=null;ctx.view('cockpit');map.recenter();
            toast(action==='navigate'?'已规划前往'+place(val)+'的路线':next.message);
          }
          break;
        }
        default:return false;
      }
      return true;
    }
    return {pages:{route,search,place:destination},list,handle,update};
  };
})();
