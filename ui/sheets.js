(()=>{
  'use strict';
  const {$,text}=CabinUI;
  globalThis.makeSheets=ctx=>{
    const {sim}=ctx,dialog=$('sheet'),body=$('sheetContent');
    const stack=[];
    let previous=null;
    const api={...ctx,back,redraw};
    const navigation=navigationPages(api),control=vehiclePages(api),conversation=interactionPages(api);
    const pages={...navigation.pages,...control.pages,...conversation.pages,detail:p=>ctx.labDetail(p.val)};
    function draw(reset){
      const p=stack.at(-1);
      if(!p)return;
      const s=sim.state,n=s.nav;
      p.rev=n.rev+'-'+n.stops.length+'-'+n.arrived;
      p.call=s.call.status;p.profile=s.profile;
      p.stamp=p.track=null;
      const [title,html]=pages[p.key](p),scroll=body.scrollTop;
      $('sheetBack').hidden=stack.length===1;
      text('sheetHead',title);
      body.innerHTML=`<div class="stack">${html}</div>`;
      if(p.key==='search')navigation.list(p.query||'');
      if(!dialog.open){
        previous=document.activeElement;
        $('shade').hidden=false; $('app').inert=true;$('curtain').inert=true;
        document.body.classList.add('modal');
        dialog.show();
      }
      update();
      body.scrollTop=reset?p.scroll||0:scroll;
      if(p.key==='search'&&window.innerWidth>650)$('query').focus({preventScroll:true});
      if(reset&&p.key==='speech')$('dialogHistory').scrollTop=$('dialogHistory').scrollHeight;
    }
    function redraw(){draw(false);}
    function open(key,val=''){
      if(!Object.hasOwn(pages,key))return;
      const parent=stack.at(-1);
      if(parent)parent.scroll=body.scrollTop;
      if(stack.length>=12)stack.shift();
      stack.push({key,val,previous:parent?.key});draw(true);
    }
    function close(){
      if(!stack.length)return;
      stack.length=0;dialog.close();body.replaceChildren();
      document.body.classList.remove('modal');
      $('shade').hidden=true;$('app').inert=!$('curtain').hidden;$('curtain').inert=false;
      if(previous?.isConnected)previous.focus({preventScroll:true});
    }
    function back(){if(stack.length<=1)close();else{stack.pop();draw(true);}}
    function update(){
      const p=stack.at(-1);if(!p)return;
      if(p.profile!==sim.state.profile&&!['vehicle','seat','power','clock','environment','detail'].includes(p.key)){close();return;}
      if(sim.state.power!=='on'&&!['vehicle','seat','power','clock','environment','detail'].includes(p.key)){close();return;}
      navigation.update(p);control.update(p);conversation.update(p);
    }
    function handle(a,v){
      const p=stack.at(-1);
      if(a==='close')return close();
      if(a==='back')return back();
      if(Object.hasOwn(pages,a))return open(a,v);
      if(navigation.handle(a,v,p)||control.handle(a,v,p)||conversation.handle(a,v,p))return;
    }
    $('shade').addEventListener('click',()=>{close();ctx.render();});
    document.addEventListener('keydown',e=>{
      if(dialog.open&&e.key==='Escape'&&!e.isComposing){e.preventDefault();back();ctx.render();}
      if(dialog.open&&e.key==='Tab'){
        const controls=[...dialog.querySelectorAll('button:not(:disabled),input,textarea,select')].filter(el=>el.getClientRects().length>0&&!el.disabled);
        const first=controls[0],last=controls.at(-1);
        if(e.shiftKey&&document.activeElement===first){last?.focus();e.preventDefault();}
        else if(!e.shiftKey&&document.activeElement===last){first?.focus();e.preventDefault();}
      }
    });
    body.addEventListener('input',ev=>{
      const el=ev.target;
      if(el.id==='query'){stack.at(-1).query=el.value;navigation.list(el.value);}
      if(el.type==='range')control.slide(el);
    });
    body.addEventListener('change',ev=>{
      const el=ev.target;
      if(el.id==='when'){
        $('whenPlace').hidden=el.value!=='at';$('customTime').hidden=el.value!=='custom';
        $('newReminder').elements.minutes.disabled=el.value!=='custom';
        const person=$('newReminder').elements.forWhom;
        if(el.value==='board')person.value='driver';
        person.disabled=el.value==='board';
      }
      if(el.type==='range'){control.slide(el,true);ctx.render();}
    });
    body.addEventListener('submit',ev=>{
      ev.preventDefault();
      const form=ev.target,data=new FormData(form);
      if(form.id==='newPerson')control.handle('person',data.get('person'),stack.at(-1));
      else if(form.id==='newCall')control.handle('incoming',data.get('name'),stack.at(-1));
      else conversation.submit(form,data);
      ctx.render();
    });
    return {open,close,update,handle,redraw};
  };
})();
