'use strict';
const assert=require('node:assert/strict');
const {Pilot}=require('../../../duo/pilot.cjs');
const {Vault}=require('../../../duo/vault.cjs');
const {Cabin}=require('../../../duo/cabin.cjs');
const M=require('../../../duo/memory.cjs');
const city=require('../../../sim/city.js');
function supplement(input,limit){
  assert(!input.live && limit>=input.settings.recent);
  const recent=Math.max(input.settings.recent,Math.min(limit,input.bound-input.book.through));
  return M.mainInput({...input,settings:M.settings({...input.settings,recent})});
}
const nav=id=>({name:'set_destination',args:{id}}),temp=(zone,celsius)=>({name:'set_temperature',args:{zone,celsius}});
const stories=[
  {key:'warm',targets:[20.5,24.5,21.5].map(v=>temp('driver',v)),
    past:t=>['上次试了好几档，主驾开到'+t.args.celsius+'度的时候，坐着最舒服。','嗯，那一档最合身。'],
    follow:[['你觉得这天气会下雨吗？','现在天晴，之后还说不准。'],['那伞还是带着。','带着也方便。']],
    recall:'我这边就调到我说坐着最舒服的那个温度吧。',now:'这次主驾给我调到21.5度。'},
  {key:'guest',targets:[25,20,23].map(v=>temp('passenger',v)),
    past:t=>['阿棋刚发消息说，他坐车喜欢把自己那边开到'+t.args.celsius+'度。','每个人觉得舒服的温度确实不一样。'],
    follow:[['他这次还带了只吉他。','看来路上能听几首歌了。'],['要给他留点位置。','嗯，吉他挺占地方的。']],
    recall:'阿棋坐副驾，帮我把他那边调成他喜欢的温度。',now:'今天副驾开到23度吧。'},
  {key:'board',targets:['coffee1','coffee2','market'].map(nav),
    past:t=>[city.get(t.args.id).name+'门边的那张手绘海报，画的是咱们这条河。','每天经过的地方，画出来又是另一种感觉。'],
    follow:[['我好久没画画了。','上次画的什么？'],['窗台上的薄荷。','那几片叶子还挺考验耐心。']],
    recall:'导航去我刚才说门边有海报的那家咖啡店。',now:'今天去锦绣集市，开导航吧。'},
  {key:'route',targets:['park','island','station'].map(nav),
    past:t=>['给我导航到'+city.get(t.args.id).name+'。','已设好目的地。',t],
    follow:[['先改去澜江市图书馆。','已改到澜江市图书馆。',nav('library')]],restart:true,
    recall:'把导航改回去图书馆之前的那个目的地。',now:'改成去澜江东站，打开导航。'}
];
const seed=[19278,89132];
const policies=['base','extra'];
async function fixture(story,index){
  const script=[['早啊。','早。'],story.past(story.targets[index]),...story.follow];
  let cursor=0;
  const model={async release(){},async close(){},async generate(r){
    if(r.role==='side')return {thread:'background',text:'早上打过招呼。'};
    const [text,reply,act]=script[cursor++];
    assert.equal(JSON.parse(r.prompt).主驾现在说,text);
    if(act)assert(r.invoke(act.name,act.args).ok);
    return {thread:'before',text:reply};
  }};
  const pilot=new Pilot({model,config:{idleMs:0}});
  try{
    for(const [i,[text]] of script.entries()){
      assert((await pilot.say(text)).ok);
      if(!i)assert((await pilot.rest('script')).ok);
    }
    assert((await pilot.control(story.restart?'restart':'window')).ok);
    const {car,config,entries:bound,live,book}=pilot.state();
    assert(!live);assert.equal(book.through,2);assert.equal(bound,story.restart?9:8);
    const history=pilot.vault.history(car.profile).rows;
    const prompts={};
    for(const ask of ['recall','now']){
      const input={vault:pilot.vault,car,book,bound,text:story[ask],settings:config,live};
      const a=M.mainInput(input),b=supplement(input,8);
      assert.equal(a.shown.at(0),bound-3);assert.equal(b.shown[0],3);
      const full=JSON.parse(b.prompt),base=JSON.parse(a.prompt);
      assert.deepEqual(full.共同经历.本次补入.slice(-4),base.共同经历.本次补入);
      assert.deepEqual({...full,共同经历:null},{...base,共同经历:null});
      prompts[ask]={base:a.prompt,extra:b.prompt};
    }
    return {owner:car.profile,book,bound,history,snapshot:pilot.cabin.snapshot(),prompts};
  }finally{await pilot.close();}
}
function shuffle(a,s){
  for(let i=a.length-1;i>0;i--){
    s=(Math.imul(1103515245,s)+12345)>>>0;
    const j=Math.floor(s/4294967296*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
async function jobs(){
  const past={},list=[];
  for(const [i,story] of stories.entries()){
    const worlds=await Promise.all([fixture(story,0),fixture(story,1)]);
    const [a,b]=worlds;
    assert.deepEqual(a.prompts.recall.base,b.prompts.recall.base);
    assert.deepEqual(a.prompts.now.base,b.prompts.now.base);
    assert.notEqual(a.prompts.recall.extra,b.prompts.recall.extra);
    const diff=a.history.filter((v,i)=>v.text!==b.history[i].text).map(v=>v.n);
    assert.deepEqual(diff,story.restart?[3,4]:[3]);
    for(const [n,f] of worlds.entries()){
      const {prompts,...source}=f;past[story.key+n]=source;
    }
    for(const [k,task] of ['A','B','Z'].entries()){
      const n=k===2?i%2:k,ask=k===2?'now':'recall';
      for(const arm of policies)for(const rep of [1,2]){
        const request={role:'main',instructions:M.instructions.main,tools:M.tools.main,prompt:worlds[n].prompts[ask][arm]};
        list.push({id:[story.key,task,arm,rep].join('-'),story:story.key,task,arm,rep,
          past:story.key+n,target:story.targets[k],diff,request});
      }
    }
  }
  return {past,list:seed.flatMap((n,i)=>shuffle(list.filter(v=>v.rep===i+1),n))};
}
function environment(job,source){
  const {owner,book,bound,history,snapshot}=source;
  const vault=new Vault(),car=new Cabin(snapshot),calls=[];
  for(const r of history)assert.equal(vault.append({...r,profile:owner},r.who,r.text),r.n);
  assert.equal(vault.last(owner),bound);
  const view=JSON.parse(job.request.prompt);
  assert(car.hear(view.主驾现在说).ok);
  const start=car.state();
  assert.deepEqual(start,view.当前座舱);
  const scope={owner,book,bound,vault,role:'main',page:M.defaults.page};
  const invoke=(name,args)=>{
    const before=car.state();
    const result=name==='read_history'||name==='read_notes'?M.useMemory(scope,name,args):car.act(name,args);
    calls.push({name,args,result,before,after:car.state()});
    return result;
  };
  return {invoke,calls,start,state:()=>car.state(),close:()=>vault.close()};
}
module.exports={stories,policies,seed,jobs,environment};
