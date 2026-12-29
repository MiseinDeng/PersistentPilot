'use strict';
// Open, text-only parking visits on the same Journey as the lab.
// Personal feedback is written only after closing the simulator.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {interact}=require('./interview.cjs');
const {Journey}=require('./host.cjs');
const {Luna}=require('../duo/luna.cjs');
const {feed,play}=require('./controls.cjs');
const schema='journey/visit-1';
const stamp=()=>new Date().toISOString();
const events=d=>path.join(d,'visits.jsonl');
const responses=d=>path.join(d,'feedback.jsonl');
const append=(file,row)=>fs.appendFileSync(file,JSON.stringify(row)+'\n',{mode:0o600});
const rows=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8').trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)):[];
const demo=()=>({async generate(q){return {thread:q.thread||'fixture',text:'我在听。'};},async close(){},async release(){}});
const panel=h=>{
  const c=h.state();
  return '主驾 '+c.climate.left+' 度，副驾 '+c.climate.right+' 度。音乐'+(c.playing?'播放中':'已暂停')+'。'+
    (c.nav.destination?'导航目的地为 '+(h.road.places([c.nav.destination])[0]?.name||c.nav.destination)+'。':'');
};
const controls='用 /play 或 /pause 控制音乐，/temp 23 调整主驾温度。';
const tail=v=>v.db.prepare('SELECT max(seq) AS n FROM audit').get().n;

function prepare(mode,directory,resume){
  if(!['live','demo'].includes(mode)||resume&&!directory)throw Error('试用模式或原档案路径无效');
  if(!resume){
    const place=directory?path.resolve(directory):fs.mkdtempSync(path.join(os.tmpdir(),'lanxing-visit-'));
    if(directory)fs.mkdirSync(place,{mode:0o700});
    fs.writeFileSync(path.join(place,'visit.json'),JSON.stringify({schema,mode}),{flag:'wx',mode:0o600});
    return {place,visit:1,gap:0};
  }
  const place=path.resolve(directory),meta=JSON.parse(fs.readFileSync(path.join(place,'visit.json'),'utf8'));
  if(meta.schema!==schema||meta.mode!==mode)throw Error('试用档案或运行模式不一致');
  const last=rows(events(place)).at(-1);
  if(last?.event!=='end')throw Error('上次试用记录不完整，请保留原档');
  const gap=Date.now()-Date.parse(last.utc);
  if(!Number.isSafeInteger(gap)||gap<0)throw Error('本地时钟或上次结束时间无效');
  return {place,visit:last.visit+1,gap};
}
class Visit{
  constructor({mode='demo',directory,resume=false,display,model}={}){
    const {place,visit,gap}=prepare(mode,directory,resume);
    this.directory=place;this.visit=visit;this.display=display;
    this.clock=()=>performance.now();this.pending=Promise.resolve();this.count=0;
    this.model=model??(mode==='demo'?demo():new Luna());
    this.h=new Journey({model:this.model,mode:'full',directory:path.join(place,'drive'),resume});
    const h=this.h;
    try{
      if(resume){
        if(h.state()!==null)throw Error('上次试用未关机');
        for(let left=gap;left>0;left-=604800000)feed(h,'advance',Math.min(left,604800000));
        feed(h,'power',{mode:'on'});
      }
      this.log('start',{mode,gap,open:h.vault.db.prepare("SELECT max(seq) AS n FROM audit WHERE event='open'").get().n});
    }catch(e){h.vault.close();throw e;}
  }
  log(event,props){append(events(this.directory),{visit:this.visit,event,utc:stamp(),...props});}
  submit(text,started=this.clock()){
    if(this.stopping)throw Error('本次试用已结束');
    const turn=++this.count;
    this.log('input',{turn,text,manual:text.startsWith('/')});
    this.pending=this.pending.then(()=>this.run(turn,text,started));
    return this.pending;
  }
  async run(turn,text,started){
    const h=this.h,from=tail(h.vault)+1;
    let status='cancelled';
    const elapsed=()=>Math.round(this.clock()-started);
    const show=async(who,words)=>{
      if(this.cancelled)return;
      await this.display(who+'　'+words);
      this.log('display',{turn,who,words,elapsed:elapsed()});
    };
    try{
      if(this.cancelled)return;
      if(text.startsWith('/')){
        if(text==='/car')await show('中控',panel(h)+controls);
        else{
          const temp=text.match(/^\/temp\s+([0-9]{2}(?:\.5)?)$/);
          const r=temp?h.feed('climate',{left:+temp[1],sync:false}):
            ['/play','/pause'].includes(text)?h.feed('media',{action:text.slice(1)}):null;
          if(r?.ok)feed(h,'advance',500);
          await show('中控',r?.ok?panel(h):r?.message||controls);
        }
        status='manual';return;
      }
      feed(h,'utterance',{text,seat:0});
      status='silent';
      // All pending segments from this text turn are presented serially.
      // Simulator time and wall time are separate. No real microphone.
      while(!this.cancelled){
        const r=await h.service();
        if(this.cancelled||r.op==='interrupted'){status='cancelled';break;}
        if(r.op==='quiet'){
          if(h.state().reports.some(j=>j.state==='waiting')){
            feed(h,'advance',1200);
            if(!h.state().reports.some(j=>j.state==='waiting'))continue;
          }
          break;
        }
        const ref=h.road.state.voice?.ref;
        if(!ref)break;
        play(h);
        for(const e of h.road.ports.observe().events){
          if(e.ref===ref&&e.name==='speech.output.progress'&&!e.data.muted&&!e.data.segment_muted){
            await show('澜行',e.data.completed_segments.at(-1));
            status='displayed';
          }
        }
      }
    }catch(e){
      status=this.cancelled?'cancelled':'failed';
      if(!this.cancelled)await show('系统','这次没有完成。');
    }finally{
      this.log('result',{turn,from,to:tail(h.vault),elapsed:elapsed(),status:this.cancelled?'cancelled':status});
    }
  }
  finish(cancel=false){
    if(cancel&&!this.summary){
      this.cancelled=true;this.h.active?.controller.abort();
    }
    return this.stopping??=this.close();
  }
  async close(){
    try{
      await this.pending;
      if(this.h.state())feed(this.h,'power',{mode:'off'});
    }finally{await this.h.close();}
    this.summary={visit:this.visit,status:this.cancelled?'cancelled':'completed',inputs:this.count};
    this.log('end',this.summary);
    return this.summary;
  }
  saveFeedback(text=null,followup=null){
    if(!this.summary||this.saved)throw Error('每趟试用结束后只记录一次反馈');
    if(this.cancelled&&(text!==null||followup!==null))throw Error('退出后不收集反馈');
    const status=text?.trim()||followup?.trim()?'provided':text===null&&followup===null?'not_collected':'skipped';
    append(responses(this.directory),{visit:this.visit,status,text,followup});this.saved=true;
  }
}
function review(place,details=false){
  const report=[],lines=rows(events(place)),feedback=rows(responses(place));
  if(!lines.length)throw Error('未找到试用记录');
  const db=details?new DatabaseSync(path.join(place,'drive','drive.sqlite'),{readOnly:true}):null;
  try{
    for(const line of lines){
      const mark=line.visit+'.'+line.turn;
      if(line.event==='start')report.push('第 '+line.visit+' 趟'+(line.mode==='demo'?'（离线演练）':''));
      if(line.event==='input')report.push([mark,line.manual?'手动':'主驾',line.text].join('　'));
      if(line.event==='display')report.push([mark,line.who,line.words].join('　'));
      if(line.event==='result'&&details){
        const trace=db.prepare('SELECT seq,event,content FROM audit WHERE seq BETWEEN ? AND ? ORDER BY seq').all(line.from,line.to);
        const trail=trace.flatMap(t=>{
          const r=JSON.parse(t.content);
          if(t.event==='request')return ['请求 '+t.seq+' '+(r.thread?'续聊':'新窗')+'，补入 '+r.shown.join(',')];
          if(t.event==='tool')return [r.name+(r.result.ok?' 成功':' 未成功')];
          if(t.event==='playback')return [r.voice.trigger.reason+(r.complete?' 播完':' 中断')];
          return [];
        });
        report.push(mark+'　'+line.status+'　'+line.elapsed+' ms　'+trail.join(' / '));
      }
      if(line.event==='end'){
        const f=feedback.find(row=>row.visit===line.visit);
        if(!line.inputs)report.push('这一趟没有输入。');
        if(line.status==='cancelled')report.push('提前退出。');
        if(f?.text)report.push('回访　'+f.text);
        if(f?.followup)report.push('最后怎样　'+f.followup);
        if(!f||f.status!=='provided')report.push(f?.status==='skipped'?'跳过回访。':'未收集回访。');
      }
    }
    if(lines.at(-1).event!=='end')report.push('记录未完整结束。');
    return report.join('\n');
  }finally{db?.close();}
}
async function main(args){
  const [op,arg,...more]=args,loc=arg?.match(/^--(new|resume)=(.+)$/);
  if(['--blind','--detail'].includes(op)&&arg&&!more.length)return console.log(review(path.resolve(arg),op==='--detail'));
  if(!['--demo','--live'].includes(op)||more.length||arg&&!loc)
    return console.log('node journey/visit.cjs --demo|--live [--new=新目录|--resume=原目录]  或  --blind|--detail 目录');
  const visit=new Visit({mode:op.slice(2),directory:loc?.[2],resume:loc?.[1]==='resume',
    display:s=>new Promise((resolve,reject)=>process.stdout.write(s+'\n',e=>e?reject(e):resolve()))});
  console.log(op==='--demo'?'离线演练，回复为固定文字。':'文字试用会联网。请只说虚构内容。对话、车况、操作和反馈会保存在本机。');
  console.log('可以聊天、办事，或者什么都不做。/car 看中控，/quit 结束，/exit 直接退出。');
  await interact(visit);
  console.log('本次档案　'+visit.directory);
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={Visit,review};
