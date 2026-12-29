'use strict';
// Optional sampling. The offline replay never loads an adapter.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {id,repeat}=require('./design.cjs');
const {select,prepare,encode,evaluate,hash,replay,report}=require('./engine.cjs');
const usage='node research/compaction/resample.cjs (--demo | --adapter=FILE | --live) (KEY | all) (NEW.jsonl | --resume=EXISTING.jsonl)';
function demo(){
  return {async generate({role,prompt,invoke}){
    if(role==='side'){
      const rows=await invoke('read_history',{from:1,to:1});
      return {text:rows.rows[0][3]};
    }
    // This deliberately weak fixture only understands a move and the phrase 回家.
    const info=JSON.parse(prompt);
    const move=/我从(.+?)搬到(.+?)了/.exec(info.交接材料);
    if(move&&info.主驾现在说.includes('回家')){
      const receipt=await invoke('set_destination',{name:move[2]});
      if(receipt.ok)return {text:'导航已开启。'};
    }
    return {text:'我不确定。'};
  }};
}
function adapter(mode){
  if(mode==='--demo')return demo();
  if(mode==='--live')return new (require('../../duo/luna.cjs').Luna)();
  if(mode.startsWith('--adapter=')&&mode.length>10)return require(path.resolve(mode.slice(10)));
  throw Error(usage);
}
function readSample(file){
  const raw=fs.readFileSync(file,'utf8');
  assert(raw.endsWith('\n'),'Incomplete sample. Keep a backup and restore the last complete JSONL line before resuming.');
  const lines=raw.trimEnd().split('\n').map(x=>JSON.parse(x));
  const [header,...items]=lines;
  assert.equal(header.format,'persistentpilot-sample-v1');
  assert.equal(typeof header.target,'string');
  return {...header,items};
}
async function sample(mode,target,out){
  const jobs=select(target),resume=out.startsWith('--resume=');
  const file=resume?out.slice(9):out;
  assert(file.endsWith('.jsonl'),usage);
  assert(mode==='--live'||mode==='--demo'||/^--adapter=.+/.test(mode),usage);
  const header={format:'persistentpilot-sample-v1',target,adapter:mode.split('=')[0]};
  if(mode.startsWith('--adapter='))header.source=hash(fs.readFileSync(path.resolve(mode.slice(10))));
  const items=[];
  if(resume){
    const saved=readSample(file);
    assert.equal(saved.target,target);
    assert.equal(saved.adapter,header.adapter);
    assert.equal(saved.source,header.source,'Adapter file changed');
    items.push(...saved.items);
  }else fs.writeFileSync(file,JSON.stringify(header)+'\n',{flag:'wx'});
  const pages={},rows=[];
  let model;
  try{
    for(const j of jobs){
      const p=prepare(j,pages);
      const saved=items[rows.length];
      let item;
      if(saved){
        assert.equal(id(j),saved.key);
        assert.equal(hash(p.request),saved.request,'Changed request');
        for(const c of saved.actions)p.env.invoke(c.name,c.args);
        item=encode(p,{text:saved.text,usage:saved.usage},saved.ms);
        assert.equal(item.execution,saved.execution,'Changed tool trace');
      }else{
        model??=adapter(mode);
        const started=Date.now();
        const response=await model.generate({...structuredClone(p.request),invoke:p.env.invoke});
        assert.equal(typeof response.text,'string');
        item=encode(p,response,Date.now()-started);
        if(response.thread!=null)await model.release(response.thread);
      }
      const {row}=evaluate(j,p,pages,saved??item);
      item.result=hash(row.score??row.page);
      if(saved)assert.equal(item.result,saved.result,'Changed handoff or score');
      else{
        fs.appendFileSync(file,JSON.stringify(item)+'\n');
        items.push(item);
      }
      rows.push(row);
      if(rows.length===288)jobs.push(...repeat(rows));
    }
  }finally{await model?.close?.();}
  return replay(readSample(file).items,target);
}
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length!==3){console.log(usage);if(args.length)process.exitCode=1;}
  else sample(...args).then(report).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={sample,readSample};
