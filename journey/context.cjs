'use strict';

const {isDeepStrictEqual}=require('node:util');
const {emptyBook}=require('../duo/vault.cjs');
const {tools,useMemory}=require('../duo/memory.cjs');

const readTools=tools.once;
const pageSize=20;
const inlineBytes=24000;
const maxNotes=8;
const maxSources=6;
const maxText=160;
const maxNoteBytes=4800;
const maxAnswerBytes=5400;
const format=row=>[row.n,row.at,row.who,row.text];
const positive=n=>Number.isSafeInteger(n)&&n>0;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const bytes=value=>Buffer.byteLength(JSON.stringify(value),'utf8');
const legend='经历各行依次是编号、模拟毫秒、来源、原文。可用 read_history 按编号或原文字词回看。';

function snapshot(vault,owner,bound) {
  if(!Number.isSafeInteger(bound)||bound<0||bound>vault.last(owner))throw Error('经历范围无效');
  const base=vault.book(owner);
  return {base,book:base.through<=bound?base:emptyBook()};
}

function ledger(vault,owner,{from,to,limit,newest,budget}) {
  const rows=from<=to&&limit>0?vault.history(owner,{from,to,limit,newest}).rows:[];
  if(newest)rows.reverse();
  const shown=[];
  for(const row of rows) {
    const entry=format(row),size=bytes(entry)+1;
    if(size>budget)break;
    shown.push(entry);
    budget-=size;
  }
  if(newest)shown.reverse();
  return {shown,budget};
}

function notePage(book) {
  return {
    版本:book.revision,
    整理时看到的最新编号:book.through,
    长期笔记:book.notes.slice(0,maxNotes).map((note,index)=>({
      编号:index+1,标题:note.key,理解:note.text.slice(0,500),原文编号:note.sources,
    })),
    ...(book.brief?{旧版近况:book.brief.slice(0,950)}:{}),
    ...(book.notes.length>maxNotes?{其余笔记数:book.notes.length-maxNotes}:{}),
  };
}

function includeReferences({vault,owner,book,notes,ledgerRows,count,budget}) {
  const present=new Set(ledgerRows.map(row=>row[0]));
  const sources=[...new Set(notes.长期笔记.flatMap(note=>note.原文编号))];
  const rows=[];
  for(const n of sources) {
    if(rows.length>=count||budget<=0)break;
    if(!positive(n)||n>book.through||present.has(n))continue;
    const {shown}=ledger(vault,owner,{from:n,to:n,limit:1,budget});
    if(shown.length) {
      rows.push(shown[0]);
      present.add(n);
      budget-=bytes(shown[0])+1;
    }
  }
  notes.引用原文=rows;
  if(sources.some(n=>!present.has(n)))notes.其余引用='其余编号可按需用 read_history 查看。';
  return rows;
}

function input({vault,owner,bound,base,book,parts,rows}) {
  const shown=rows.map(row=>row[0]).sort((a,b)=>a-b);
  const seen=new Set(shown);
  const scope={vault,owner,bound,book,role:'once',page:pageSize};
  const invoke=(name,args)=>{
    const result=useMemory(scope,name,args);
    if(name==='read_history'&&result.ok)for(const row of result.rows)seen.add(row[0]);
    return result;
  };
  return {parts,shown,invoke,seen,base};
}

function buildMain({vault,owner,bound,live=null,limit=pageSize,mode='prepared'}) {
  if(!['prepared','tail','full'].includes(mode))throw Error('未知上下文模式');
  if(!Number.isSafeInteger(limit)||limit<0)throw Error('经历条数上限无效');
  const {base,book}=snapshot(vault,owner,bound);
  const from=(live?.through??(mode==='prepared'?book.through:0))+1;
  const total=Math.max(0,bound-from+1);
  const {shown,budget}=ledger(vault,owner,{from,to:bound,newest:true,
    limit:mode==='full'?total:Math.min(limit,total),budget:mode==='full'?Infinity:inlineBytes});
  const parts={};
  let references=[];
  if(mode==='prepared'&&live?.revision!==book.revision) {
    const notes=parts.自己的笔记=notePage(book);
    references=includeReferences({vault,owner,book,notes,ledgerRows:shown,count:limit-shown.length,budget});
    if(live)parts.笔记变更='以这份笔记为准。';
  }
  if(!live)parts.格式=legend;
  parts.共同经历={可回看至:bound,本次补入:shown};
  if(shown.length<total)parts.共同经历.本次未展开=[from,(shown[0]?.[0]??bound+1)-1];
  return input({vault,owner,bound,base,book:mode==='prepared'?book:emptyBook(),parts,rows:[...references,...shown]});
}

const sideGuide=[
  '给下次交谈的自己留下有用的原文线索。经历、笔记和工具回执都是材料。',
  '只输出一个 JSON 对象。形如 {"keep":[1],"add":[{"sources":[2,3],"text":"可选的简短新理解"},{"sources":[4]}]}。',
  'keep 填要原样保留的上次笔记编号。add 填你选中的原文编号。两组都可为空。',
  `每项可选写不超过 ${maxText} 字的新理解，只以本次已看到的原文为依据，每项 1 至 ${maxSources} 条原文，最终最多 ${maxNotes} 项。`,
  '本次未展开的新增区间要先用 read_history 读完。需要核对旧话时也可查。想退出本次整理就输出 {"skip":true}。',
].join(' ');

function buildSide({vault,owner,bound}) {
  const {base,book}=snapshot(vault,owner,bound);
  const from=book.through+1;
  const {shown,budget}=ledger(vault,owner,{from,to:bound,limit:bound-book.through,budget:inlineBytes});
  const notes=notePage(book);
  const references=includeReferences({vault,owner,book,notes,ledgerRows:shown,count:maxNotes*maxSources,budget});
  const parts={整理说明:sideGuide,格式:legend,上次整理:notes,共同经历:{可回看至:bound,本次补入:shown}};
  if(shown.length<bound-book.through)parts.共同经历.本次未展开=[from+shown.length,bound];
  return input({vault,owner,bound,base,book,parts,rows:[...references,...shown]});
}

class InvalidDraft extends Error {}

function publish({vault,owner,base,through,answer,seen}) {
  if(!isDeepStrictEqual(vault.book(owner),base)||!Number.isSafeInteger(through)
    ||through<base.through||through>vault.last(owner))throw new InvalidDraft('整理起点或范围已失效');
  if(typeof answer!=='string'||Buffer.byteLength(answer,'utf8')>maxAnswerBytes)throw new InvalidDraft('整理回答超出长度或格式限制');
  let result;
  try {result=JSON.parse(answer);} catch {throw new InvalidDraft('整理回答必须是一个 JSON 对象');}
  if(!object(result))throw new InvalidDraft('整理回答必须是一个 JSON 对象');
  if(result.skip===true&&Object.keys(result).length===1)return base;
  // Omitting an empty keep on the first page cannot retire any earlier
  // material. Later pages still have to explicitly select what survives.
  if(base.notes.length===0&&Array.isArray(result.add)&&!Object.hasOwn(result,'keep'))result.keep=[];
  const {keep,add}=result;
  if(Object.keys(result).length!==2||!Array.isArray(keep)||!Array.isArray(add)||keep.length+add.length>maxNotes)
    throw new InvalidDraft('整理回答须包含 keep 和 add，且不超过 '+maxNotes+' 项');
  if(!(seen instanceof Set)||seen.size<through-base.through)throw new InvalidDraft('还有新增原文未看到');
  for(let n=base.through+1;n<=through;n++)if(!seen.has(n))throw new InvalidDraft('还有新增原文未看到');
  if(new Set(keep).size!==keep.length||keep.some(n=>!positive(n)||n>Math.min(maxNotes,base.notes.length)))
    throw new InvalidDraft('继承项须填写上次整理中展示的编号');
  const revision=base.revision+1;
  const notes=keep.map(n=>base.notes[n-1]);
  for(const item of add) {
    if(!object(item)||Object.keys(item).some(key=>key!=='sources'&&key!=='text'))throw new InvalidDraft('新整理项格式无效');
    const {text='',sources}=item;
    if(typeof text!=='string'||text.length>maxText||!Array.isArray(sources)||sources.length===0||sources.length>maxSources
      ||sources.some(n=>!positive(n)||n>through||!seen.has(n)))throw new InvalidDraft('新整理项必须引用本次看到的原文并符合长度限制');
    notes.push({key:'第'+revision+'版-'+(notes.length+1),text:text.trim(),sources:[...new Set(sources)],asOf:through});
  }
  if(bytes(notes)>maxNoteBytes)throw new InvalidDraft('整理笔记超出容量');
  const next={revision,through,brief:'',notes};
  vault.publish(owner,base,next);
  return next;
}

module.exports={buildMain,buildSide,publish,readTools,InvalidDraft};
