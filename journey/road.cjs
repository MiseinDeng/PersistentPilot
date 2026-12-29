'use strict';
// Vehicle-facing part of the experiment. The simulator and research trace are
// privileged. The model receives a projection of public ports and its own log.
const City = require('../sim/city.js');
const {VehicleLog}=require('./vehicle-log.cjs');
const {Paused}=require('./paused.cjs');
const createPorts = require('../sim/ports.js');
const WorkWindow = require('../sim/work-window.js');

const blocked = message => ({ok:false, message});
const audible = e => !e.data.muted && !e.data.segment_muted;
const seq = id => Number(id?.slice(1) || 0);
const canTalk = c => c.available && c.profile && c.call.status === 'idle' &&
  !c.media.muted && c.media.volume > 0 && !['speaking','paused'].includes(c.speech.status);
const tool = (name, description, properties, required=Object.keys(properties)) => ({
  type:'function', name, description, deferLoading:false,
  inputSchema:{type:'object', properties, required, additionalProperties:false}
});
const id = {type:'string', maxLength:40};
const categories=[...new Set(City.places.map(p=>p.category))].join('、');
const query = {type:'string',maxLength:80,
  description:'本地地图只按名称、地址、类别等字面关键词匹配。可直接给一个类别（'+categories+'）。空格分开的词必须全部命中。地图没有其他服务或环境资料，不能据此承诺满足额外条件。'};
const tools = [
  tool('find_places','立即检索本地模拟地图，供当前对话使用。',{query}),
  tool('report_places','委托地图异步查找地点并按结果顺序自动念出名称。when 为 park 表示停车后念，now 表示结果一到就念。登记后无需自己念。',{
    query, limit:{type:'integer',minimum:1,maximum:8}, when:{type:'string',enum:['park','now']}
  }),
  tool('cancel_report','按编号终止尚未完成的地点播报，尚未返回的结果也不再交付。',{id}),
  tool('set_temperature','设置分区空调温度，单位为摄氏度。',{
    zone:{type:'string',enum:['driver','passenger','both']},
    celsius:{type:'number',minimum:16,maximum:30,multipleOf:0.5}
  }),
  tool('play_music','播放或暂停音乐。',{action:{type:'string',enum:['play','pause']}}),
  tool('navigate','按模拟地图地点编号立即开始或更改导航。只在主驾委托现在导航时执行。',{id}),
  tool('favorite','按模拟地图地点编号加入或移出本人收藏。',{id, saved:{type:'boolean'}}),
  tool('on_arrival','在当前主驾到达指定地点时播报一句提醒。不更改路线。',{id, text:{type:'string',maxLength:256}}),
  tool('cancel_reminder','按提醒编号取消本人未完成的提醒。',{id})
];
const resumeTool=tool('resume_report','按编号继续处于 paused 的地点播报，只念原先那份结果尚未完整播过的部分。无需重查或自己念。',{id});
const pausedTool=tool('read_paused','按登记先后从新到旧查看当前主驾另外搁置的播报。before 首次填 0，继续时填上页的 next。仅供查看，heldAt 是当时插话的经历编号。',{
  before:{type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER}
});
function valid(spec, args) {
  if (!spec || !args || typeof args !== 'object' || Array.isArray(args)) return false;
  const {properties, required}=spec.inputSchema;
  if (Object.keys(args).some(k=>!Object.hasOwn(properties,k))) return false;
  return required.every(k=>{
    const p=properties[k], v=args[k];
    if(p.type==='string')return typeof v==='string' && !!v.trim() &&
      (p.enum?p.enum.includes(v):v.length<=p.maxLength);
    if(p.type==='boolean')return typeof v==='boolean';
    return Number.isFinite(v) && v>=p.minimum && v<=p.maximum && Number.isInteger(v/(p.multipleOf||1));
  });
}

class Road {
  constructor(vault,{resumeReports=true,yieldAfterInterruption=resumeReports,reviewHolds=false,pausedLimit}={}) {
    this.vault=vault;
    this.resumeReports=resumeReports;
    this.yieldAfterInterruption=yieldAfterInterruption&&resumeReports;
    this.reviewHolds=reviewHolds;
    const saved=vault.get('journey');
    pausedLimit=saved?.pausedLimit??pausedLimit;
    if(pausedLimit!==undefined){
      if(!resumeReports)throw Error('暂存旧播报需要允许续播');
      this.paused=new Paused(vault,pausedLimit);
    }
    this.log=new VehicleLog(vault);
    this.sim=this.log.sim;
    // This table links a specific spoken segment to its original structured
    // result, without trying to recognize names in arbitrary conversation.
    vault.db.exec('CREATE TABLE IF NOT EXISTS played_places(owner TEXT, n INTEGER, ref TEXT, source TEXT, place TEXT, name TEXT, PRIMARY KEY(owner,n))');
    this.ports=createPorts(this.sim);
    this.engine=new WorkWindow(saved?.engine);
    this.state=saved?.state || {scope:null, inbox:[], voice:null, high:0, receipts:[]};
    this.sync();
  }
  save() {
    this.log.save();
    this.vault.put('journey',{engine:this.engine.snapshot(),state:this.state,...(this.paused?{pausedLimit:this.paused.limit}:{})});
  }
  append(who,text,c=this.ports.read()) {
    return this.vault.append(c,who,typeof text==='string'?text:JSON.stringify(text));
  }
  // The input mailbox survives an application restart. Observing an event
  // advances the port cursor; it does not mean a person has been answered.
  sync() {
    const c=this.ports.read(), s=this.state;
    const signal=this.engine.scan(this.ports);
    const u=c.available && c.profile ? this.engine.forUser(c.profile) : null;
    const scope=u ? JSON.stringify([c.profile,c.boot,u.grant]) : null;
    if(scope!==s.scope) {
      if(s.scope!==null) {
        this.vault.log('boundary',{previous:s.scope,next:scope,unanswered:s.inbox,voice:s.voice,unconfirmed:s.receipts});
        // In-flight commands do not carry current permission into another drive.
        s.inbox=[]; s.voice=null; s.receipts=[];
      }
      s.scope=scope;
    }
    if(!u)return;
    const selected=new Set(signal.events);
    const events=this.ports.observe().events.filter(e=>selected.has(e.id)&&seq(e.id)>s.high);
    for(const e of events) {
      s.high=seq(e.id);
      const when={...c,at:e.seen,boot:e.boot};
      const row=(who,text)=>this.append(who,text,when);
      if(e.name==='speech.input.final'){
        const {seat,text}=e.data;
        // A person took the floor before a preempted report could resume.
        // Hold just that report. This says nothing about what they meant.
        if(this.yieldAfterInterruption)for(const j of this.reports()){
          if(j.awaitingResume){j.attempted=true;delete j.awaitingResume;}
        }
        const n=row(['主驾','副驾','左后座','右后座'][seat]||'音区未知',text);
        if(this.reviewHolds||this.paused)for(const j of this.reports())if(j.attempted)j.heldAt??=n;
        s.inbox.push({id:e.id,n,seat,text});
      } else if(e.name==='speech.output.progress' && e.ref===s.voice?.ref) {
        const part=e.data.completed_segments.at(-1);
        if(audible(e)) {
          const n=row('澜行·已播完',part);
          const q=this.reports().find(j=>j.id===s.voice.trigger.ready[0]);
          const id=q?.ids?.[e.data.completed-1];
          if(id&&q.result&&this.places([id])[0]?.name===part){
            this.vault.db.prepare('INSERT INTO played_places VALUES (?,?,?,?,?,?)').run(c.profile,n,e.id,q.result,id,part);
          }
          s.voice.audible++;
        } else row('座舱','有一段播报受到静音影响');
      } else if(['speech.output.interrupted','speech.output.completed'].includes(e.name) && e.ref===s.voice?.ref) {
        if(e.name==='speech.output.interrupted')row('座舱',e.data.reason);
        this.finishVoice(e,when);
      } else if(e.name==='host.action.applied' && s.receipts.includes(e.ref)){
        row('车机回执',{ref:e.ref,说明:e.message,结果:e.data});
        s.receipts=s.receipts.filter(x=>x!==e.ref);
      } else if(e.name==='host.action.unknown'){
        row('车机·未能确认',{ref:e.ref,说明:e.message});
      } else if(e.name==='nav.places.results'){
        const job=u.reports.find(j=>j.ref===e.ref);
        if(job)row('地图返回·不代表已播报',{id:job.id,地点:this.places(e.data.ids)});
      } else if(['os.lifecycle.ready','nav.route.changed','nav.route.arrived','nav.route.traffic_changed',
        'os.user.profile_changed','ui.surface.presented','time.reminder.due','time.reminder.cancelled'].includes(e.name)) {
        row('座舱',e.message);
      } else if(e.name==='car.comfort.target_changed' && !s.receipts.includes(e.ref)) {
        row('座舱',{温度设定:e.data,ref:e.ref});
      }
    }
    this.paused?.park(c.profile,u);
  }
  readPaused(args){
    if(!this.paused||!valid(pausedTool,args))return blocked('无效的分页请求');
    const c=this.ports.read();
    if(!c.available||!c.profile)return blocked('当前没有主驾');
    return this.paused.read(c.profile,this.engine.forUser(c.profile),args.before);
  }
  attachPlaces(parts,owner,shown) {
    const lookup=this.vault.db.prepare('SELECT n,place,name FROM played_places WHERE owner=? AND n=?');
    const links=[];
    for(const n of shown){
      const r=lookup.get(owner,n);
      if(r)links.push({已播经历:r.n,当时的地点编号:r.place,当时名称:r.name});
    }
    if(links.length)parts.播报与原始地图结果的对应=links;
    return parts;
  }
  finishVoice(e,c) {
    const s=this.state, v=s.voice;
    const complete=e.name==='speech.output.completed' && v.audible===v.count;
    if(!complete&&v.trigger.reason==='answer')this.unplayed=v.ref;
    const acks=this.engine.settle(this.ports,v.trigger,{start:{ref:v.ref},complete},
      v.trigger.due.map(id=>({id})));
    // A passenger can ask for the rest, change the subject, or cancel.
    // Do not auto-resume on a human interruption. Preserve exact progress.
    if(this.resumeReports&&e.name==='speech.output.interrupted'&&v.trigger.reason==='report'){
      const task=this.reports().find(j=>j.id===v.trigger.ready[0]);
      if(task?.attempted)this.keepUnplayed(task,this.played(v.ref));
      else if(task&&this.yieldAfterInterruption)task.awaitingResume=true;
    }
    this.vault.log('playback',{scope:s.scope,at:c.at,voice:v,eventId:e.id,complete,acks});
    s.voice=null;
  }
  played(ref){
    return new Set(this.ports.observe().events
      .filter(e=>e.ref===ref&&e.name==='speech.output.progress'&&audible(e))
      .map(e=>e.data.completed-1));
  }
  keepUnplayed(job,played){
    job.ids=job.ids.filter((_,i)=>!played.has(i));
    if(!job.ids.length)job.state='delivered';
  }
  places(ids) {
    return this.ports.places('').filter(p=>ids.includes(p.id))
      .map(({id,name})=>({id,name})).sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
  }
  reports(){
    const c=this.ports.read();
    if(!c.available||!c.profile)return [];
    const u=this.engine.forUser(c.profile);
    return u.reports.filter(j=>j.grant===u.grant && ['waiting','ready'].includes(j.state));
  }
  // No last ASR buffer, queued speech, or hand-labelled scenario enters here.
  current() {
    const c=this.ports.read();
    if(!c.available || !c.profile)return null;
    const {at,clock,profile,boot,gear,weather,nav,climate,media,location,call,seats}=c;
    const hidden=this.paused?.size(profile,this.engine.forUser(profile));
    return {at,clock,profile,boot,gear,location,weather,occupied:seats.map(s=>s.occupied),
      nav:{destination:nav.destination,rev:nav.rev,arrived:nav.arrived,stops:nav.stops},
      climate:{left:climate.left,right:climate.right},playing:media.playing,call:call.status,
      reminders:c.reminders.filter(r=>['pending','due'].includes(r.status)),
      ...(hidden?{其他暂停播报数:hidden}:{}),
      reports:this.reports().map(j=>({id:j.id,query:j.query,when:j.when,
        state:this.resumeReports&&j.attempted?'paused':j.state,remaining:j.ids?.length}))};
  }
  // Controlled changes originate outside the assistant, even during inference.
  feed(type,p={}) {
    // Once the head unit is off the observer is unavailable. Retain only
    // progress observed *before* that edge, never the queued TTS script.
    const v=this.state.voice;
    const stopping=type==='power' && p.mode!=='on' && v?.trigger.reason==='report';
    const pending=stopping?this.reports().find(j=>j.id===v.trigger.ready[0]):null;
    const played=pending?this.played(v.ref):null;
    let r;
    if(type==='advance'){this.sim.advance(p);r={ok:true};}
    else r=this.sim.dispatch(type,p);
    if(r.ok&&pending&&played.size)this.keepUnplayed(pending,played);
    this.vault.log('environment',{type,p,r,at:this.sim.state.now});
    this.sync();
    return r;
  }
  act(name,args,focus) {
    const spec=this.resumeReports&&name===resumeTool.name?resumeTool:tools.find(x=>x.name===name);
    if(!valid(spec,args))return blocked('请核对工具名和参数');
    const ports=this.ports, c=ports.read();
    if(name==='find_places')return {ok:true,places:ports.places(args.query).slice(0,8)
      .map(({id,name,address,category})=>({id,name,address,category}))};
    if(!focus.driver)return blocked('本轮没有主驾的操作委托权限');
    let result, before;
    if(this.paused&&['resume_report','cancel_report'].includes(name)&&!this.reports().some(j=>j.id===args.id))
      this.paused.restore(c.profile,this.engine.forUser(c.profile),args.id);
    if(name==='report_places') {
      result=this.engine.lookup(ports,{...args,report:args.when},{final:focus.driver},p=>ports.act('lookup',p));
    } else if(name==='cancel_report')result=this.engine.cancel(ports,args.id);
    else if(name==='resume_report'){
      const held=this.reports().find(j=>j.id===args.id&&j.state==='ready'&&j.attempted&&j.ids?.length);
      if(!held)return blocked('没有这份暂停的报告');
      delete held.attempted;
      delete held.heldAt;
      result={ok:true,reportId:held.id,remaining:held.ids.length,message:'已安排继续播报剩余内容'};
    }
    else if(name==='set_temperature') {
      before={left:c.climate.left,right:c.climate.right};
      const t=args.celsius;
      result=ports.act('climate',args.zone==='driver'?{left:t,sync:false}:
        args.zone==='passenger'?{right:t,sync:false}:{left:t,right:t});
      if(result.ok)this.state.receipts.push(result.ref);
    } else if(name==='play_music')result=ports.act('media',args);
    else if(name==='navigate')result=ports.act('navigate',{...args,rev:focus.navRev});
    else if(name==='favorite')result=ports.act('favorite',args);
    else if(name==='on_arrival')result=ports.act('remind',{place:args.id,text:args.text});
    else if(name==='cancel_reminder')result=ports.act('cancelReminder',args);
    else return blocked('工具不可用');
    if(result.ok) {
      this.append('车机受理',{name,args,before,result});
      this.sync();
    }
    return result;
  }
  startVoice(segments,reason='answer',ready=[],due=[]) {
    const c=this.ports.read();
    if(!canTalk(c)||!segments.length||segments.some(t=>!t.trim()||t.length>512))return blocked('目前不能完整播报');
    const segmentMs=reason==='answer'?Math.max(800,Math.min(60000,...segments.map(t=>Array.from(t).length*170))):1600;
    const start=this.ports.act('speak',{segments,segmentMs});
    if(start.ok){
      if(this.yieldAfterInterruption&&reason==='report'){
        const selected=this.reports().find(j=>ready.includes(j.id));
        if(selected)delete selected.awaitingResume;
      }
      const trigger={reason,ready,due,current:{profile:c.profile}};
      this.state.voice={trigger,ref:start.ref,count:segments.length,audible:0,until:c.at+segments.length*segmentMs,segmentMs};
      this.vault.log('queued',{scope:this.state.scope,segments,start,voice:this.state.voice});
      this.sync();
    }
    return start;
  }
  deliver() {
    const c=this.ports.read();
    if(!canTalk(c)||this.state.inbox.length)return null;
    const t=this.engine.scan(this.ports);
    if(t.reason==='reminder'){
      const item=c.reminders.find(r=>r.id===t.due[0]);
      return this.startVoice([item.text],'reminder',[],[item.id]);
    }
    if(t.reason==='report'){
      const j=this.reports().find(j=>j.id===t.ready[0]);
      if(!j)return null;
      const names=this.places(j.ids).map(x=>x.name);
      if(!names.length){
        this.engine.cancel(this.ports,j.id);
        return this.startVoice(['没有查到匹配的地点。']);
      }
      return this.startVoice(names,'report',[j.id]);
    }
    return null;
  }
}
module.exports={Road,tools,resumeTool,pausedTool,canTalk,blocked};
