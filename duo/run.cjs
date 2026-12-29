'use strict';
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const {randomUUID}=require('node:crypto');
const {Pilot}=require('./pilot.cjs');
const {settings}=require('./memory.cjs');
const {MODEL,EFFORT}=require('./isolated.cjs');

const root=path.join(require('node:os').homedir(),'.persistentpilot','duo');
function nextDirectory(label='live') {
  const utc=new Date().toISOString().replace(/[-:]/g,'').slice(0,15);
  return path.join(root,utc+'Z-'+label+'-'+randomUUID().slice(0,6));
}
function parse(argv) {
  let drive=null,resume=null,station=false;
  const config={};
  for(const arg of argv) {
    if(arg==='--station')station=true;
    else if(arg.startsWith('--resume='))resume=path.resolve(arg.slice('--resume='.length));
    else if(arg.startsWith('--')&&arg.includes('=')){
      const [k,v]=arg.slice(2).split('=');
      if(!/^[0-9]+$/.test(v)||!['recent','window','page','idleMs','inputLimit'].includes(k))throw Error('未知参数 '+arg);
      config[k]=Number(v);
    } else if(!drive&&/^[a-z][a-z0-9_-]{0,30}$/.test(arg))drive=arg;
    else throw Error('未知选项 '+arg);
  }
  if(station&&(drive||resume))throw Error('固定试驾目录不能与其他试驾混用');
  if(drive&&resume)throw Error('脚本试驾需要独立目录');
  if(drive)config.idleMs=0;
  settings(config);
  return {drive,resume,config,station};
}
function fixture(name) {
  if(!/^[a-z][a-z0-9_-]{0,30}$/.test(name))throw Error('无效试驾名');
  const source=JSON.parse(fs.readFileSync(path.join(__dirname,'drives',name+'.json'),'utf8'));
  if(!Array.isArray(source.steps)||source.steps.length>100)throw Error('试驾步骤有误');
  return source;
}
function show(r) {
  if(r.op==='say'||r.op==='once')console.log('澜行　'+(r.text||r.message));
  else if(r.op==='rest')console.log('  [整理] '+(r.skipped||('第 '+r.revision+' 版，读至 #'+r.through)));
  else {
    console.log('  [座舱] '+(r.message||r.op));
    for(const s of r.spoken||[])console.log('澜行　'+s);
  }
}
function status(p) {
  const {car,live,book,entries,reminders}=p.state();
  console.log('  '+[car.profile,car.clock,car.locationName,'主驾 '+car.climate.left+'℃',
    '第 '+car.boot+' 次开机','本窗 '+(live?.turns??0)+' 轮','整理进度 '+book.through+'/'+entries,
    '待提醒 '+reminders.filter(x=>x.status==='pending').length].join(' · '));
}
const help=[
  '直接输入虚构发言。/once 内容 只留实验档案，使用独立的只读临时对话。',
  '/rest 空档整理    /window 换窗    /restart 重启    /switch 苏晴 换驾',
  '/advance 30 推进分钟    /arrive office 模拟抵达    /state 车况',
  '/context 主对话最近一次输入及回执    /book 副脑笔记    /retry 重试未答发言    /quit 保存后退出'
].join('\n');
function command(text) {
  if(!text.startsWith('/'))return {op:'say',text};
  const [,op,a='']=text.match(/^\/(\S+)\s*([\s\S]*)$/)||[];
  if(op==='once')return {op,text:a};
  if(op==='advance')return {op,ms:Number(a)*60000};
  if(op==='arrive')return {op,id:a};
  if(op==='switch')return a?{op,profile:a}:{op};
  if(!['state','rest','help','window','restart','book','context','retry','quit'].includes(op)||a)throw Error('输入 /help 看操作');
  return {op};
}
function failure(e) {
  console.error('本次未完成',e.code||e.name,e.message);
  if(e.effects?.length)console.error('有模拟操作已生效，请先核对回执，不自动重试。',e.effects);
}
async function interact(p) {
  status(p);
  console.log(help);
  const rl=readline.createInterface({input:process.stdin,output:process.stdout,crlfDelay:Infinity});
  rl.on('SIGINT',()=>rl.close());
  rl.setPrompt('你　');
  rl.prompt();
  try {
    for await(const raw of rl) {
      const s=raw.trim();
      try {
        if(s){
          const step=command(s);
          if(step.op==='quit')break;
          else if(step.op==='help')console.log(help);
          else if(step.op==='state')status(p);
          else if(step.op==='book')console.log(JSON.stringify(p.state().book,null,2));
          else if(step.op==='context'){
            const view=p.vault.lastMain(p.state().car.profile);
            console.log(view?JSON.stringify(view,null,2):'当前主驾还没有普通对话。');
          }
          else if(step.op==='rest') {
            // Keep input open. The next foreground command can preempt this pass.
            void p.rest().then(r=>{show(r);if(!rl.closed)rl.prompt(true);},failure);
          } else show(await p.step(step));
        }
      }catch(e){failure(e);}
      if(!rl.closed)rl.prompt();
    }
  }finally{rl.close();}
}
async function run(argv) {
  if(argv[0]!=='--live')argv=['--help'];else argv=argv.slice(1);
  if(argv.includes('--help')){console.log('node duo/run.cjs --live [outing | --station | --resume=目录] [--recent=4] [--window=12] [--idleMs=60000]\n'+help);return;}
  const retry=argv.includes('--retry');
  const {drive,resume,config,station}=parse(argv.filter(a=>a!=='--retry'));
  if(retry&&!resume)throw Error('--retry 需明确指定 --resume 目录');
  const script=drive&&fixture(drive);
  const directory=station?path.join(root,'手动试驾'):resume||nextDirectory(drive||'live');
  console.log('澜行 · 模拟试驾   '+MODEL+' '+EFFORT+'   本机 Codex CLI');
  console.log('仅使用虚构内容。发言、回执和笔记将保存至本机，模型输入会通过现有登录发送。');
  console.log(directory);
  const p=new Pilot({model:new (require('./luna.cjs').Luna)(),directory,resume:!!resume||station&&fs.existsSync(path.join(directory,'drive.sqlite')),config,notify:ev=>{
    if(drive&&ev.event==='tool')console.log('  '+ev.name+(ev.ok?' ✓':' 未完成'));
    if(ev.event==='idle-error')console.error('后台整理未完成，保留旧版。',ev.error);
  }});
  try {
    if(retry)return show(await p.step({op:'retry'}));
    if(!script)return await interact(p);
    // No future step, title or scoring hint is passed to either role.
    p.vault.log('fixture',{name:drive,source:script});
    for(const [i,step] of script.steps.entries()){
      console.log((i+1)+'/'+script.steps.length,step.text?'主驾　'+step.text:step.op);
      const r=await p.step(step);
      show(r);
      if(!r.ok)throw Error('试驾步骤未完成 '+step.op);
    }
    status(p);
  }finally{
    await p.close();
    const {writeReport}=require('./report.cjs');
    const r=writeReport(directory);
    console.log('已记录 '+r.completed+' 轮。离线查看 '+path.join(directory,'复查.md'));
  }
}
if(require.main===module)run(process.argv.slice(2)).catch(e=>{failure(e);process.exitCode=1;});
module.exports={run,parse,command,fixture,nextDirectory,root};
