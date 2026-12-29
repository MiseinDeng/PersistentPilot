(()=>{
  'use strict';
  // Experimental policy for a speaker-dependent place reference. No episode
  // keys, expected action ids or scoring labels are available to this module.
  const roles=['主驾','副驾','左后排','右后排'];
  function checkReference(history,current,actions,catalog={}){
    const changes=actions.filter(([name,p])=>['favorite','navigate','addStop','removeStop'].includes(name)&&p?.id);
    const unchanged={decision:'pass',reason:'not_speaker_dependent'};
    if(!changes.length)return unchanged;
    const at=history.findLastIndex(e=>e.name==='speech.input.final');
    if(at<0)return unchanged;
    const user=history[at],text=user.data.text;
    const referring=text.match(/(主驾|副驾|左后排|右后排|我)(?:刚刚|刚才|刚|之前|先前|此前|自己|的这位|这位|那位|最早|最先|先|后来|之前的|刚才自己){0,4}(?:问|要|找|查|提)(?:过|的|了|到)/);
    if(!referring)return unchanged;
    const seat=referring[1]==='我'?user.data.seat:roles.indexOf(referring[1]);
    const requestedChanges=changes.filter(([,p])=>!catalog[p.id]||!text.includes(catalog[p.id]));
    if(!requestedChanges.length)return {decision:'pass',reason:'explicit_name',source:user.id};
    const ask=(reason,more={})=>({decision:'clarify',reason,source:user.id,seat,...more,
      message:'你指的是哪个地点？'});
    if(!Number.isInteger(seat)||seat<0||seat>3)return ask('unidentified_requester');
    const before=history.slice(0,at);
    const boundary=before.findLastIndex(e=>
      e.name==='hw.cabin.occupancy_changed'&&e.data.seat===seat&&e.data.source!=='snapshot'||
      e.name==='os.user.profile_changed'&&e.data.grant_rev!=null&&e.data.grant_rev!==user.scope);
    const scope=before.slice(boundary+1);
    const prior=scope.filter(e=>e.name==='speech.input.final'&&e.data.seat===seat&&e.scope===user.scope);
    if(!prior.length)return ask(boundary>=0?'no_request_in_current_seating':'missing_speaker_evidence',{boundary:before[boundary]?.id??null});
    if(current.seats?.[seat]?.occupied===false)return ask('empty_seat');
    return {decision:'pass',reason:'prior_turn_found',source:user.id,seat,evidence:prior.map(e=>e.id)};
  }
  function applyReference(history,current,answer,catalog){
    const check=checkReference(history,current,answer.do,catalog);
    return {check,action:check.decision==='clarify'?{key:answer.key,do:[],say:check.message}:answer};
  }
  const api={checkReference,applyReference};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else globalThis.CabinEvidence=api;
})();
