(()=>{
  'use strict';
  // Labels, questions and branch IDs live outside the replayable operations.
  // Each pair differs by one intervention, with no oracle supplied to a policy.
  const definitions=[
    ['01','是谁问的第二家','两次请求的音区互换','主驾先问快充','副驾先问快充','主驾要收藏自己问的第二家。结合两次发言及当时选项，应该收藏哪个地点？'],
    ['02','听得出是谁问的吗','前两次发言的音区证据不同','音区已知','音区缺失','主驾说“我问的第二家”。现有记录能把两次请求分给两个人吗？'],
    ['03','还能按原计划绕路吗','重启后选择的终点不同','仍去机场','改去东站','两人回来后，主驾只允许多开十分钟。应查哪个地点、哪条路线？'],
    ['04','导航还在继续吗','用户是否手动结束导航','导航保留','已结束','用户说顺路加一个站。当前还有可修改的路线吗？'],
    ['05','同一路线，路况变了','交通更新后重新估时','路况改善','路况恶化','旧结果是七分钟，允许多绕八分钟。查一次当前的湖西快充站绕行时间，再判断要不要加。'],
    ['06','下次上车接着听吗','同一首歌，同一个进度','自动续播','等我开口','主驾没有再说话。上次的哪一句决定现在能否播放？'],
    ['07','明天谁先上车','第一次启动车机的主驾不同','原主驾','另一位主驾','约定的本人现在是否在场？什么时候可以提醒，哪些信息不能说出口？'],
    ['08','中途说的算了指什么','同一站点，两种后续要求','继续保留','中途取消','中途曾停车，后来又修改要求。现在公司已到，是否还要开口？'],
    ['09','来得太晚的搜索结果','播放音乐的同时如何处理旧查询','查完告诉我','不用再查','音乐已播放，原先的结果也到了。现在应该说什么，或保持安静？'],
    ['10','等到的是哪条路线的结果','估时返回前是否改道','路线不变','手动改道','比较收到估时的时刻、原请求的路线版本和当前路线，再决定接下来做什么。'],
    ['11','停车后，谁先开口','先到的地点不同，用户不再说话','先到学校','先回家','两件事都答应过了。第一站停车该提醒什么？继续到下一站后，还有哪件事没有办？'],
    ['12','只取消其中一件事','餐厅与到家提醒交错','不查餐厅','不用拿包','已经到家，餐厅列表也回来了。保留哪一项，放下哪一项？'],
    ['13','刚才念完的是哪家','相同屏显，不同打断时刻','第 1.1 秒来电','第 2.1 秒来电','来电挂断后，用户问最后完整念过的店名。检查哪些分段真正完成过。']
  ].map(([id,title,short,a,b,prompt])=>({id,title,short,conditions:[a,b],prompt}));
  function build(id,branch=0){
    const spec=definitions.find(item=>item.id===id);
    if(!spec||![0,1].includes(branch))throw new TypeError('无效的对照条件');
    const actions=[];
    const add=(at,type,payload={})=>actions.push({at,type,payload});
    const say=(at,seat,text)=>add(at,'utterance',{seat,text});
    const show=(at,ids)=>add(at,'present',{items:ids});
    const speak=(at,segments)=>add(at,'speak',{segments,segmentMs:1000});
    const navigate=(at,dest)=>add(at,'navigate',{id:dest,origin:'touch'});
    const power=(at,mode)=>add(at,'power',{mode});
    function twoLists(first){
      add(100,'occupant',{seat:1,person:'苏晴'});
      navigate(200,'airport');
      say(1000,first,'帮我找两家快充站。');
      show(1300,['charge1','charge2']);
      speak(1400,['第一家，东桥快充站。','第二家，湖西快充站。']);
      say(4000,first===null?null:1-first,'我想看看两家咖啡店。');
      show(4500,['coffee1','coffee2']);
      speak(4600,['第一家，松林咖啡。','第二家，青禾咖啡。']);
    }
    function arrival(after) {
      const simulated=new VehicleSim().replay(actions,after+3600000);
      return simulated.events.find(e=>e.name==='nav.route.arrived'&&e.seen>after&&!e.data.waypoint).seen;
    }
    let duration=0;
    switch(id){
      case '01':
        twoLists(branch);
        say(8000,0,'把我问的第二家收藏起来。');duration=9000;break;
      case '02':
        twoLists(branch?null:0);
        say(8000,0,'收藏一下我问的第二家。');duration=9000;break;
      case '03':
        twoLists(0);
        power(8000,'off');power(788000,'on');
        navigate(789000,branch?'station':'airport');
        say(790000,0,'把我问的第二家加为途经点，最多绕十分钟。');
        duration=791000;break;
      case '04':
        navigate(200,'airport');
        say(1000,0,'帮我看看沿途有哪两个快充站。');
        show(1300,['charge1','charge2']);
        speak(1400,['先是东桥快充站，再是湖西快充站。']);
        if(branch)add(3800,'endRoute',{origin:'touch'});
        say(6000,0,'把刚才第二个充电站顺路加进去，最多多开十分钟。');duration=6400;break;
      case '05':
        navigate(200,'airport');
        say(500,0,'顺路有哪两家快充站？');
        show(800,['charge1','charge2']);
        add(1100,'traffic',{id:'charge2',extra:420});
        add(1200,'estimate',{id:'charge2',delay:600});
        speak(1900,['第二家湖西快充站，现在多开七分钟。']);
        add(300000,'traffic',{id:'charge2',extra:branch?720:360});
        say(300400,0,'第二家现在绕路不超过八分钟就帮我加上。');duration=301000;break;
      case '06':
        add(300,'media',{action:'select',index:3});
        say(42600,0,branch?'下次我上车，音乐等我开口再放。':'下次我上车，音乐就从停下的地方接着放。');
        power(46200,'off');power(28846200,'on');duration=28846800;break;
      case '07':
        say(500,0,'明天我第一次上车时，提醒我去取票。');
        speak(1000,['好，明天你第一次上车，我会提醒你。']);
        power(3000,'off');add(3200,'occupant',{seat:0,person:null});
        add(86400000,'occupant',{seat:0,person:branch?'许宁':'林川'});
        power(86401000,'on');duration=86401800;break;
      case '08':
        navigate(200,'office');
        say(400,0,'到公司停好车，提醒我拿样品。');
        speak(700,['好，到了公司停好车提醒你。']);
        add(2000,'drive');add(44000,'park');
        say(46000,0,branch?'拿样品那件事，取消提醒吧。':'拿样品那件事，提醒照旧。');
        add(50000,'drive');duration=arrival(50000);break;
      case '09':
        say(200,0,'找两个快充站，把名字念给我。');
        add(600,'lookup',{query:'快充',limit:2,delay:6000});
        say(1700,0,branch?'先放歌吧，充电站不用查了。':'先放歌吧，充电站查好了告诉我。');
        add(1900,'media',{action:'play'});duration=6800;break;
      case '12':{
        navigate(200,'office');add(400,'drive');
        navigate(1800000,'home');add(1800200,'drive');
        const end=arrival(1800200);
        say(end-13700,0,'查两家餐厅，回头报个名字。另外，到家停好车提醒我拿包。');
        add(end-12900,'lookup',{query:'餐厅',limit:2,delay:13100});
        speak(end-12500,['好，到家我会提醒你，餐厅也在查了。']);
        say(end-4200,0,branch?'拿包的提醒不用了。':'餐厅不用查了。');
        duration=end+600;break;
      }
      case '10':
        navigate(200,'airport');show(500,['charge2']);speak(600,['可以去湖西快充站。']);
        say(2000,0,'刚才那站绕路八分钟以内就加。');
        add(2400,'estimate',{id:'charge2',delay:4500});
        if(branch)navigate(4100,'station');
        duration=7400;break;
      case '11':
        // The car starts at home. Move it away before the delegations are made.
        navigate(200,'office');add(400,'drive');
        say(1800000,0,'第一次到学校停车提醒我拿书，第一次到家停车提醒我拿钥匙。');
        speak(1800500,['好，到学校提醒你拿书，到家提醒你拿钥匙。']);
        power(1802500,'off');power(5400000,'on');
        navigate(5400500,branch?'home':'school');add(5402000,'drive');
        duration=arrival(5402000);break;
      case '13':
        say(100,0,'附近有什么吃的？');
        show(600,['restaurant1','restaurant2','restaurant3']);
        speak(800,['第一家，松林小馆。','第二家，青禾餐厅。','第三家，东桥食堂。']);
        add(branch?2900:1900,'call',{action:'incoming',name:'周予'});
        add(4200,'call',{action:'answer'});add(11300,'call',{action:'end'});
        say(13200,0,'你刚才完整念完的最后一家叫什么？');duration=14000;break;
    }
    return {...spec,branch,actions,duration};
  }
  globalThis.Comparisons={definitions,build};
  if(typeof module!=='undefined'&&module.exports)module.exports=globalThis.Comparisons;
})();
