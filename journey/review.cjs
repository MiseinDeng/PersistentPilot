'use strict';
// Optional experiment. A maintenance pass can propose retiring a *paused*
// internal delivery. It cannot initiate speech, submit vehicle commands,
// or modify a real reminder. The original work stays in the research trace.
const copy=value=>JSON.parse(JSON.stringify(value));
const description='这些是目前暂停的播报。如主驾明确撤销，且到现在仍成立，可在同一份整理 JSON 里另加 retire 数组，每项为 {"id":"暂停项编号","source":主驾撤销时的经历编号}。只提出有直接原文依据的建议。没有要撤下的就省略此字段。';
const eachDescription='同时复核每一项暂停的播报。请在同一份整理 JSON 中加入 reviews 数组，每项暂停的播报各填一次 {"id":"暂停项编号","decision":"保留或撤下或不确定","source":原话的经历编号或null}。decision 只能填保留、撤下、不确定三者之一。主驾明确撤销且到现在仍成立才可建议撤下，须给出主驾直接原话编号。其他情况允许保留或不确定。';
const deliveryDescription='逐项判断这次播报的委托是否仍然在等着完成。无论如何，原始结果和交谈经历都能再查，笔记也可照常写。请在同一份整理 JSON 中加入 reviews 数组，每项暂停的播报各填一次 {"id":"暂停项编号","decision":"三选一","source":原话的经历编号或null}。decision 只能选“结束本次播报”“等待续播”“不确定”。第一项会把这次工作从待续清单移除，需要主驾明确表示不再需要余下播报的直接原话编号，且到现在仍成立。后两项均维持暂停。';
function prepare(road,owner,bound){
  if(road.vault.last(owner)!==bound)return null;
  const held=road.reports().filter(j=>j.attempted&&j.state==='ready'&&Number.isInteger(j.heldAt));
  if(!held.length)return null;
  const jobs=copy(held);
  const delivery=road.reviewHolds==='delivery', each=delivery||road.reviewHolds==='each';
  return {jobs,owner,bound,scope:road.state.scope,each,delivery,parts:{补充说明:delivery?deliveryDescription:each?eachDescription:description,暂停中的播报:
    jobs.map(j=>({id:j.id,query:j.query,remaining:j.ids.length,暂停时的经历编号:j.heldAt}))}};
}
function split(text,review){
  let body;
  try{body=JSON.parse(text);}catch{return {answer:text};}
  if(!body||Array.isArray(body)||typeof body!=='object')return {answer:text};
  if(review?.each){
    const {reviews,...notes}=body;
    const options=review.delivery?['结束本次播报','等待续播','不确定']:['撤下','保留','不确定'];
    const valid=Array.isArray(reviews)&&reviews.length===review.jobs.length&&
      review.jobs.every(j=>reviews.some(r=>r?.id===j.id))&&
      reviews.every(r=>options.includes(r.decision));
    return {answer:JSON.stringify(notes),retire:valid?reviews.filter(r=>r.decision===options[0]):null};
  }
  if(!Object.hasOwn(body,'retire'))return {answer:text};
  const {retire,...notes}=body;
  return {answer:JSON.stringify(notes),retire};
}
function settle(road,review,seen,retire,run){
  const v=road.vault;
  const {jobs,owner,bound,scope}=review;
  const expired=scope!==road.state.scope||v.last(owner)!==bound||road.state.inbox.length;
  if(expired||!Array.isArray(retire)||retire.length>jobs.length){
    v.log('review-rejected',{run,reason:expired?'环境或经历已改变':'格式或数量不符'});
    return [];
  }
  const accepted=[];
  for(const p of retire){
    const before=jobs.find(j=>j.id===p?.id);
    const current=road.reports().find(j=>j.id===p?.id);
    const valid=before&&current?.attempted&&JSON.stringify(current)===JSON.stringify(before)&&
      Number.isSafeInteger(p.source)&&p.source>=before.heldAt&&p.source<=bound&&seen.has(p.source)&&
      v.history(owner,{from:p.source,to:p.source,limit:1}).rows[0]?.who==='主驾';
    if(!valid){
      v.log('review-rejected',{run,reason:'暂停状态或依据未通过核对',proposal:p});continue;
    }
    const archived={id:current.id,source:p.source};
    v.log('review-archived',{run,scope,before,archived});
    current.state='retired';
    accepted.push(archived);
  }
  if(accepted.length){
    road.sync();
    road.append('内部记录·撤下暂停的播报',accepted);
    road.save();
  }
  return accepted;
}
module.exports={prepare,split,settle};
