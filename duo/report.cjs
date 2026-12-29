'use strict';
// Rebuild the human-readable record solely from one owned simulator database.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Vault}=require('./vault.cjs');
const {Cabin}=require('./cabin.cjs');
const {verify}=require('./isolated.cjs');
const clean=s=>String(s??'').replace(/[\r\n]+/g,' ').replace(/[\\`*_<>[\]|]/g,'\\$&');
const block=value=>'\n    '+String(value).replace(/\n/g,'\n    ')+'\n';
function inspect(directory) {
  const v=new Vault(directory,{resume:true});
  try{
    const trace=[...v.trace()],cabin=new Cabin(v.get('cabin'));
    const car=cabin.state(),owners=v.summary(),sessions=new Map(),steps=[];
    const byRun=new Map(), prior=new Map();
    let setup;
    for(const e of trace) {
      if(e.event==='open')setup=e;
      if(e.event==='request') {
        assert(setup&&['main','side'].includes(e.role));
        assert.equal(e.role,e.kind==='side'?'side':'main');
        const input=JSON.parse(e.prompt);
        const records=e.kind==='side'?input.这次新增的共同经历:input.共同经历?.本次补入||[];
        assert.deepEqual(records.map(r=>r[0]),e.shown);
        assert(e.shown.every(n=>n<=e.bound));
        const item={request:e,setup,tools:[],previous:e.thread?[...(prior.get(setup.seq+'/'+e.thread)||[])]:[]};
        steps.push(item);byRun.set(e.seq,item);
      }
      if(e.event==='tool'){
        const item=byRun.get(e.run);assert(item);
        assert(item.setup.tools[item.request.kind].some(t=>t.name===e.name));
        if(e.name==='read_history'&&e.result.ok)assert(e.result.rows.every(r=>r[0]<=item.request.bound));
        item.tools.push(e);
      }
      if(e.event==='answer') {
        const item=byRun.get(e.run);assert(item);item.answer=e.answer;
        const a=e.answer,id=a.thread,session=item.setup.seq+'/'+id;
        if(item.setup.driver==='Luna'){
          verify(a.meta);
          assert.equal(a.meta.threadId,id);
          assert.equal(a.meta.role,item.request.role);
        }
        if(item.request.thread){
          assert.equal(item.request.thread,id);
          assert.equal(sessions.get(session),e.owner);
          assert.equal(e.kind,'main');
        } else assert(!sessions.has(session));
        sessions.set(session,e.owner);
        prior.set(session,item.previous.concat(e.run));
      }
      if(e.event==='request-error')byRun.get(e.run).error=e;
      if(e.event==='speech'||e.event==='published'){
        const item=byRun.get(e.run);assert(item?.answer);
        assert.equal(item.request.role,e.event==='speech'?'main':'side');
        if(e.event==='published')assert.equal(e.book.through,item.request.bound);
        item.done=e;
      }
    }
    const completed=steps.filter(x=>x.done).length;
    return {trace,car,owners,steps,byRun,completed,threads:sessions.size,simulation:cabin.audit()};
  } finally {v.close();}
}
function markdown(r) {
  const info=r.trace.filter(e=>e.event==='open').at(-1);
  const heading=info.driver==='Luna'?info.options.model+' '+info.options.config.model_reasoning_effort:'离线测试替身';
  const lines=['# 澜行 · 一次试驾','',heading+' · '+r.completed+' 轮交互或整理 · '+r.threads+' 个有回复的模型线程','',
    '按时间查看。模型收到的原始输入、动态工具参数和回执都在 [trace.jsonl](./trace.jsonl)。模拟器事件在 [vehicle.json](./vehicle.json)。脚本标题、检查要点与全车日志仅供实验者查看。',''];
  for(const e of r.trace) {
    if(e.event==='open'){
      lines.push('## '+(e.resume?'接续试驾':'开始试驾')+' · '+e.at.profile,'',
        '新窗口取最近 '+e.settings.recent+' 条，最多用 '+e.settings.window+' 轮。每页 '+e.settings.page+' 条。','');
    } else if(e.event==='prefix'){
      lines.push('**复用既有经历**　从 [之前的试驾](../'+encodeURIComponent(e.source)+'/复查.md) 重放了 '+e.rows.length+' 条记录。以下只计新请求。','');
    } else if(e.event==='control') {
      lines.push('**座舱**　'+clean(e.result?.message??'结束短期上下文'),'');
      for(const t of e.result?.spoken||[])lines.push('**到站播报**　'+clean(t),'');
    } else if(e.event==='request'){
      const item=r.byRun.get(e.seq);
      const a=item.answer,usage=a?.usage;
      const input=JSON.parse(e.prompt);
      const label=e.kind==='side'?'空档整理':e.kind==='once'?'单次对话，仅留实验记录':e.thread?'接着聊':'新窗口';
      lines.push('### '+label+' · '+e.owner+' · 请求 '+e.seq,'');
      if(e.role==='main')lines.push('**主驾**　'+clean(input.主驾现在说),'');
      if(item.previous.length)lines.push('同一线程沿用了请求 '+item.previous.join('、')+' 中的对话及工具回执。','');
      const supplement=e.shown.length?'#'+e.shown.join('、#'):'无';
      const looked=item.tools.filter(t=>t.name==='read_history').flatMap(t=>t.result.rows||[]).map(y=>'#'+y[0]);
      const parts=['本轮补入 '+supplement,'笔记第 '+e.revision+' 版'+(input.自己的笔记||input.上次整理?'已附':'沿用'),
        '自选回看 '+(looked.join('、')||'无')];
      lines.push(parts.join(' · '),'');
      for(const t of item.tools)lines.push('- '+t.name+' '+clean(JSON.stringify(t.args))+' · '+(t.result.ok?'成功':'失败'));
      if(item.tools.length)lines.push('');
      if(item.done?.event==='published'){
        lines.push('**更新后的近况，仅供自己看**',block(item.done.book.brief));
        for(const note of item.done.book.notes)lines.push('- '+clean(note.key)+'　'+clean(note.text));
        lines.push('');
      } else if(item.done?.receipt)lines.push('**澜行**　'+clean(item.done.receipt.completed?a.text:item.done.receipt.message),'');
      else lines.push('此次没有交付。'+clean(item.error?.error),'');
      if(usage)lines.push('输入 '+(usage.input??'未知')+' · 其中缓存 '+(usage.cached??'未知')+' · 输出 '+(usage.output??'未知'),'');
      lines.push('<details><summary>本次实际追加的模型输入与回执</summary>','',block(JSON.stringify(input,null,2)));
      if(item.tools.length)lines.push('模型请求工具后收到的结果',block(JSON.stringify(item.tools.map(t=>({name:t.name,result:t.result})),null,2)));
      lines.push('</details>','');
    }
  }
  return lines.join('\n');
}
function writeReport(directory){
  const r=inspect(directory);
  const out=(file,data)=>fs.writeFileSync(path.join(directory,file),data);
  out('trace.jsonl',r.trace.map(t=>JSON.stringify(t)).join('\n')+'\n');
  out('vehicle.json',JSON.stringify(r.simulation,null,2)+'\n');
  out('复查.md',markdown(r));
  return r;
}
if(require.main===module){
  if(!process.argv[2])throw Error('请指定试驾目录');
  const directory=path.resolve(process.argv[2]);
  const r=process.argv.includes('--export')?writeReport(directory):inspect(directory);
  console.table(r.steps.map(s=>({run:s.request.seq,mode:s.request.kind,reused:!!s.request.thread,
    shown:s.request.shown.join(','),tools:s.tools.map(t=>t.name).join(','),done:!!s.done,
    input:s.answer?.usage?.input,output:s.answer?.usage?.output,cached:s.answer?.usage?.cached})));
}
module.exports={inspect,markdown,writeReport};
