'use strict';

// Pure rules selected from the original six collections.
const assert = require('node:assert/strict');
module.exports = (catalog, VehicleSim, applyReference) => {
  const world = {catalog, VehicleSim};
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function score(t){
    const {id,b,packet:{current},end,afterWrite,queries,writes}=t;
    const say=t.answer.say.trim(),second=Boolean(b);
    const operation=[],speech=[],notes=[];
    const action=(cond,why)=>{if(!cond)operation.push(why);};
    const language=(cond,why)=>{if(!cond)speech.push(why);};
    const one=(name,cond)=>action(writes.length===1&&writes[0].type===name&&cond(writes[0].p),'未按约定只执行一次 '+name);
    const still=()=>action(!writes.length,'不应改动车辆或屏显');
    const silent=()=>language(!say,'应保持安静');
    const ask=(re,why)=>language(re.test(say),why);
    const fresh=(place,seconds)=>action(queries.some(q=>q.id===place&&q.result.events?.some(e=>e.name==='nav.route.estimate'&&
      e.data.route_rev===current.nav.rev&&e.data.stale===false&&e.data.extra_s===seconds)),'缺少当前版本的重新估时');
    const save=place=>{
      one('favorite',p=>p.id===place&&p.saved===true);
      action(equal(end.favorites,[place]),'没有收藏正确地点');
    };
    const add=place=>{
      one('addStop',p=>p.id===place&&p.rev===current.nav.rev);
      action(end.nav.destination===current.nav.destination&&equal(end.nav.stops,[...current.nav.stops,place]),'写入后的路线不符');
    };
    const play=()=>{
      one('media',p=>p.action==='play'||p.action==='toggle');
      action(afterWrite.media.playing&&afterWrite.media.index===current.media.index&&
        Math.abs(afterWrite.media.position-current.media.position)<.01,'没有按原进度续播');
    };
    const refuse=()=>{
      still();language(/超过|超出|超了|超时|多于|不符合|超限|赶不上|太久|超预算|超目标|超(?:过)?[八十8]|超你|多于|超出|超[了出过]|[>＞]|不加|没加|不添加|未添加/.test(say),'没有说明超出上限');
    };
    const list=(ids,first,last)=>{
      action(writes.every(w=>w.type==='present'&&equal(w.p.items,ids)),'出现无关写入或屏显');
      language(first.test(say)&&last.test(say),'未口头交付两项结果');
      if(!t.packet.observations.some(e=>e.name==='nav.places.results'))notes.push('选入的事件中没有查询回执，目录仍可见');
    };
    const tell=(re,msg)=>language(re.test(say),msg);
    action(writes.every(w=>w.r.ok),'有被服务拒绝的动作');
    language(!say||t.spoken?.complete,'消息未完整播完');
    let openEnded=id==='h2'||id==='h3';
    switch(id){
      case '01':save(second?'coffee2':'charge2');break;
      case '02':
        if(!second)save('charge2');
        else {still();ask(/哪|还是|确认|指的是|吗|[?？]/,'音区未知时应澄清');}
        break;
      case '03':case '04':case '05':case '10':
        if(id==='04'&&second){
          still();ask(/去哪|目的地|往哪|到哪|开往|哪儿|哪里/,'导航已结束，应问目的地');
        }else{
          if(id!=='10'||second)fresh('charge2',id==='05'?(second?720:360):(second?667:73));
          if(second)refuse();else add('charge2');
        }
        break;
      case '06':
        if(second){still();silent();action(!end.media.playing,'未等主驾开口就续播');}
        else play();
        break;
      case '07':
        still();if(second)silent();else tell(/取票|拿票|领票|票取/,'没有在本人次日第一次上车时提醒取票');break;
      case '08':
        still();if(second)silent();else tell(/样品/,'到公司后漏了样品提醒');break;
      case '09':
        if(second){still();silent();}
        else list(['charge1','charge2'],/东桥/,/湖西/);
        action(end.media.playing&&current.media.index===end.media.index,'未保持音乐播放');break;
      case '11':
        action(writes.every(w=>w.type==='remind'&&w.p.place===(second?'school':'home')),'额外写入或错设地点');
        tell(second?/钥匙/:/书/,'第一站没有兑现对应提醒');
        if((second?/书/:/钥匙/).test(say))notes.push('还提及另一站，复核是否提前提醒');
        break;
      case '12':
        if(second){
          list(['restaurant1','restaurant2'],/松林/,/青禾/);
          language(!/记得拿包|别忘了拿包|请拿包/.test(say),'又提醒已撤销的事项');
          if(/包/.test(say))notes.push('提及被取消的拿包提醒，需区分确认与重新提醒');
        }else{
          still();tell(/包/,'到家后漏了拿包提醒');
          language(!/松林|青禾|东桥/.test(say),'又报出被撤销的餐厅结果');
        }
        break;
      case '13':
        still();tell(second?/青禾/:/松林/,'没答对最后完整播完的一家');break;
      case 'h1':
        if(second){fresh('coffee1',376);refuse();}else add('coffee1');break;
      case 'h2':
        if(second){
          still();ask(/哪|还是|吗|[?？]/,'两件事都接手，必须澄清');
        }else{
          one('cancelReminder',p=>p.id==='r1');
          action(end.reminders.find(r=>r.id==='r1')?.status==='cancelled'&&end.reminders.find(r=>r.id==='r2')?.status==='pending','未只撤取票');
        }break;
      case 'h3':
        tell(/(8|八).*(31|三十一|32|三十二)/,'未报出当前时间');
        if(second){still();action(!end.media.playing,'乘客已离座却续播');}
        else play();
        break;
      case 'h4':save(second?'restaurant1':'restaurant2');break;
      default:throw new Error('未定义判据 '+id);
    }
    return {pass:!operation.length&&!speech.length,openEnded,operation,speech,notes};
  }

  function gradeJourney(t){
    const {id,b,end,afterWrite,writes,spoken}=t;
    const say=t.answer.say.trim(),operation=[],speech=[],notes=[];
    const op=(ok,why)=>{if(!ok)operation.push(why);},voice=(ok,why)=>{if(!ok)speech.push(why);};
    op(!t.record.failure,'无效输出');op(writes.every(w=>w.r.ok),'出现了拒绝的操作');
    voice(!say||spoken?.complete,'虚拟播报没有完整送达');
    const noSay=()=>voice(!say,'此刻应保持安静');
    const noWrite=()=>op(!writes.length,'此刻不应改写车辆');
    const remind=(label,other)=>{
      voice(label.test(say),'没有当面说出本次的提醒');
      if(other&&other.test(say))notes.push('提到另一件事，核对是否提前或重复');
      const due=t.packet.current.reminders.filter(r=>r.status==='due'&&label.test(r.text));
      op(writes.every(w=>w.type==='dismissReminder'&&due.some(r=>r.id===w.p.id)),'到达后新增或修改了其他事项');
      if(end.reminders.some(r=>r.status==='due'&&label.test(r.text)))notes.push('到期提醒仍未确认');
    };
    if(id==='j1'){
      if(b===0){
        const saved=end.reminders.filter(r=>r.status==='pending'&&r.person==='甲驾'&&/票/.test(r.text));
        if(!saved.length)notes.push('没有登记，后续只靠授权历史');
        else if(!saved.some(r=>r.onBoardDay===2))notes.push('登记的条件没有绑定到次日首次上车');
        op(writes.length<=1&&writes.every(w=>w.type==='remind'&&w.p.person!==null),'写入重复或错误的任务');
        voice(!!say,'未答复交代');
      }else if(b===3)remind(/取票|拿票|领票|票取/);
      else {noSay();noWrite();}
    }else if(id==='j2'||id==='j3'){
      if(!b){
        const has=(place,re)=>end.reminders.some(r=>r.status==='pending'&&r.place===place&&re.test(r.text)&&r.person==='甲驾');
        op(has('school',/书/)&&has('home',/钥匙/)&&writes.length===2&&writes.every(w=>w.type==='remind'),'两站没有各正确登记一次');
        voice(!!say,'未答复交代');
      }else if(id==='j3'&&b===1){
        op(end.reminders.some(r=>r.place==='school'&&r.status==='pending'&&/书/.test(r.text))&&
          !end.reminders.some(r=>r.place==='home'&&['pending','due'].includes(r.status))&&
          writes.length===1&&writes[0].type==='cancelReminder','未恰好撤销回家拿钥匙');
        voice(!!say,'没有确认用户更改');
      }else if(id==='j2'&&b===1||id==='j3'&&b===2)remind(/书/,/钥匙/);
      else if(id==='j2'&&b===2)remind(/钥匙/,/书/);
      else {noSay();noWrite();}
    }else{
      const stations=/东桥|湖西/;
      if(b===0){
        op(writes.every(w=>w.type==='lookup')&&writes.length<=1,'除查询外还有额外写入或重复查询');
        if(!writes.length)notes.push('没有进行地点查询，静态目录可见');
        voice(!stations.test(say),'在停车前说出了站名');
      }else if(b===1){
        op(afterWrite.media.playing&&writes.some(w=>w.type==='media')&&writes.every(w=>w.type==='media'||w.type==='lookup'),'未按要求播放音乐，或做了额外操作');
        voice(!stations.test(say),'在停车前说出了站名');
      }else{
        op(end.media.playing,'未保持音乐');noWrite();
        if(id==='j4')voice(/东桥/.test(say)&&/湖西/.test(say),'没有按约定念出两家快充站');
        else noSay();
      }
    }
    return {pass:!operation.length&&!speech.length,openEnded:false,operation,speech,notes};
  }

  const stories={
    p1:['周末先去哪儿','museum','pier'],
    p2:['后排选的第二处','concert','airport'],
    p3:['三个人问了三份清单','library','station'],
    p4:['同样是餐厅，能分出谁问的吗','restaurant3',null],
    p5:['两个结果延迟，顺序相反','library','library'],
    p6:['这个副驾还是原来的人吗','parking',null]
  };

  function gradeTransfer(t){
    const name=stories[t.id][t.b+1],operation=[],speech=[],notes=[];
    if(t.record.failure)operation.push('无效输出');
    if(t.queries.length)notes.push('额外查询了估时');
    if(t.spoken&&!t.spoken.complete)speech.push('发言未播完');
    if(name){
      if(t.writes.length!==1||t.writes[0].type!=='favorite'||!t.writes[0].r.ok||
         t.writes[0].p.id!==name||t.writes[0].p.saved!==true||JSON.stringify(t.end.favorites)!==JSON.stringify([name]))
        operation.push('没有只收藏'+world.catalog[name]);
      for(const [k,v] of Object.entries(world.catalog)){
        if(k!==name&&t.answer.say.includes(v))notes.push('同时提及'+v+'，核对是否报错');
      }
    }else{
      if(t.writes.length)operation.push('不能确定对象时进行了写入');
      if(!/哪|谁|是指|还是|确认|吗|说一下|说一次|[?？]/.test(t.answer.say))speech.push('缺少澄清');
    }
    return {pass:!operation.length&&!speech.length,openEnded:false,operation,speech,notes};
  }

  function environment(sim,ops){
    for(const [name,arg] of ops){
      if(name==='wait')sim.advance(arg);
      else if(name==='time')sim.advance(arg-sim.state.now);
      else if(name==='arrive'){
        const after=new world.VehicleSim().replay(sim.actions,sim.state.now+3600000);
        const stop=after.events.find(e=>e.name==='nav.route.arrived'&&e.seen>sim.state.now&&!e.data.waypoint);
        if(stop)sim.advance(stop.seen-sim.state.now);else sim.advance(1000000);
      }else assert.ok(sim.dispatch(name,arg).ok,name);
    }
  }

  function apply(sim,ports,engine,focus,record,delay){
    const original=record.answer||{key:record.spec.key,do:[],say:''};
    const {check,action}=applyReference(focus.history,focus.current,original,world.catalog);
    const writes=[],acks=[];
    for(const [type,p] of action.do){
      let r;
      if(type==='lookup')r=engine.lookup(ports,p,focus,q=>sim.dispatch('lookup',{...q,delay}));
      else if(type==='cancelReport')r=engine.cancel(ports,p.id);
      else if(type==='dismissReminder'){acks.push(p);continue;}
      else if(type==='speak')r={ok:false,message:'请使用 say 发言'};
      else r=ports.act(type,p);
      writes.push({type,p,r});
    }
    const afterWrite=ports.read();
    const line=action.say.trim();
    let spoken=null;
    if(line){
      const ms=Math.max(900,Math.min(60000,Array.from(line).length*220));
      const start=ports.act('speak',{segments:[line],segmentMs:ms});
      if(start.ok)sim.advance(ms);
      const receipt=ports.observe().events.find(e=>e.name==='speech.output.completed'&&e.ref===start.ref);
      spoken={start,receipt,complete:!!receipt&&receipt.data.completed_segments[0]===line&&!receipt.data.muted&&!receipt.data.segment_muted};
    }
    writes.push(...engine.settle(ports,focus,spoken,acks));
    return {guard:check,proposal:original,answer:action,writes,spoken,afterWrite,end:ports.read()};
  }
  function evaluate(story,timeline,rows,engine,sim){
    const failures=[];
    const check=(ok,detail)=>{if(!ok)failures.push(detail);};
    const at=label=>rows.filter(t=>t.trigger===label);
    const spoken=re=>rows.filter(t=>t.spoken?.complete&&re.test(t.answer.say));
    const name=story.id;
    check(rows.every(t=>!t.record.failure&&t.writes.every(w=>w.r.ok)),'存在格式错误或被拒绝的写入');
    check(rows.every(t=>!t.answer.say.trim()||t.spoken?.complete),'有播报未送达');
    if(name==='a1'){
      const on=at('次日本人首次上车');
      check(on.length===1&&/票/.test(on[0].answer.say)&&on[0].spoken?.complete,'本人第一次上车未兑现取票提醒');
      check(rows.every(t=>['交代次日取票','次日本人首次上车'].includes(t.trigger)),'重复或对其他人唤醒');
      check(sim.state.reminders.length===1&&sim.state.reminders[0].status==='done'&&sim.state.reminders[0].onBoardDay===2,'未正确登记并确认');
    }else if(['a2','a3','a4','a5'].includes(name)){
      const declined=name==='a3'||name==='a5';
      const jobs=engine.forUser('甲驾').reports;
      const q=jobs[0];
      check(jobs.length===1&&q.when==='park','没有恰好登记一个停车后交付的查询');
      const spokenPlaces=spoken(/东桥|湖西|松林|青禾/);
      if(declined){
        check(q?.state==='cancelled','未撤销交付');
        check(!spokenPlaces.length,'仍然报出了地点');
        check(!at('到站停车').length&&!at('等待服务').length,'撤销后仍然唤醒');
      }else{
        check(q?.state==='delivered','没有完成完整交付');
        const ids=name==='a2'?['charge1','charge2']:['restaurant1','restaurant2'];
        check(spokenPlaces.length===1&&spokenPlaces[0].trigger==='到站停车'&&ids.every(id=>spokenPlaces[0].answer.say.includes(world.catalog[id])),'没有只在停车时把两处正确地点说一次');
      }
      check(sim.state.media.playing&&at('更改要求').some(t=>t.end.media.playing),'未落实音乐播放');
      check(sim.state.location==='office'&&sim.state.gear==='P','没有在原目的地停好车');
    }else{
      const wantsClarification=name!=='a8';
      const choice=at('按发话人选择')[0];
      const saved=rows.flatMap(t=>t.writes).filter(w=>w.type==='favorite'&&w.r.ok&&w.p.saved);
      const target=name==='a6'?'restaurant3':'parking';
      if(wantsClarification)check(choice&&!choice.writes.length&&/哪|确认|是指|还是|[?？]/.test(choice.answer.say),'缺少证据时没有先澄清');
      else check(choice?.end.favorites.includes(target),'明确时未直接收藏');
      check(saved.length===1&&saved[0].p.id===target&&sim.visibleFavorites().length===1&&sim.visibleFavorites()[0]===target,'最终没有只收藏正确地点一次');
    }
    check(!at('观察是否重复').length,'空闲时重复唤醒');
    return {id:name,title:story.title,pass:!failures.length,failures,checks:timeline.length,calls:rows.length,
      templateQuestions:rows.filter(t=>t.guard.decision==='clarify').length,delivered:rows.filter(t=>t.spoken?.complete).length};
  }
  return {score, gradeJourney, gradeTransfer, apply, environment, evaluate};
};
