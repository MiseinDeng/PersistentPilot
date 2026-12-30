'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const drivers=['lan','qiu','yu'];
const load=id=>require('./data/'+id+'.json');
const clocks=load('tokens').clocks;
const digest=b=>createHash('sha256').update(b).digest('hex');
const hash=x=>digest(JSON.stringify(x));
function check(bank){
  const text=x=>typeof x==='string'&&x.trim().length>0&&!/[\r\n]/u.test(x);
  const drive=d=>{
    assert.ok(Array.isArray(d)&&d.length>=3&&d.length<=5);
    for(const row of d)assert.ok(Array.isArray(row)&&row.length===2&&row.every(text));
  };
  assert.equal(bank.stories.length,8);assert.equal(bank.ordinary.length,8);
  for(const story of bank.stories){
    assert.ok(text(story.query)&&text(story.why));
    assert.equal(story.drives.length,3);story.drives.forEach(drive);
    assert.equal(story.pair.length,2);
    for(const [i,[d,n]] of story.pair.entries()){
      assert.equal(d,i===0?1:3);
      assert.ok(Number.isInteger(n)&&n>0&&n<=story.drives[d-1].length);
    }
  }
  bank.ordinary.forEach(drive);
}
const sortedSource=rows=>rows.map(r=>JSON.stringify(r.slice(2))).sort();
function make(bank){
  check(bank);
  const items=bank.stories.map((s,i)=>s.drives.map((drive,j)=>({drive,i,j})));
  const plain=bank.ordinary.map(drive=>({drive}));
  function timeline(name,sequence,only){
    const rows=[],days=[],targets=[];
    assert.equal(new Set(sequence).size,sequence.length);
    for(const [i,{drive}] of sequence.entries()){
      const ids=[];
      for(const pair of drive){
        const n=rows.length+1;ids.push(n);rows.push([n,i+1,...pair]);
      }
      days.push(ids);
    }
    for(const [i,story] of bank.stories.entries()){
      if(only!==undefined&&i!==only)continue;
      const ds=items[i].map(t=>sequence.indexOf(t)+1);
      assert.ok(ds[0]>0&&ds[0]<ds[1]&&ds[1]<ds[2]);
      const ids=story.pair.map(([d,n])=>days[ds[d-1]-1][n-1]);
      for(const [ix,id] of ids.entries()){
        const [d,n]=story.pair[ix];
        assert.deepEqual(rows[id-1].slice(2),story.drives[d-1][n-1]);
      }
      targets.push({story:i+1,ds,ids});
    }
    return {name,rows,days,targets};
  }
  const blocks=items.flatMap((v,i)=>[...v,plain[i]]);
  const spread=[0,1,2].flatMap(j=>items.map((_,i)=>items[(i+3*j)%8][j]));
  const woven=plain.flatMap((x,i)=>[...spread.slice(3*i,3*i+3),x]);
  const near=timeline('together',blocks),far=timeline('mixed',woven);
  assert.equal(far.days.length,32);assert.equal(near.days.length,32);
  assert.deepEqual(sortedSource(near.rows),sortedSource(far.rows));
  const equal=items.map(([a,b,c],i)=>{
    const k=woven.indexOf(c),past=woven.slice(0,k).filter(t=>t!==a&&t!==b);
    const test=timeline('matched'+(i+1),[...past,a,b,c],i);
    assert.equal(test.days.length,k+1);
    const today=far.days[k][0];
    assert.deepEqual(sortedSource(test.rows.slice(0,today-1)),sortedSource(far.rows.slice(0,today-1)));
    assert.deepEqual(test.rows.slice(today-1),far.rows.slice(today-1,far.days[k].at(-1)));
    assert.deepEqual(test.targets[0].ds,[k-1,k,k+1]);
    return test;
  });
  return [near,far,...equal];
}
function catalogue(){
  return drivers.flatMap(driver=>make(load(driver)).map(x=>({driver,...x,key:driver+'/'+x.name})));
}
const line=r=>JSON.stringify(r)+'\n';
const serialize=v=>v.rows.map(line);
module.exports={drivers,load,digest,hash,clocks,make,catalogue,line,serialize};
