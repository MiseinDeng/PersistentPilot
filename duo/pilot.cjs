'use strict';
const {Vault}=require('./vault.cjs');
const {Cabin,tools:cabinTools}=require('./cabin.cjs');
const {Luna}=require('./luna.cjs');
const M=require('./memory.cjs');
const {flags,options}=require('./isolated.cjs');

const cabinNames=new Set(cabinTools.map(t=>t.name));
const mutations=new Set(['set_destination','set_temperature','save_on_arrival','cancel_arrival']);
const message=e=>String(e?.message??e).slice(0,300);
const stamp=()=>new Date().toISOString();
const interrupted=()=>Object.assign(Error('整理已让路'),{name:'AbortError'});

class Pilot {
  constructor({directory=null,resume=false,config={},model,notify=()=>{}}={}) {
    if(typeof model?.generate!=='function')throw Error('请显式传入模型适配器。');
    this.model=model;
    this.notify=notify;
    this.live=null;
    this.waiting=0;
    this.running=null;
    this.bg=null;
    this.line=Promise.resolve();
    this.vault=new Vault(directory,{resume});
    try {
      this.cabin=new Cabin(this.vault.get('cabin'));
      this.config=M.settings({...this.vault.get('settings'),...config});
      this.vault.transaction(()=>{
        this.saveCabin();
        this.vault.put('settings',this.config);
        this.vault.log('open',{resume,settings:this.config,at:this.cabin.state(),instructions:M.instructions,
          tools:M.tools,driver:model instanceof Luna?'Luna':'injected',
          ...(model instanceof Luna?{flags,options}:{}),node:process.version});
      });
    } catch(e) { this.vault.close(); throw e; }
  }
  saveCabin(){this.vault.put('cabin',this.cabin.snapshot());}
  send(event,detail={}) {try{this.notify({event,...detail});}catch{/* external observers cannot change a turn */}}
  state() {
    const car=this.cabin.state(),owner=car.profile,b=this.vault.book(owner);
    return {car,config:{...this.config},live:this.live&&{...this.live},book:b,entries:this.vault.last(owner),
      busy:this.running,waiting:this.waiting,reminders:this.cabin.act('read_arrivals',{}).reminders};
  }
  // The simulated foreground, background and vehicle changes share a single lane.
  foreground(work) {
    if(this.closing)return Promise.reject(Error('试驾已结束'));
    clearTimeout(this.timer);
    this.waiting++;
    if(this.bg)this.bg.abort();
    const job=this.line.then(work).finally(()=>{
      this.waiting--;
      if(!this.waiting)this.armIdle();
    });
    this.line=job.catch(()=>{});
    return job;
  }
  armIdle() {
    const delay=this.config.idleMs;
    if(this.closing||!delay||this.waiting||this.bg||this.broken)return;
    const owner=this.cabin.state().profile;
    if(this.vault.last(owner)<=this.vault.book(owner).through)return;
    clearTimeout(this.timer);
    // One maintenance pass per gap. No timer survives exit.
    this.timer=setTimeout(()=>{
      this.rest('idle').catch(e=>this.send('idle-error',{error:message(e)}));
    },delay);
    this.timer.unref?.();
  }
  async release(thread) {
    if(!thread)return;
    try { await this.model.release(thread); }
    catch(e) { this.vault.log('release-failed',{thread,error:message(e)}); }
  }
  async drop(reason) {
    const previous=this.live;
    this.live=null;
    if(previous) {
      this.vault.log('window-end',{reason,...previous});
      await this.release(previous.thread);
    }
  }
  // A disk failure during a tool cannot be silently turned into a completed action.
  commit(fn) {
    if(this.broken)throw this.broken;
    try {return this.vault.transaction(fn);}
    catch(e){this.broken=e;throw e;}
  }
  async call({kind,owner,book,bound,thread=null,prompt,shown,signal}) {
    const role=kind==='side'?'side':'main';
    const request={role,kind,owner,thread,bound,shown,revision:book.revision,prompt};
    const run=this.vault.log('request',request);
    const scope={vault:this.vault,owner,book,bound,role:kind,page:this.config.page};
    const effects=[];
    let active=true;
    const invoke=(name,args)=>{
      if(!active||signal?.aborted||this.broken||this.cabin.state().profile!==owner)
        return {ok:false,message:'本次请求已结束'};
      if(!M.tools[kind].some(t=>t.name===name))return {ok:false,message:'本角色没有这个工具'};
      const output=this.commit(()=>{
        let result,n;
        if(kind==='main'&&cabinNames.has(name)){
          const prior=this.cabin.state();
          result=this.cabin.act(name,args);
          if(mutations.has(name)){
            const before=name==='set_temperature'?{left:prior.climate.left,right:prior.climate.right}:undefined;
            n=this.vault.append(this.cabin.state(),'车机',JSON.stringify({name,args,before,result}));
            if(result.ok)effects.push({name,ref:result.ref,n});
            this.saveCabin();
          }
        } else result=M.useMemory(scope,name,args);
        this.vault.log('tool',{run,owner,name,args,result,n});
        return result;
      });
      this.send('tool',{role,name,ok:output.ok});
      return output;
    };
    this.running=role;
    this.send('start',{run,role,kind});
    try {
      if(signal?.aborted)throw interrupted();
      const answer=await this.model.generate({role,thread,prompt,instructions:M.instructions[kind],
        tools:M.tools[kind],invoke,signal,
        onEvent:info=>{
          if(!active)return;
          this.vault.log('transport',{run,info});
          if(info.type==='start')this.send('inference-start',{run,role,at:info.at});
        }});
      this.vault.log('answer',{run,owner,role,kind,answer});
      if(this.broken)throw this.broken;
      if(signal?.aborted||this.cabin.state().profile!==owner) {
        await this.release(answer.thread);throw interrupted();
      }
      return {run,answer};
    } catch(e) {
      if(e.hostReset)this.live=null;
      this.vault.log('request-error',{run,owner,role,code:e.code||e.name,error:message(e),effects,cancelled:!!signal?.aborted});
      if(effects.length)e.effects=effects;
      throw e;
    } finally {
      active=false;
      this.running=null;
    }
  }
  // A transport retry may reuse the recording of an unanswered ordinary
  // utterance. Any subsequent change or vehicle write invalidates this path.
  pendingRetry() {
    let heard,request,error;
    for(const e of this.vault.trace()){
      if(['control','speech','published','heard'].includes(e.event)){
        heard=e.event==='heard'&&!e.once?e:null;
        request=error=null;
      } else if(e.event==='request'){request=e;error=null;}
      else if(e.event==='request-error')error=e;
    }
    const car=this.cabin.state();
    if(!heard||!request||!error||error.run!==request.seq||error.effects?.length||request.kind!=='main'
      ||heard.owner!==car.profile||heard.n!==this.vault.last(car.profile)||request.bound!==heard.n-1)
      throw Error('没有可安全重试的普通发言。请先核对车况或实际操作。');
    return {text:heard.text,bound:request.bound,retries:request.seq};
  }
  say(text,{once=false,retry=false}={}) {
    return this.foreground(async()=>{
      if(once&&retry)throw Error('单次发言不支持重试');
      const previous=retry?this.pendingRetry():null;
      if(previous)text=previous.text;
      if(typeof text!=='string'||!text.trim()||text.trim().length>2048)throw Error('请说 1 到 2048 个字');
      text=text.trim();
      const car=this.cabin.state(),owner=car.profile;
      if(!once&&this.live&&(this.live.owner!==owner||this.live.boot!==car.boot||
        this.live.turns>=this.config.window||this.live.lastInput>=this.config.inputLimit))await this.drop('budget');
      const book=this.vault.book(owner),bound=previous?.bound??this.vault.last(owner);
      if(previous)this.vault.log('retry',{owner,previous:previous.retries});
      else this.commit(()=>{
        const receipt=this.cabin.hear(text);
        if(!receipt.ok)throw Error(receipt.message);
        const n=once?null:this.vault.append(car,'主驾',text);
        this.saveCabin();
        this.vault.log('heard',{owner,once,n,text,receipt});
      });
      const kind=once?'once':'main';
      const request=async live=>{
        const input=M.mainInput({vault:this.vault,car,book,live,settings:this.config,text,once,bound});
        return this.call({kind,owner,book,bound,thread:live?.thread,...input});
      };
      let live=once?null:this.live;
      let result;
      try {
        try { result=await request(live); }
        catch(e) {
          // A stale handle means no turn was dispatched. Never replay a failed write.
          if(!live||e.code!=='LUNA_STALE_THREAD'||e.effects)throw e;
          await this.drop('stale');live=null;
          result=await request(null);
        }
      } catch(e) {
        if(!once)await this.drop('turn-failed');
        this.send('failed',{role:'main',error:message(e),effects:e.effects});
        throw e;
      }
      const {run,answer}=result;
      const utterance=answer.text.trim();
      const speech=this.commit(()=>{
        const receipt=utterance?this.cabin.speak(utterance):{ok:true,completed:false,message:'保持安静'};
        const now=this.cabin.state();
        const n=(!once&&receipt.completed)?this.vault.append(now,'澜行',utterance):null;
        this.saveCabin();
        this.vault.log('speech',{run,owner,once,n,receipt});
        return receipt;
      });
      if(once)await this.release(answer.thread);
      else {
        this.live={owner,boot:car.boot,thread:answer.thread,turns:(live?.turns||0)+1,revision:book.revision,
          through:this.vault.last(owner),lastInput:answer.usage?.input??0};
        if(!speech.ok)await this.drop('speech-failed');
      }
      const publicResult={ok:speech.ok,op:once?'once':'say',text:speech.completed?utterance:'',
        message:speech.message,run,usage:answer.usage};
      this.send('done',{role:'main',...publicResult});
      return publicResult;
    });
  }
  rest(reason='manual') {
    clearTimeout(this.timer);
    if(this.closing||this.waiting||this.bg||this.broken)return Promise.resolve({ok:false,op:'rest',skipped:'busy'});
    const ctl=new AbortController();
    this.bg=ctl;
    const job=this.line.then(async()=>{
      if(ctl.signal.aborted)return {ok:false,op:'rest',skipped:'interrupted'};
      const owner=this.cabin.state().profile;
      const base=this.vault.book(owner);
      const end=this.vault.last(owner);
      const bound=Math.min(end,base.through+this.config.page);
      if(bound<=base.through)return {ok:true,op:'rest',skipped:'current'};
      const book=structuredClone(base);
      const input=M.sideInput({vault:this.vault,owner,book,bound});
      let answer;
      try {
        const completed=await this.call({kind:'side',owner,book,bound,signal:ctl.signal,...input});
        answer=completed.answer;
        // All tool writes were made to a private draft. The final response and
        // every edit are published in the same transaction, or not at all.
        if(ctl.signal.aborted||this.vault.last(owner)!==end||this.cabin.state().profile!==owner)throw interrupted();
        const brief=answer.text.trim();
        if(!brief)throw Error('空白草稿，保留上版笔记');
        const next={...book,revision:base.revision+1,through:bound,brief};
        this.commit(()=>{
          this.vault.publish(owner,base,next);
          this.vault.log('published',{run:completed.run,owner,reason,from:base.through+1,book:next});
        });
        const r={ok:true,op:'rest',run:completed.run,through:bound,revision:next.revision,pending:end-bound,usage:answer.usage};
        this.send('done',{role:'side',...r});
        return r;
      } catch(e) {
        const skipped=ctl.signal.aborted?'interrupted':'failed';
        this.vault.log('discarded',{owner,reason,skipped,error:message(e),bound});
        this.send('discarded',{role:'side',skipped,error:message(e)});
        if(skipped==='interrupted')return {op:'rest',ok:false,skipped};
        throw e;
      } finally {if(answer)await this.release(answer.thread);}
    }).finally(()=>{this.bg=null;});
    this.line=job.catch(()=>{});
    return job;
  }
  control(action,args={}) {
    return this.foreground(async()=>{
      if(action==='window') {
        await this.drop('manual');
        this.vault.log('control',{owner:this.cabin.state().profile,action,args});
        return {ok:true,op:action,message:'已结束本段模型上下文'};
      }
      const before=this.cabin.state();
      const r=this.commit(()=>{
        const result=this.cabin.control(action,args);
        const car=this.cabin.state();
        if(result.ok||result.arrived) {
          const texts={restart:'车机已重新启动',switch:'已进入本人的驾驶环境',
            advance:'模拟时间推进到 '+car.at+' 毫秒',arrive:'已在'+car.locationName+'停妥'};
          if(texts[action])this.vault.append(car,'座舱',texts[action]);
          for(const s of result.spoken||[])this.vault.append(car,'提醒播报',s);
        }
        this.saveCabin();
        this.vault.log('control',{previous:before.profile,owner:car.profile,action,args,result,car});
        return result;
      });
      const after=this.cabin.state();
      if(after.boot!==before.boot||after.profile!==before.profile)await this.drop(action);
      return {op:action,...r};
    });
  }
  step({op,text,...args}) {
    if(op==='rest')return this.rest();
    if(op==='retry')return this.say(null,{retry:true});
    if(op==='say'||op==='once')return this.say(text,{once:op==='once'});
    if(!['restart','advance','arrive','switch','window'].includes(op))throw Error('未知操作 '+String(op));
    return this.control(op,args);
  }
  close() {
    if(this.closing)return this.closing;
    clearTimeout(this.timer);
    this.bg?.abort();
    this.closing=this.line.then(async()=>{
      try {
        await this.drop('exit');
        await this.model.close();
        this.vault.log('close',{at:stamp(),car:this.cabin.state()});
      } finally {this.vault.close();}
    });
    return this.closing;
  }
}
module.exports={Pilot};
