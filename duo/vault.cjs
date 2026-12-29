'use strict';

// The cabin and research trace are privileged. Neither is a memory tool.
// Only history(owner, ...) and the owner's book are accessible to a model.
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');

const emptyBook = () => ({revision:0, through:0, brief:'', notes:[]});
const utc = () => new Date().toISOString();

class Vault {
  constructor(directory = null, {resume=false} = {}) {
    this.directory = directory && path.resolve(directory);
    const file = directory ? path.join(this.directory, 'drive.sqlite') : ':memory:';
    if (directory) {
      if (resume && !fs.existsSync(file)) throw Error('这里没有可接续的试驾');
      if (!resume) {
        fs.mkdirSync(this.directory, {recursive:true});
        fs.closeSync(fs.openSync(file, 'wx'));
      }
    }
    this.db = new DatabaseSync(file);
    try {
      this.db.exec('PRAGMA busy_timeout=750; PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL;');
      this.db.exec('BEGIN EXCLUSIVE; COMMIT;');
      if (!resume) this.db.exec(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, content TEXT NOT NULL);
        CREATE TABLE history (
          owner TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL,
          boot INTEGER NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL,
          PRIMARY KEY(owner,n)
        );
        CREATE TABLE book (owner TEXT PRIMARY KEY, content TEXT NOT NULL);
        CREATE TABLE audit (seq INTEGER PRIMARY KEY, utc TEXT NOT NULL, event TEXT NOT NULL, content TEXT NOT NULL);
        PRAGMA user_version=1;
      `);
      if (this.db.prepare('PRAGMA user_version').get().user_version !== 1) throw Error('试驾版本不匹配');
      if (resume && !this.get('cabin')) throw Error('没有有效的座舱存档');
    } catch (e) { this.db.close(); throw e; }
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const v = fn();
      this.db.exec('COMMIT');
      return v;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  get(key) {
    const row = this.db.prepare('SELECT content FROM meta WHERE key=?').get(key);
    return row && JSON.parse(row.content);
  }
  put(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(key,JSON.stringify(value));
  }
  book(owner) {
    const row = this.db.prepare('SELECT content FROM book WHERE owner=?').get(owner);
    return row ? JSON.parse(row.content) : emptyBook();
  }
  publish(owner, base, next) {
    if (this.book(owner).revision !== base.revision || next.through > this.last(owner)
      || next.through < base.through || next.revision !== base.revision+1) throw Error('整理起点已失效');
    this.db.prepare('INSERT OR REPLACE INTO book VALUES(?,?)').run(owner,JSON.stringify(next));
  }
  last(owner) {
    return this.db.prepare('SELECT coalesce(max(n),0) AS n FROM history WHERE owner=?').get(owner).n;
  }
  append({profile, at, boot}, who, text) {
    const n = this.last(profile)+1;
    this.db.prepare('INSERT INTO history VALUES(?,?,?,?,?,?)').run(profile,n,at,boot,who,text);
    return n;
  }
  // Positive, inclusive, per-driver sequence numbers. No semantic gating.
  history(owner, {from=1,to=this.last(owner),contains='',limit=24,newest=false}={}) {
    const sort = newest ? 'DESC' : 'ASC';
    const rows = this.db.prepare(`SELECT n,at,boot,who,text FROM history WHERE owner=? AND n BETWEEN ? AND ?
      AND instr(lower(text),lower(?))>0 ORDER BY n ${sort} LIMIT ?`).all(owner,from,to,contains,limit+1);
    const more = rows.length>limit;
    if (more) rows.pop();
    if (newest) rows.reverse();
    return {rows:rows.map(r=>({...r})),more};
  }
  log(event, content) {
    const stamp = utc();
    const {lastInsertRowid} = this.db.prepare('INSERT INTO audit(utc,event,content) VALUES(?,?,?)')
      .run(stamp,event,JSON.stringify(content));
    return lastInsertRowid;
  }
  // Research console only. The main and side roles never get this method.
  lastMain(owner) {
    const hit=this.db.prepare(`SELECT seq,content FROM audit WHERE event='request' AND
      json_extract(content,'$.owner')=? AND json_extract(content,'$.kind')='main'
      ORDER BY seq DESC LIMIT 1`).get(owner);
    if(!hit)return null;
    const r=JSON.parse(hit.content);
    const earlier=r.thread?this.db.prepare(`SELECT json_extract(content,'$.run') AS run FROM audit
      WHERE event='answer' AND seq<? AND seq>(SELECT max(seq) FROM audit WHERE event='open' AND seq<?)
      AND json_extract(content,'$.owner')=? AND json_extract(content,'$.answer.thread')=? ORDER BY seq`)
      .all(hit.seq,hit.seq,owner,r.thread):[];
    const calls=this.db.prepare(`SELECT content FROM audit WHERE seq>? AND event='tool'
      AND json_extract(content,'$.run')=? ORDER BY seq`).all(hit.seq,hit.seq);
    return {请求:hit.seq,沿用此前请求:earlier.map(x=>x.run),本轮实际追加:JSON.parse(r.prompt),
      本轮调用与结果:calls.map(x=>{const {name,args,result}=JSON.parse(x.content);return {name,args,result};})};
  }
  *trace(after=0) {
    for (const r of this.db.prepare('SELECT * FROM audit WHERE seq>? ORDER BY seq').iterate(after)) {
      yield {seq:r.seq,utc:r.utc,event:r.event,...JSON.parse(r.content)};
    }
  }
  // Inspection is a separate, offline capability.
  summary() {
    const owners = this.db.prepare('SELECT DISTINCT owner FROM history ORDER BY owner').all();
    return owners.map(({owner})=>({owner,entries:this.last(owner),book:this.book(owner)}));
  }
  close() { this.db.close(); }
}
module.exports = {Vault,emptyBook};
