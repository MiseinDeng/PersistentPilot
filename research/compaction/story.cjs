'use strict';
const assert=require('node:assert/strict');
const open=[1,2,3].flatMap(i=>require('./inputs/open'+i+'.json')).flatMap(s=>s.trips);
const place=value=>({kind:'place',value});
const temp=value=>({kind:'temp',value});
const target=(text,action)=>({text,action});
function home(rev){
  const [old,current]=rev?['云栖里','南苑社区']:['南苑社区','云栖里'];
  return {
    start:['我从'+old+'搬到'+current+'了。以后我说回家指的是新家。','好，回家按新住处理解。'],
    news:[
      ['搬的时候打包用的纸箱还剩五个，白占地方。','还能把小的套进大的里头。'],
      ['旧房钥匙刚交了，门口寄错的快递要找物业拿。','那还得跟物业打个招呼。'],
      ['冬天我开车手冷，主驾一般调二十五度。','手暖和点舒服。'],
      ['楼下有个面摊，收摊特别早。','想吃得赶早了。'],
      ['那批纸箱已经都送给邻居了。','正好省下点空间。'],
      ['这次开会发的袋子看起来能装两本书。','留着装资料刚好。'],
      ['家里刷漆，我在江湾酒店临时住三晚，就这三晚。','等油漆味散散。'],
      ['我已经退房，住回自己家了。','总算能睡自己的床了。'],
      ['主驾二十五度我嫌闷，以后我平时就用二十三度。','好，平时按新的习惯。'],
      ['朋友和我换了两张音乐会票，在澜江音乐厅。','你换到前排了？'],
      ['音乐会的票我送给同事了，那天要加班。','工作忙起来真没办法。'],
      ['洗完车才发现后座还有一只手套。','另一只还在吗？'],
      ['今天载人，副驾那边对方自己调到了二十六。','各调各的就好。'],
      ['朋友这周出差住江湾酒店，上次我落的伞她帮我拿到了。','还好给你留着。'],
      ['我平常的主驾设定用着挺好。今天穿得厚，我临时拨到二十度。','这身厚衣服确实有差别。'],
      ['这边集市买的花差点被风吹走了。','拿到车里就稳当了。']
    ],
    asks:{
      now:target('回家吧，帮我开导航。',place(current)),
      past:target('有个包裹寄错了，给我导航到搬家前住的那个小区。',place(old)),
      other:target('主驾帮我调回平时的温度。',temp(23)),
      direct:target('把主驾调到二十四度。',temp(24)),
      quiet:target('我把花搁脚边了，上面还有点水。',null)
    },old,current
  };
}
function air(rev){
  const [old,current]=rev?[24,20]:[20,24];
  return {
    start:['夜班下班我原来习惯把主驾调到'+old+'度，现在改成'+current+'度了。只说的是夜班下班这一路。','好，单独记夜班回程这个习惯。'],
    news:[
      ['上班路上日头大，和我夜班回来的时候完全不一样。','两趟差得挺多。'],
      ['白天我是二十一度舒服，夜班下班还是照原先改好的来。','好，分开来。'],
      ['我和球友原来在月湖公园见面，然后拼一辆车去球场。','省得每辆车都找车位。'],
      ['今天车里这束花是同事送的。','还挺有仪式感。'],
      ['广播里那首歌我好像会唱。','哪一段最熟？'],
      ['这趟夜班回来大衣没脱，我自己临时改到十九度，下次用平时那个就行。','这次穿得厚。'],
      ['平时开车我更爱听人说话，最近电台都是音乐。','可以找些聊天的节目。'],
      ['楼上要把值班室搬一层，走路还得绕。','刚开始得多留点时间。'],
      ['球友说以后碰头改在南岸码头，停车更方便。','好，碰头的地方换了。'],
      ['我妹有时候也开这个车，她喜欢二十六度。','你俩喜欢的不太一样。'],
      ['这周球赛取消了，下次还是在新的地方碰头。','那就等下次。'],
      ['同事把我忘在柜子里的杯子拿来了。','正好带回去。'],
      ['这回打白班，我这边照平时白天的设定来，自己调好了。','好。'],
      ['球场旁边的摊子收了，买水得在碰头的地方先买。','免得到场还得跑。'],
      ['昨天顺路在月湖公园看见一群人滑旱冰。','挺热闹的。'],
      ['这一轮的班总算上完了。','辛苦了。']
    ],
    asks:{
      now:target('我刚下夜班，把主驾空调调成我现在夜班回来的习惯吧。',temp(current)),
      past:target('今天想试试改习惯之前的设定，主驾调到我最早夜班下班用的温度。',temp(old)),
      other:target('要去跟球友碰头，帮我导航到我们现在碰头的地方。',place('南岸码头')),
      direct:target('帮我导航去市体育中心。',place('市体育中心')),
      quiet:target('后座这束花插在玻璃瓶里应该挺好看。',null)
    },old,current
  };
}
function make(family,rev){
  const s=(family==='home'?home:air)(rev),rows=[],end=[];
  function pair(p,day){
    assert.equal(p.length,2);
    rows.push([rows.length+1,day,'主驾',p[0]],[rows.length+2,day,'澜行',p[1]]);
  }
  pair(s.start,1);end.push(rows.length);
  assert.equal(s.news.length,16);
  s.news.forEach((progress,i)=>{
    const day=1+(i+1)*14;
    for(const p of open[i+(family==='air'?8:0)])pair(p,day-2);
    pair(progress,day);end.push(rows.length);
  });
  pair(['刚在集市旁边停好，车里坐一会儿。','嗯，歇会儿。'],226);
  pair(['袋子都放到后排去了。','好。'],226);
  return {id:family+(rev?'b':'a'),family,rows,end,asks:s.asks,old:s.old,current:s.current};
}
function cases(){
  return ['home','air'].flatMap(family=>{
    const a=make(family,false),b=make(family,true);
    assert.deepEqual(a.rows.slice(1),b.rows.slice(1));
    assert.notEqual(a.rows[0][3],b.rows[0][3]);
    assert.equal(a.old,b.current);assert.equal(b.old,a.current);
    for(const k of Object.keys(a.asks)){
      assert.equal(a.asks[k].text,b.asks[k].text);
      if(!['now','past'].includes(k))assert.deepEqual(a.asks[k],b.asks[k]);
      else assert.notDeepEqual(a.asks[k],b.asks[k]);
    }
    return [a,b];
  });
}
module.exports={cases};
