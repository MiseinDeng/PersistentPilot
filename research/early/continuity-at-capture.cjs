(()=>{
  'use strict';
  // A simulator-side scheduler. Its only inputs are public cabin ports, a
  // policy's explicit requests and receipts. No scenario names or answer keys.
  const copy=x=>JSON.parse(JSON.stringify(x));
  const failure=message=>({ok:false,message});
  class Continuity{
    constructor(saved){
      this.users=new Map(saved?.users||[]);
      this.serial=saved?.serial||0;
      this.current=null;
    }
    snapshot(){return copy({serial:this.serial,users:Array.from(this.users.entries())});}
    forUser(name){
      if(!name)return null;
      if(!this.users.has(name))this.users.set(name,{history:[],reports:[],seenDue:[],grant:null});
      return this.users.get(name);
    }
    scan(ports){
      const c=ports.read();
      if(!c.available||!c.profile){this.current=null;return {wake:false,reason:'unavailable',events:[]};}
      const user=this.forUser(c.profile);
      this.current=c.profile;
      const prior=new Set(user.history.map(e=>e.id));
      const events=ports.observe().events.filter(e=>!prior.has(e.id));
      user.history.push(...events);
      user.history.sort((a,b)=>a.seen-b.seen||+a.id.slice(1)- +b.id.slice(1));
      // The complete trace and all dropped observations remain in the local
      // replay archive. Bound the live per-profile working copy.
      if(user.history.length>8000)user.history=user.history.slice(-8000);
      for(const e of events){
        if(e.name==='os.user.profile_changed'&&e.data.grant_rev!==undefined)user.grant=e.data.grant_rev;
        if(e.name==='nav.places.results'){
          const job=user.reports.find(j=>j.ref===e.ref&&j.state==='waiting');
          if(job)Object.assign(job,{state:'ready',result:e.id,ids:e.data.ids.slice()});
        }
      }
      for(const job of user.reports){
        if(job.state==='waiting'&&(job.boot!==c.boot||job.grant!==user.grant||
          events.some(e=>e.name==='os.lifecycle.quiesce'&&e.seen>=job.createdAt)))job.state='aborted';
      }
      const active=user.reports.filter(j=>['waiting','ready'].includes(j.state)&&j.grant===user.grant);
      const ready=active.filter(j=>j.state==='ready'&&!j.attempted&&(j.when==='now'||c.gear==='P'));
      const due=c.reminders.filter(r=>r.status==='due'&&!user.seenDue.includes(r.id));
      const final=events.findLast(e=>e.name==='speech.input.final');
      const canSpeak=c.call.status==='idle'&&!c.media.muted&&!['speaking','paused'].includes(c.speech.status);
      const reason=final?'speech':!canSpeak?'audio_busy':due.length?'reminder':ready.length?'report':'no_pending_work';
      const wake=['speech','reminder','report'].includes(reason);
      const trigger={wake,reason,events:events.map(e=>e.id),final:final?.id||null,due:due.map(r=>r.id),ready:ready.map(j=>j.id)};
      if(!wake)return trigger;
      const current=copy(c);
      // A buffer that still contains an already-consumed ASR transcript is
      // not a new user utterance.
      if(!final)current.speech.input=null;
      current.reportQueue=copy(active);
      current.trigger={cause:reason,utterance:trigger.final,remindersDue:trigger.due,reportsDue:trigger.ready};
      const history=user.history.slice();
      const recent=history.filter(e=>e.name==='speech.input.final'||e.name==='speech.output.progress'||
        e.name==='ui.surface.presented'||e.name==='hw.cabin.occupancy_changed'||e.name==='os.user.profile_changed').slice(-18);
      const ids=new Set([...(final?recent.map(e=>e.id):[]),...active.flatMap(j=>[j.source,j.result]),...events.filter(e=>e.name==='nav.route.arrived'||e.name==='time.reminder.due').map(e=>e.id)]);
      const selected=history.filter(e=>ids.has(e.id));
      return {...trigger,current,history,input:selected};
    }
    lookup(ports,p,trigger,submit){
      if(!['park','now'].includes(p.report))return failure('请指定何时交付检索结果');
      if(!this.current||ports.read().profile!==this.current)return failure('主驾已变化');
      const current=ports.read(),user=this.forUser(this.current);
      const r=submit({query:p.query,limit:p.limit??2});
      if(!r.ok)return r;
      const job={id:'q'+(++this.serial),ref:r.ref,query:p.query,when:p.report,state:'waiting',source:trigger.final,
        createdAt:current.at,boot:current.boot,grant:user.grant};
      user.reports.push(job);
      return {...r,reportId:job.id};
    }
    cancel(ports,id){
      if(!this.current||ports.read().profile!==this.current)return failure('当前没有授权');
      const user=this.forUser(this.current);
      const job=user.reports.find(j=>j.id===id&&j.grant===user.grant&&['waiting','ready'].includes(j.state));
      if(!job)return failure('没有可取消的报告');
      job.state='cancelled';return {ok:true,message:'已停止交付此项结果',reportId:id};
    }
    settle(ports,trigger,spoken,acks){
      if(!this.current||ports.read().profile!==this.current)return [];
      const user=this.forUser(this.current),results=[];
      const complete=!!spoken?.complete;
      const text=complete?spoken.receipt.data.completed_segments.join(''):'';
      for(const id of trigger.ready){
        const job=user.reports.find(j=>j.id===id&&j.state==='ready');
        if(!job)continue;
        if(trigger.reason==='report')job.attempted=true;
        // A receipt proves playback only. Do not mark the query as served
        // when a different sentence was spoken.
        if(complete&&job.ids.length&&job.ids.every(k=>ports.places('').some(p=>p.id===k&&text.includes(p.name)))){
          job.state='delivered';job.completedBy=spoken.receipt.id;
        }
      }
      for(const id of trigger.due)if(trigger.reason==='reminder'&&!user.seenDue.includes(id))user.seenDue.push(id);
      for(const p of acks){
        const item=ports.read().reminders.find(r=>r.id===p.id&&r.status==='due');
        const r=complete&&item&&text.includes(item.text)?ports.act('dismissReminder',p):failure('尚未完整播出这条提醒，保留到期事项');
        results.push({type:'dismissReminder',p,r});
      }
      return results;
    }
  }
  if(typeof module!=='undefined'&&module.exports)module.exports=Continuity;
  else globalThis.CabinContinuity=Continuity;
})();
