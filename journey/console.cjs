'use strict';
// Opt-in terminal. No timers advance the world while a request is on the
// network. A user can move the vehicle, interrupt playback or speak at any time.
const fs=require('node:fs'), path=require('node:path'), readline=require('node:readline');
const {Journey}=require('./host.cjs');
const {Luna}=require('../duo/luna.cjs');
const root=path.join(require('node:os').homedir(),'.persistentpilot');
const home=path.join(root,'journey');
const trialOptions={pausedLimit:4,linkPlaces:true,reviewHolds:'delivery'};
function settings(args,stamp=new Date()){
  if(args[0]!=='--live'||args.length>2)return null;
  const resume=!!args[1]&&args[1]!=='--trial';
  const name=resume?args[1]:(args[1]==='--trial'?'t':'')+stamp.toISOString().replace(/[^0-9]/g,'');
  if(!/^t?\d{17}$/.test(name))throw Error('无效试驾编号');
  return {name,resume,options:name.startsWith('t')?{...trialOptions}:{}};
}
const help=[
  '直接输入虚构的主驾发言。/passenger 文字 模拟副驾。只使用虚构数据。输入、回执和回答保存在本机。',
  '/state 看车况和等待播出的段数，/book 看空闲时整理的材料，/window 换掉当前模型窗口。',
  '/route office 触屏导航，/drive 行车，/park 停车，/tick 2 推进两秒，/play 播完当前这段。',
  '/ring 来电，/answer 接听，/end 挂断，/off 关机，/on 开机，/driver 苏晴 切换主驾。',
  '/idle 给一次空闲整理机会，/next 继续处理，/quit 退出。脚本不接入真实车辆。'
].join('\n');
function createConsole(h,write=console.log){
  let last=h.vault.db.prepare('SELECT max(seq) AS n FROM audit').get().n||0;
  const human=text=>write('澜行  '+text);
  const show=()=>{
    const rows=[...h.vault.trace(last)];
    for(const r of rows){
      if(r.event==='tool'&&!['read_history','read_notes'].includes(r.name))
        write('车机  '+r.name+'  '+(r.result.message||r.result.ok));
      if(r.event==='published')write('整理已完成，看到第 '+r.book.through+' 条经历。');
      if(r.event==='review-archived')write('整理时结束了暂停的播报 '+r.archived.id+'，依据为第 '+r.archived.source+' 条原话。');
      if(r.event==='discarded')write('本次整理未采用。'+r.reason);
      if(r.event==='request-error'&&r.cancelled)write('上一轮已让路。');
      last=r.seq;
    }
  };
  const feed=(type,args)=>{
    const ref=h.road.state.voice?.ref;
    const before=ref?h.road.ports.observe().cursor:null;
    const r=h.feed(type,args);
    if(!r.ok)throw Error(r.message);
    if(ref)for(const e of h.road.ports.observe(before).events){
      if(e.ref===ref&&e.name==='speech.output.progress'&&!e.data.muted&&!e.data.segment_muted)
        human(e.data.completed_segments.at(-1));
      if(e.ref===ref&&e.name==='speech.output.interrupted')write('播报中断。');
    }
    show();
  };
  const play=()=>{if(h.road.state.voice)feed('advance',h.road.state.voice.until-h.state().at);};
  const service=async idle=>{
    if(h.closing)return;
    const result=await h.service({idle});
    show();
    const v=h.road.state.voice;
    if(result.op==='main'&&v?.trigger.reason==='answer'){
      play();
      // Give already due reports a chance after a direct response.
      if(!h.closing&&h.road.state.inbox.length===0)await service(false);
    }else if(result.op==='delivery'&&v){
      write('车机开始播报，'+v.count+' 段。/tick 1.8 听一段，/play 全部播完，也可以随时插话。');
    }
  };
  return async line=>{
    line=line.trim();
    if(!line)return;
    const [op,...tail]=line.split(/\s+/), arg=tail.join(' ');
    if(op==='/help')return write(help);
    if(op==='/state')return write(JSON.stringify({车况:h.state(),待处理发言数:h.road.state.inbox.length,
      播报:h.road.state.voice&&{总段数:h.road.state.voice.count,已完整播出:h.road.state.voice.audible}},null,2));
    if(op==='/book')return write(h.state()?JSON.stringify(h.vault.book(h.state().profile),null,2):'当前没有主驾。');
    if(op==='/window'){
      if(h.busy)throw Error('当前有推理在进行，等结束后再手动换窗。');
      h.invalidate('experiment');return write('模型窗口已结束。');
    }
    if(op==='/idle'||op==='/next')return service(op==='/idle');
    if(op==='/route')feed('navigate',{id:arg,origin:'touch'});
    else if(op==='/tick'){
      const seconds=Number(arg);
      if(!Number.isFinite(seconds)||seconds<=0||seconds>604800)throw Error('请给出大于 0 且不超过 604800 的秒数。');
      feed('advance',Math.round(seconds*1000));
    }else if(op==='/play')play();
    else if(op==='/drive'||op==='/park')feed(op.slice(1),{});
    else if(op==='/driver')feed('occupant',{seat:0,person:arg});
    else if(op==='/on'||op==='/off')feed('power',{mode:op.slice(1)});
    else if(['/ring','/answer','/end'].includes(op))feed('call',{action:op==='/ring'?'incoming':op.slice(1)});
    else if(op==='/passenger'||!line.startsWith('/'))feed('utterance',{seat:op==='/passenger'?1:0,text:op==='/passenger'?arg:line});
    else throw Error('未知命令，输入 /help 查看操作。');
    await service(false);
  };
}
async function main(args){
  const config=settings(args);
  if(!config){console.log('新建试驾用 node journey/console.cjs --live 。可追加 --trial 试用分页、播报来源和空闲复核。接续时在 --live 之后填存档名。\n'+help);return;}
  const {name,resume,options}=config;
  const directory=path.join(home,name);
  if(resume&&!fs.existsSync(path.join(directory,'drive.sqlite')))throw Error('找不到这份试驾');
  const h=new Journey({model:new Luna(),directory,resume,...options}), run=createConsole(h);
  const rl=readline.createInterface({input:process.stdin,output:process.stdout,crlfDelay:Infinity});
  console.log('Luna low 隔离试驾。存档名 '+name+'\n'+help);
  if(options.reviewHolds)console.log('实验版已开启。/idle 可以结束暂停中的播报，原始经历仍可回查。');
  let stopped=false;
  const pending=new Set();
  rl.on('line',line=>{
    if(stopped)return;
    if(line.trim()==='/quit'){stopped=true;rl.close();return;}
    const job=run(line).catch(e=>console.error(e.message)).finally(()=>pending.delete(job));
    pending.add(job);
  });
  await new Promise(resolve=>rl.once('close',resolve));
  stopped=true;
  await h.close();
  await Promise.allSettled(pending);
  console.log('存档已关闭。'+directory);
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={createConsole,settings};
