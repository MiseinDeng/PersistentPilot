'use strict';
const assert=require('node:assert/strict');
const {id,plan}=require('./design.cjs');
const {hash,replay,summary,report}=require('./engine.cjs');

function verify(items,expected){
  const data=replay(items);
  assert.equal(data.results.turns,expected.turns);
  assert.deepEqual(summary(data.analysis),expected.summary,'Published summary');
  assert.equal(hash(data.results),expected.results,'All original per-turn measurements');
  assert.equal(hash(data.analysis),expected.analysis,'Full historical analysis');
  return data;
}
function main(args){
  if(args[0]==='--list'){
    console.log(plan().filter(j=>j.q).map(id).sort().join('\n'));
    return;
  }
  const own=args[0]==='--file';
  let data;
  if(own){
    const {target,items}=require('./resample.cjs').readSample(args[1]);
    assert(target&&Array.isArray(items));
    data=replay(items,target);
    args=args.slice(2);
  }else{
    data=verify(require('./answers.json'),require('./verified.json'));
  }
  if(!args.length)return report(data);
  const [mode,key]=args;
  if(mode==='--trace'){
    console.log(JSON.stringify(require('./trace.cjs').trace(data,key),null,2));
  }else if(mode==='--cost'){
    console.table(require('./trace.cjs').costs(data));
  }else if(mode==='--show'){
    const record=data.records.get(key);
    assert(record,'Unknown key. Use --list.');
    const row=data.results.rows.find(r=>r.key===key);
    console.log(JSON.stringify({...row,...record},null,2));
  }else if(mode==='--chain'){
    const row=data.results.rows.find(r=>r.key===key);
    assert(row,'Unknown key. Use --list.');
    const chain=[];
    for(let r=row;r;r=r.prev?data.results.rows.find(s=>s.key===r.prev):null){
      chain.unshift({key:r.key,page:r.page??r.score});
    }
    console.log(JSON.stringify(chain,null,2));
  }else if(mode==='--analysis'&&data.analysis){
    console.log(JSON.stringify(data.analysis,null,2));
  }else throw Error('Usage: node research/compaction/replay.cjs [--list | --file FILE] [--show KEY | --chain KEY | --trace KEY | --cost | --analysis]');
}
if(require.main===module)main(process.argv.slice(2));
module.exports={verify};
