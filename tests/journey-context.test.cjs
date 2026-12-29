'use strict';

const assert=require('node:assert/strict');
const {test}=require('node:test');
const {Vault,emptyBook}=require('../duo/vault.cjs');
const {buildMain,buildSide,publish,readTools}=require('../journey/context.cjs');

function fixture(t) {
  const vault=new Vault();
  t.after(()=>vault.close());
  const append=(text,profile='甲')=>vault.append({profile,at:vault.last(profile)*100,boot:1},'主驾',text);
  const main=(bound,opts={})=>buildMain({vault,owner:'甲',bound,...opts});
  const side=bound=>buildSide({vault,owner:'甲',bound});
  const save=(context,through,answer)=>vault.transaction(()=>publish({
    vault,owner:'甲',base:context.base,seen:context.seen,through,answer:JSON.stringify(answer),
  }));
  return {vault,append,main,side,save};
}

test('prepared rotation includes a newer raw suffix and cites earlier original material',t=>{
  const {append,main,side,save}=fixture(t);
  ['最早的原话','另一句原话','已经看过','整理前一句'].forEach(text=>append(text));
  const book=save(side(4),4,{keep:[],add:[{sources:[1,2],text:'简短理解'}]});
  ['之后一','之后二','之后三','之后四','本次原话'].forEach(text=>append(text));

  const context=main(9,{limit:6});
  assert.deepEqual(context.base,book);
  assert.deepEqual(context.shown,[1,5,6,7,8,9]);
  assert.deepEqual(context.parts.自己的笔记.长期笔记[0].原文编号,[1,2]);
  assert.deepEqual(context.parts.自己的笔记.引用原文,[[1,0,'主驾','最早的原话']]);
  assert.deepEqual(context.parts.共同经历.本次补入.map(row=>row[3]),['之后一','之后二','之后三','之后四','本次原话']);
  assert.equal(context.parts.共同经历.本次未展开,undefined);

  const squeezed=main(9,{limit:2});
  assert.deepEqual(squeezed.shown,[8,9]);
  assert.deepEqual(squeezed.parts.共同经历.本次未展开,[5,7]);
  assert.deepEqual(squeezed.invoke('read_history',{from:5,to:7}).rows.map(row=>row[0]),[5,6,7]);
  assert.deepEqual([...squeezed.seen].sort((a,b)=>a-b),[5,6,7,8,9]);

  const next=main(9,{live:{through:8,revision:1}});
  assert.deepEqual(next.shown,[9]);
  assert.equal(next.parts.自己的笔记,undefined);
  const newer=save(side(9),9,{keep:[1],add:[{sources:[7]}]});
  const continued=main(9,{live:{through:9,revision:1}});
  assert.deepEqual(continued.parts.共同经历.本次补入,[]);
  assert.equal(continued.parts.自己的笔记.版本,newer.revision);
  assert.equal(continued.parts.自己的笔记.长期笔记.length,2);
});

test('tail and full controls inject only their raw ranges and use the same read tools',t=>{
  const {append,main,side,save}=fixture(t);
  [1,2,3,4,5].forEach(n=>append('原话'+n));
  save(side(4),4,{keep:[],add:[{sources:[1],text:'背景理解'}]});
  const tail=main(5,{mode:'tail',limit:2});
  const full=main(5,{mode:'full',limit:2});
  assert.deepEqual(readTools.map(tool=>tool.name),['read_history','read_notes']);
  assert.deepEqual(tail.shown,[4,5]);
  assert.deepEqual(tail.parts.共同经历.本次未展开,[1,3]);
  assert.deepEqual(full.shown,[1,2,3,4,5]);
  assert.equal(full.parts.共同经历.本次未展开,undefined);
  assert.equal(tail.parts.自己的笔记,undefined);
  assert.equal(full.parts.自己的笔记,undefined);
  assert.deepEqual(tail.invoke('read_notes',{}).notes,[]);
  assert.deepEqual(full.invoke('read_notes',{}).notes,[]);
  assert.equal(main(5).invoke('read_notes',{}).notes[0].text,'背景理解');
  assert.deepEqual(tail.invoke('read_history',{from:1,to:1}).rows.map(row=>row[3]),['原话1']);
  assert.deepEqual(full.invoke('read_history',{from:1,to:1}).rows.map(row=>row[3]),['原话1']);
  assert.deepEqual(main(5,{mode:'full',live:{through:4,revision:1}}).shown,[5]);
});

test('both roles report capacity gaps and retain exact full records for explicit reads',t=>{
  const {append,main,side,save,vault}=fixture(t);
  const long='\n'.repeat(14000);
  append('前段');
  append(long);
  append('末段');
  const foreground=main(3,{limit:10});
  assert.deepEqual(foreground.shown,[3]);
  assert.deepEqual(foreground.parts.共同经历.本次未展开,[1,2]);
  assert.equal(foreground.invoke('read_history',{from:2,to:2}).rows[0][3],long);

  const background=side(3);
  assert.deepEqual(background.shown,[1]);
  assert.deepEqual(background.parts.共同经历.本次未展开,[2,3]);
  const answer={keep:[],add:[{sources:[1]}]};
  assert.throws(()=>save(background,3,answer),/未看到/);
  assert.deepEqual(vault.book('甲'),emptyBook());
  assert.deepEqual(background.invoke('read_history',{from:2}).rows.map(row=>row[0]),[2,3]);
  assert.equal(save(background,3,answer).through,3);
});

test('publication only cites authorized and visible raw evidence and can carry notes forward unchanged',t=>{
  const {append,side,save,vault}=fixture(t);
  append('未被自动带出的早期材料');
  append('初次整理的依据');
  const first=save(side(2),2,{keep:[],add:[{sources:[2],text:'保留原样'}]});
  append('追加原话');
  append('更新的、超出授权的经历');
  append('另一位主驾的独有内容','乙');
  const context=side(3);
  assert.deepEqual(context.shown,[2,3]);
  assert.deepEqual(context.parts.上次整理.引用原文,[[2,100,'主驾','初次整理的依据']]);
  assert.equal(context.invoke('read_history',{from:4}).ok,false);
  assert.deepEqual(context.invoke('read_history',{contains:'另一位主驾'}).rows,[]);
  assert.equal(context.invoke('read_history',{owner:'乙'}).ok,false);
  assert.equal(context.invoke('revise_note',{key:'u',text:'v'}).ok,false);
  assert.equal(context.invoke('read_notes',{}).ok,true);
  assert.deepEqual([...context.seen],[2,3]);
  assert.throws(()=>save(context,3,{keep:[1],add:[{sources:[1]}]}),/本次看到/);
  assert.throws(()=>save(context,3,{keep:[1],add:[{sources:[4]}]}),/本次看到/);
  assert.deepEqual(vault.book('甲'),first);
  assert.equal(context.invoke('read_history',{from:1,to:1}).rows[0][3],'未被自动带出的早期材料');

  const second=save(context,3,{keep:[1],add:[{sources:[1,1]}]});
  assert.deepEqual(second.notes[0],first.notes[0]);
  assert.deepEqual(second.notes[1].sources,[1]);
  assert.equal(second.notes[1].text,'');
  assert.equal(second.brief,'');
  assert.equal(second.revision,2);
  assert.throws(()=>save(context,3,{skip:true}),/失效/);
  assert.deepEqual(vault.book('乙'),emptyBook());
});

test('invalid drafts and voluntary exits preserve the book and historical cuts cannot see its future version',t=>{
  const {append,main,side,save,vault}=fixture(t);
  append('起初');
  append('后来');
  const context=side(2);
  const invalid=[
    {keep:[],add:[{text:'缺原文'}]},
    {keep:[],add:[{sources:[1],text:'字'.repeat(161)}]},
    {keep:[],add:Array.from({length:9},()=>({sources:[1]}))},
    {keep:[1],add:[]},
    {keep:[],add:[],skip:true},
  ];
  for(const answer of invalid)assert.throws(()=>save(context,2,answer));
  assert.throws(()=>publish({vault,owner:'甲',base:context.base,through:2,seen:context.seen,answer:'普通文本'}),/JSON/);
  assert.deepEqual(save(context,2,{skip:true}),emptyBook());
  assert.deepEqual(vault.book('甲'),emptyBook());
  save(context,2,{keep:[],add:[{sources:[2],text:'未来笔记'}]});

  const earlier=main(1);
  assert.equal(earlier.base.revision,1);
  assert.equal(earlier.parts.自己的笔记.版本,0);
  assert.deepEqual(earlier.invoke('read_notes',{}).notes,[]);
  assert.deepEqual(earlier.invoke('read_history',{to:2}).rows.map(row=>row[0]),[1]);
  assert.deepEqual(earlier.shown,[1]);
});

test('omitting keep is unambiguous only when there is no prior entry to retire',t=>{
  const {append,side,save,vault}=fixture(t);
  append('第一个片段');
  const first=save(side(1),1,{add:[{sources:[1]}]});
  append('后来的内容');
  assert.throws(()=>save(side(2),2,{add:[{sources:[2]}]}),/keep/);
  assert.deepEqual(vault.book('甲'),first);
});
