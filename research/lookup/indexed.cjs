'use strict';
// Read-only index for one owner's fixed synthetic archive. The real adapter is unchanged.
const assert=require('node:assert/strict');
const {owner,other}=require('./cases.cjs');
const expand=s=>'|'+Array.from(s).join('|')+'|';
const phrase=s=>'"'+s.replaceAll('"','""')+'"';
function bytes(db){
  const page=db.prepare('PRAGMA page_size').get().page_size;
  return page*db.prepare('PRAGMA page_count').get().page_count;
}
function build(v){
  const {db}=v;
  const old=bytes(db);
  const start=process.hrtime.bigint();
  db.function('expand',{deterministic:true},expand);
  db.exec("CREATE VIRTUAL TABLE grams USING fts5(line, content='', tokenize='trigram case_sensitive 1')");
  db.prepare('INSERT INTO grams(rowid,line) SELECT n,expand(lower(text)) FROM history WHERE owner=? ORDER BY n').run(owner);
  const buildNs=Number(process.hrtime.bigint()-start);
  const size=bytes(db);
  const adapter={history(account,opts){
    const {from,to,contains='',limit,newest}=opts;
    if(account!==owner||!contains||contains.includes('\0'))return v.history(account,opts);
    const order=newest?'DESC':'ASC';
    const sql='SELECT h.n,h.at,h.boot,h.who,h.text FROM grams AS g CROSS JOIN history AS h '+
      'WHERE grams MATCH ? AND g.rowid BETWEEN ? AND ? AND h.owner=? AND h.n=g.rowid '+
      'AND instr(lower(h.text),lower(?))>0 ORDER BY g.rowid '+order+' LIMIT ?';
    const text=db.prepare('SELECT lower(?) AS q').get(contains).q;
    const rows=db.prepare(sql).all(phrase(expand(text)),from,to,account,contains,limit+1);
    const more=rows.length>limit;
    if(more)rows.pop();
    if(newest)rows.reverse();
    return {rows:rows.map(r=>({...r})),more};
  }};
  return {adapter,buildNs,baseBytes:old,indexBytes:size-old};
}
function edges(){
  const {Vault}=require('../../duo/vault.cjs');
  const v=new Vault(),words=['A|b|C','自带"引号"，啊。','aBC','abcde','我想 | 一起走','🍵和🍊','今天 ABC 吗','ok'];
  try{
    const ins=v.db.prepare('INSERT INTO history(owner,n,at,boot,who,text) VALUES(?,?,?,?,?,?)');
    for(const person of [owner,other])for(let n=1;n<=32;n++)
      ins.run(person,n,n*20,1,'主驾',person+words[n%words.length]);
    const {adapter}=build(v);
    let checks=0;
    for(const who of [owner,other])for(const contains of ['','a','ABC','ab','|b|','|','🍵','"引号"','，','啊。','我想','不存在','虚构乙','A|B|C','| ','"','今天 ABC 吗','ok'])
      for(const newest of [true,false])for(const [from,to] of [[1,32],[7,22],[9,9]]){
        const opts={from,to,newest,contains,limit:2};
        assert.deepEqual(adapter.history(who,opts),v.history(who,opts));
        checks++;
      }
    return checks;
  }finally{v.close();}
}
module.exports={build,edges};
