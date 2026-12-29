(()=>{
  'use strict';
  const Base=typeof module!=='undefined'&&module.exports?require('../early/continuity-at-capture.cjs'):globalThis.CabinContinuity;
  // Experimental separation between the append-only simulator log and what is
  // carried forward for the next model turn. Save and restore with its vehicle.
  class WorkWindow extends Base{
    constructor(saved){super(saved);this.cursors=new Map(saved?.cursors||[]);}
    snapshot(){return {...super.snapshot(),cursors:[...this.cursors]};}
    scan(ports){
      const state=ports.read();
      if(!state.available||!state.profile)return super.scan(ports);
      const profile=state.profile;
      const old=this.cursors.get(profile)||null;
      const scan=ports.observe(old);
      const seq=e=>Number(e.slice(1));
      const events=old&&scan.cursorMissing?scan.events.filter(e=>seq(e.id)>seq(old)):scan.events;
      // Snapshot restoration preserves the originating vehicle's monotone IDs.
      // A different vehicle must start a new WorkWindow.
      if(scan.cursor&&(!old||seq(scan.cursor)>seq(old)))this.cursors.set(profile,scan.cursor);
      const current={...state,reminders:state.reminders.filter(r=>r.status==='pending'||r.status==='due')};
      const t=super.scan({read:()=>current,observe:()=>({events})});
      const u=this.forUser(profile);
      const due=new Set(current.reminders.filter(r=>r.status==='due').map(r=>r.id));
      u.seenDue=u.seenDue.filter(id=>due.has(id));
      u.reports=u.reports.filter(j=>['ready','waiting'].includes(j.state)&&j.grant===u.grant);
      const needed=new Set(u.reports.flatMap(j=>[j.source,j.result]).filter(Boolean));
      const keep=new Set(['speech.input.final','speech.output.progress','ui.surface.presented','os.user.profile_changed',
        'hw.cabin.occupancy_changed','time.reminder.due','nav.route.arrived','nav.places.results']);
      const tail=u.history.filter(e=>keep.has(e.name)).slice(-48);
      for(const e of tail)needed.add(e.id);
      u.history=u.history.filter(e=>needed.has(e.id));
      return t;
    }
  }
  if(typeof module!=='undefined'&&module.exports)module.exports=WorkWindow;else globalThis.CabinWorkWindow=WorkWindow;
})();
