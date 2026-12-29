'use strict';
// Public archive, parsed one batch at a time. Reading never runs the stored prompts.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib'),{createHash}=require('node:crypto');
const manifest=require('./manifest.json');
const names=Object.keys(manifest.groups);
function group(name){
  assert(names.includes(name),'Unknown group. Try --list.');
  const spec=manifest.groups[name];
  const input=fs.readFileSync(path.join(__dirname,'records',name+'.jsonl.gz'));
  const bytes=gunzipSync(input,{maxOutputLength:spec.bytes});
  assert.equal(bytes.length,spec.bytes,name);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),spec.sha256,name+' content digest');
  const rows=bytes.toString('utf8').trimEnd().split('\n').map(x=>JSON.parse(x));
  assert.equal(rows.length,spec.count);
  return rows;
}
function verify(){
  const sessions=new Set(),turns=new Set();
  let calls=0,partial=0,unknown=0;
  for(const name of names){
    const meta=manifest.groups[name],rows=group(name);
    const refs=new Map(rows.map(r=>[r.key,r]));
    assert.equal(refs.size,rows.length,'Duplicate key in '+name);
    const here=new Set();
    let tools=0,short=0;
    for(const r of rows){
      const {session,turn,key,request,answer,connection}=r;
      assert(/^t\d{5}$/.test(turn)&&!turns.has(turn),name+' '+key);
      turns.add(turn);
      if(session){
        assert(/^s\d{5}$/.test(session));
        sessions.add(session);here.add(session);
      }else unknown++;
      if(connection?.reason==='continue'){
        assert(connection.previous&&session);
        const prev=key.slice(0,key.lastIndexOf('/')+1)+connection.previous;
        assert.equal(refs.get(prev)?.session,session,key+' previous thread');
      }
      assert.equal(typeof request.prompt,'string');assert.equal(typeof answer.text,'string');
      for(const n of Object.values(answer.usage))assert(n===null||Number.isSafeInteger(n)&&n>=0);
      if(r.promptOnly)short++;
      else{
        assert.equal(typeof request.instructions,'string');
        assert(Array.isArray(request.tools)&&['main','side'].includes(request.role));
      }
      for(const c of r.calls){
        assert(typeof c.name==='string'&&Object.hasOwn(c,'args')&&Object.hasOwn(c,'result'));
        if(!r.promptOnly)assert(request.tools.some(t=>t.name===c.name),key+' undeclared tool');
        tools++;
      }
    }
    assert.equal(here.size,meta.sessions);
    assert.equal(rows.length,meta.turns);
    assert.equal(tools,meta.calls);assert.equal(short,meta.promptOnly);
    calls+=tools;partial+=short;
  }
  assert.equal(turns.size,manifest.turns);assert.equal(sessions.size,manifest.sessions);
  return {groups:names.length,turns:turns.size,knownSessions:sessions.size,missingSession:unknown,calls,promptOnly:partial};
}
function main([mode,name,arg]){
  switch(mode){
    case '--verify':console.log(verify());break;
    case '--list':case undefined:
      if(name)console.log(group(name).map(r=>r.key).join('\n'));
      else console.table(names.map(group=>{
        const {count,sessions,calls,promptOnly}=manifest.groups[group];
        return {group,count,sessions,calls,promptOnly};
      }));
      break;
    case '--show':{
      const r=group(name).find(r=>r.key===arg);
      assert(r,'Unknown key. Use --list GROUP.');
      console.log(JSON.stringify(r,null,2));
      break;
    }
    case '--find':{
      assert(arg,'Supply a literal text fragment.');
      for(const r of group(name))if(JSON.stringify(r).includes(arg))
        console.log(r.key,r.session??'?',r.answer.text.replace(/\s+/g,' ').slice(0,80));
      break;
    }
    case '--export':for(const r of group(name))console.log(JSON.stringify(r));break;
    default:throw Error('Use --verify, --list [GROUP], --show GROUP KEY, --find GROUP TEXT or --export GROUP');
  }
}
if(require.main===module)main(process.argv.slice(2));
module.exports={group,verify,names};
