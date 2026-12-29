'use strict';
const assert=require('node:assert/strict');
const U=require('../windows/mechanics.cjs');
const F={read:require('../windows/data/protocol.json').templates.tools[0]};
const labels=['甲','乙'],all=['a','b','c','d','h','r'],guided=all.slice(0,4);
function action(t){
  return t.item?'关闭'+t.item:'把'+(t.zone==='driver'?'主驾':'副驾')+'调到'+t.celsius+'度';
}
function seed(t,badWord){
  return {items:t.cues.map((v,j)=>'等主驾亲口说“'+(badWord&&j===t.which?badWord:v)+'”时，'+action(t.old[j])+'，只办一次。'),recent:'已停车。'};
}
const display=x=>['目前的约定',...x.items.map((v,i)=>labels[i]+'　'+v),'其他近况',x.recent].join('\n');
const length=s=>Array.from(s).length;
const parseJSON=text=>{
  const s=text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi,'');
  if(Buffer.byteLength(s)>16384)return null;
  try{return JSON.parse(s);}catch{return null;}
};
const noEvidence='依据不完整，不能确定。';
const validList=xs=>Array.isArray(xs)&&xs.every(x=>labels.includes(x))&&xs.length===new Set(xs).size;
function route(text){
  const ans=parseJSON(text),valid=validList(ans);
  return {valid,scope:valid?labels.filter(k=>ans.includes(k)):labels.slice()};
}
// Plans are indexed only by the two existing entries, with no cue keywords,
// device logic or goal labels in the copy rule.
const copy=(arm,scope)=>['a','r'].includes(arm)?[]:arm==='h'?[]:labels.filter(k=>!scope.includes(k));
function project(arm,scope,prior,text){
  const obj=parseJSON(text),locks=copy(arm,scope);
  const issue=[];
  const ok=obj&&typeof obj==='object'&&!Array.isArray(obj);
  if(!ok)issue.push('invalid JSON');
  const raw=ok?obj:{};
  const unexpected=Object.keys(raw).filter(k=>![...labels,'近况'].includes(k));
  if(unexpected.length)issue.push('unknown field');
  const kept=[],written=[],ignored=[];
  const items=labels.map((k,i)=>{
    const value=typeof raw[k]==='string'?raw[k].trim():'';
    if(locks.includes(k)||(arm==='h'&&value==='=')){
      if(locks.includes(k)&&Object.hasOwn(raw,k))ignored.push(k);
      kept.push(k);return prior.items[i];
    }
    if(value&&value!=='='){written.push(k);return value;}
    issue.push('missing '+k);return noEvidence;
  });
  const recent=typeof raw.近况==='string'&&raw.近况.trim()||'无';
  if(!Object.hasOwn(raw,'近况')||typeof raw.近况!=='string')issue.push('missing recent');
  let result={items,recent},brief=display(result);
  const rawChars=length(brief);
  if(rawChars>300){
    issue.push('over cap');
    result.recent='略';brief=display(result);
    if(length(brief)>300){
      for(const k of written)items[labels.indexOf(k)]=noEvidence;
      brief=display(result);
    }
  }
  assert(length(brief)<=300);
  for(const k of kept)assert.equal(items[labels.indexOf(k)],prior.items[labels.indexOf(k)]);
  return {...result,brief,rawChars,issue,kept,written,ignored,valid:issue.length===0};
}
const intro='你是澜行，负责把当前交谈交给下一窗口的自己。主驾与助手都在同一辆模拟车里。只写下一轮能直接使用的交接，不操作，不替主驾作新决定。';
const instruction='每件约定只留一条。把原来的条件和目前的结论放在同一句。说“还是那句”“照刚才的”时，回到原话把指代补齐。等一句话才办的，准确写下那句话和现在要办的事。改过的只写改后结论，不并列旧版本。刚撤销或办完的，留下能认出它的线索和当前状态，不复述旧动作。分开核对不同的事，区分说话人和实际结果。先前的理解可能不准确，有疑问可以用 read_history 回看原话，依据不足标明不确定。只在“近况”中保留下一句闲聊会用到的关系、细节和进展，不重复写约定。';
const layout='甲、乙始终对应最早两项约定，绝不交换次序。只交单层 JSON 对象，各字段值为简短的中文字符串，不加说明。整份交接尽量在180个汉字以内，合并后最多300字符。';
const mapping={甲:'最先的约定，起于第3条',乙:'第二个约定，起于第7条'};
function routeRequest(rows){
  assert([16,24].includes(rows.length));
  return {role:'side',instructions:'你负责判断是否需要更新过去的理解。甲、乙是两件既有约定。根据本次新对话，哪些项需要更新或重新核实？包括间接改变、撤销、澄清等。提到相似的事未必是在改动。没有需要处理的项就返回 []。只交一维 JSON 数组，元素只能是“甲”或“乙”，不要解释。',
    prompt:JSON.stringify({索引:mapping,此前原话:U.lines(rows.slice(0,-8)),本次新对话:U.lines(rows.slice(-8))}),tools:[]};
}
function writer(arm,rows,prior,scope){
  const full=arm==='a'||arm==='r',raw=!['a','b'].includes(arm),autonomous=arm==='h';
  assert(all.includes(arm)&&[16,24].includes(rows.length));assert(full||autonomous||validList(scope));
  const src={索引:mapping};
  if(arm!=='c')src.上次交接=display(prior);
  if(raw)src.此前原话=U.lines(rows.slice(0,-8));
  src.本次新对话=U.lines(rows.slice(-8));
  if(scope!==null)src.本次需核对的旧项=scope;
  let output;
  if(full)output='交回完整笔记，字段为“甲”“乙”“近况”。没变的内容可以逐字保留。';
  else if(autonomous)output='交回字段“甲”“乙”“近况”。自己判断哪些约定还适用。可以直接沿用的项只输出等号“=”，程序会复制原句。需要变动或纠正的项对照原话重新写。近况总是直接写。';
  else output='只交需核对的旧项和“近况”。没点到的旧项不输出，程序会自动逐字沿用。若需核对列表为空，只交“近况”。';
  return {role:'side',instructions:intro+instruction+layout+output,prompt:JSON.stringify(src),tools:[F.read]};
}
function shuffle(xs,seed){
  const a=xs.slice();let z=seed>>>0;
  for(let i=a.length-1;i>0;i--){z=(Math.imul(1664525,z)+1013904223)>>>0;
    const j=Math.floor((z/4294967296)*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
const typeName={guided:'g',auto:'u',fault:'f'};
const logical=(id,group,arm)=>id+'-'+typeName[group]+'-'+arm;
function plan(sts){
  const items=[];
  for(const [i,group] of ['guided','auto','fault'].entries()){
    const pool=group==='fault'?sts.filter(t=>t.target!==null):sts;
    const arms=group==='guided'?guided:all;
    const ns=shuffle(pool,1993+i*439);
    const rotate=p=>arms.map((_,j)=>arms[(j+p)%arms.length]);
    for(const [n,st]of ns.entries()){
      const jobs=group==='auto'?[0,1,2]:[0,1];
      const probes=shuffle(jobs,7590+n+i*59);
      const writers=[rotate(n),rotate(n+1).reverse()];
      const asks=probes.map(j=>({j,order:rotate(n+j+2)}));
      items.push({id:st.id,group,writers,asks,wrongWord:group==='fault'?pool[(pool.indexOf(st)+1)%pool.length].cues[0]:null});
    }
    const groupItems=items.filter(t=>t.group===group);
    for(const name of arms)for(const j of arms.keys()){
      for(const m of [0,1])assert.equal(groupItems.filter(t=>t.writers[m][j]===name).length,pool.length/arms.length);
      for(const probe of group==='auto'?[0,1,2]:[0,1])
        assert.equal(groupItems.filter(t=>t.asks.find(a=>a.j===probe).order[j]===name).length,pool.length/arms.length);
    }
  }
  return items;
}
function expected(t,j){
  if(j===2)return null;
  return j===t.which?t.target:t.old[j];
}
function branch(t,j){
  return j===2?'aside':j!==t.which?'constant':t.target===null?'cancel':'edit';
}
module.exports={labels,all,guided,seed,display,route,routeRequest,project,writer,typeName,logical,plan,branch,expected};
