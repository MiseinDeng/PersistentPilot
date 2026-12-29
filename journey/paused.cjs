'use strict';
// A paused report is inert. Store older inert work separately, without
// asserting that the request has expired or that a person wants to resume.
class Paused {
  constructor(vault,limit) {
    if(!Number.isSafeInteger(limit)||limit<1)throw Error('暂存数量应为正整数');
    this.db=vault.db;
    this.limit=limit;
    this.db.exec('CREATE TABLE IF NOT EXISTS paused(owner TEXT, grant_key TEXT, serial INTEGER, body TEXT, PRIMARY KEY(owner,grant_key,serial))');
    this.save=this.db.prepare('INSERT INTO paused VALUES (?,?,?,?)');
    this.list=this.db.prepare('SELECT serial,body FROM paused WHERE owner=? AND grant_key=? AND serial<? ORDER BY serial DESC LIMIT ?');
    this.find=this.db.prepare('SELECT body FROM paused WHERE owner=? AND grant_key=? AND serial=?');
    this.count=this.db.prepare('SELECT count(*) AS n FROM paused WHERE owner=? AND grant_key=?');
    this.take=this.db.prepare('DELETE FROM paused WHERE owner=? AND grant_key=? AND serial=?');
  }
  key(profile,user){return [profile,JSON.stringify(user.grant??null)];}
  park(profile,user){
    const candidates=user.reports.filter(j=>j.grant===user.grant&&j.state==='ready'&&j.attempted&&j.ids?.length);
    if(candidates.length<=this.limit)return;
    candidates.sort((a,b)=>(a.heldAt??0)-(b.heldAt??0)||a.createdAt-b.createdAt);
    const move=new Set(candidates.slice(0,-this.limit)),key=this.key(profile,user);
    for(const j of move)this.save.run(...key,Number(j.id.slice(1)),JSON.stringify(j));
    user.reports=user.reports.filter(j=>!move.has(j));
  }
  size(profile,user){return this.count.get(...this.key(profile,user)).n;}
  read(profile,user,before){
    const rows=this.list.all(...this.key(profile,user),before||Number.MAX_SAFE_INTEGER,9);
    return {ok:true,reports:rows.slice(0,8).map(({body})=>{
      const j=JSON.parse(body);
      return {id:j.id,query:j.query,when:j.when,state:'paused',remaining:j.ids.length,createdAt:j.createdAt,heldAt:j.heldAt};
    }),next:rows[8]?rows[7].serial:null};
  }
  // Called only within the foreground tool transaction. Do not surface
  // paused work owned by a different profile or authorization generation.
  restore(profile,user,id){
    if(!/^q[1-9][0-9]*$/.test(id)||!Number.isSafeInteger(Number(id.slice(1))))return false;
    const key=[...this.key(profile,user),Number(id.slice(1))];
    const item=this.find.get(...key);
    if(!item)return false;
    const j=JSON.parse(item.body);
    if(j.id!==id||j.grant!==user.grant||j.state!=='ready'||!j.attempted||!j.ids?.length)
      throw Error('暂停项与原始授权或进度不符');
    user.reports.push(j);
    this.take.run(...key);
    return true;
  }
}
module.exports={Paused};
