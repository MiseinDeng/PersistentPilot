'use strict';
// Independent storage experiment. No model process, no login, no full logs from a vehicle.
const assert=require('node:assert/strict');
const {Vault,emptyBook}=require('../../duo/vault.cjs');
const {useMemory}=require('../../duo/memory.cjs');
const sizes=[730,7300,73000,365000],runs=21;
const queries={latest:{},common:{contains:'我'},early:{contains:'搬到'},absent:{contains:'搬家前'},known:{from:1,to:1}};
const owner='虚构甲',other='虚构乙';
const seed=require('../compaction/story.cjs').cases()[0].rows.slice(0,2).map(r=>r[3]);
const lines=[1,2,3].flatMap(i=>require('../compaction/inputs/open'+i+'.json')).flatMap(s=>s.trips.flat(2));
assert(lines.every(x=>typeof x==='string'&&!x.includes('搬到')&&!x.includes('搬家前')));
assert(seed[0].includes('搬到')&&!seed[0].includes('搬家前'));
const median=xs=>xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
function setup(){
  const v=new Vault();
  // Insert the same rows through a reused statement. Setup time is excluded.
  const sql=v.db.prepare('INSERT INTO history(owner,n,at,boot,who,text) VALUES(?,?,?,?,?,?)');
  v.transaction(()=>{
    for(let n=1;n<=sizes.at(-1);n++){
      const text=n<=2?seed[n-1]:lines[(n-3)%lines.length];
      sql.run(owner,n,n*1000,1,n%2?'主驾':'澜行',text);
    }
    sql.run(owner,sizes.at(-1)+1,0,1,'主驾','边界外 搬家前 搬到');
    sql.run(other,1,0,1,'主驾','其他账号 搬家前 搬到');
  });
  return v;
}
function query(v,bound,name){
  return useMemory({vault:v,owner,bound,role:'once',book:emptyBook(),page:20},'read_history',queries[name]);
}
function check(v,n){
  const results=Object.fromEntries(Object.keys(queries).map(k=>[k,query(v,n,k)]));
  assert.deepEqual(results.known,results.early);
  assert.deepEqual(results.known.rows,[[1,1000,'主驾',seed[0]]]);
  assert.equal(results.latest.rows.at(-1)[0],n);
  assert.equal(results.absent.rows.length,0);
  for(const key of ['latest','common']){
    assert.equal(results[key].rows.length,20);assert(results[key].more);
  }
  assert.equal(v.history(other,{from:1,to:1}).rows[0].text,'其他账号 搬家前 搬到');
  return results;
}
function trace(points){
  const v=setup();let count=0;
  try{
    v.db.function('instr',{deterministic:true},(text,needle)=>{
      count++;
      const found=text.indexOf(needle);
      return found<0?0:Array.from(text.slice(0,found)).length+1;
    });
    for(const point of points){
      const n=point.n;
      point.filters={};
      for(const key of Object.keys(queries)){
        count=0;
        const r=query(v,n,key);
        assert.deepEqual(r,point.after[key]);
        point.filters[key]=count;
      }
      assert.equal(point.filters.early,n);
      assert.equal(point.filters.absent,n);
      assert.equal(point.filters.known,1);
      assert.equal(point.filters.latest,21);
      delete point.after;
    }
  }finally{v.close();}
}
module.exports={seed,lines,owner,other,setup,queries,query,check,trace,sizes,median,runs};
