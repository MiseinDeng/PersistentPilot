/* 澜江市 · a small, fictional routing graph shared by the simulator and canvas.
 * Coordinates are in map units, north is -Y. Route progress is measured in metres.
 * No DOM or clock dependencies. */
(function (root) {
  'use strict';

  const METRES = 8.8;
  const HOME = 'home', DEFAULT_DEST = 'museum';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const key = (i, j) => i + ':' + j;
  const norm = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const bearing = (a, b) => (Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI + 360) % 360;
  // Wide rural blocks around the city leave room to fit longer airport trips
  // on tall phone displays without cropping either end of the route.
  const xs = [-3610,-3020,-2450,-1990,-1640,
    -1380,-1250,-1140,-1015,-906,-818,-722,-622,-529,-451,-359,-287,-201,-116,-67,
    0,77,157,242,338,495,575,663,730,810,924,1007,1085,1186,1278,1380,1497,1630,1762,1895,2010,2155,
    2410,2830,3190,3800,4470];
  const ys = [-2760,-2320,-1890,-1540,
    -1300,-1170,-1070,-956,-882,-782,-687,-588,-499,-429,-353,-289,-218,-154,-65,
    0,74,166,243,335,439,528,631,720,824,936,1053,1163,1291,1423,
    1580,1790,1990,2190];
  const west = -xs.indexOf(0), north = -ys.indexOf(0);
  const south = north+ys.length-1, east = west+xs.length-1;
  const xAt = i => xs[i-west], yAt = j => ys[j-north];
  const mid = 416.5;
  // The riverbanks and the roads use the same continuous deformation. Keep the
  // water gap impassable except at named bridge edges in the road graph.
  function project(u, v) {
    const bend = -105 * Math.tanh((v + 124)/175) + 38 * Math.sin((v + 402)/129);
    const shore = u < 338 ? clamp((u + 95)/433,0,1) : clamp((950-u)/455,0,1);
    const skew = -0.115*v - 24*Math.sin(v/134) + 22*Math.sin((v + u/3)/300);
    const x = u + shore*bend + (1-shore)*skew;
    const y = v - 0.086*u - 15*Math.sin(u/98) + 16*Math.sin((v/3+u)/137)
      + 8*Math.sin((u - 40)/69 + v/168);
    return {x,y};
  }
  function river(v, side=0) {
    const radius = 45 + 6 * Math.sin(v/61) + 3 * Math.sin(v/29);
    return project(mid + side*radius + 3*Math.sin(v/37), v);
  }
  const eastWest = [
    '野渡路','静水路','云山路','临川路',
    '凌霄路','鹭山路','湖滨北路','北环路','凤起路','天河街','双塔路','云顶大道','书院路','花苑路',
    '清川路','望海路','澜江大道','云锦路','梧桐大道','安和路','星河路','惠民街','南环路','天宁路',
    '青浦路','林荫路','南湖大道','丰年路','洄湾路','山景路','商港路','越秀路','柳泉路','云港大道',
    '向海路','明江路','银沙路','南沙路'
  ];
  const northSouth = [
    '青松路','谷雨路','春华路','林塘路','苏堤路',
    '西湾路','古镇路','大方街','洲西路','霞飞路','桂花路','书香路','体育大道','梅岭路','百花路',
    '长新路','锦绣路','朝阳大道','林溪路','月溪路','云栖路','双井路','环城路','玉兰路','滨江西路',
    '滨江东路','美术馆路','望江路','兴业大道','荷风路','江南大道','望潮路','泉心路','浦东路',
    '沙洲路','机场大道','河口路','清源路','港桥路','东环路','溪山路','东海路',
    '观澜路','晓风路','银滩路','石塘路','东港路'
  ];
  const bridges = new Map([[-13,'双溪大桥'],[-9,'沐风大桥'],[-6,'玉川大桥'],[-3,'澜江大桥'],[1,'星河大桥'],[4,'天宁大桥'],[8,'南湖大桥'],[12,'商港大桥']]);
  const avenueH = new Set([-13,-9,-6,-3,-1,1,4,8,12]);
  const avenueV = new Set([-12,-8,-5,-2,2,4,5,8,12,15,18]);
  const nodes = new Map(), edges = [];
  const node = (i,j) => nodes.get(key(i,j));
  for (let j=north; j<=south; ++j) {
    for (let i=west; i<=east; ++i) {
      const id=key(i,j);
      nodes.set(id, { ...project(xAt(i),yAt(j)), id,i,j, adjacent:[] });
    }
  }
  function edge(i,j,ii,jj,road,kind,speed) {
    const from = node(i,j), to = node(ii,jj);
    const points = [];
    // Bridges are chords. Elsewhere streets follow the contour of their blocks.
    const samples = kind==='bridge' ? 1 : i===ii && (i===4 || i===5) ? 8 : 4;
    for (let k=0; k<=samples; ++k) {
      const t=k/samples;
      points.push(project(xAt(i)*(1-t)+xAt(ii)*t,yAt(j)*(1-t)+yAt(jj)*t));
    }
    let metres=0;
    for (let k=1;k<points.length;k++) metres += norm(points[k-1],points[k])*METRES;
    const e={a:from.id,b:to.id,road,kind,speed,points,metres,seconds:metres*3.6/speed};
    const index=edges.push(e)-1;
    from.adjacent.push({next:to.id,index,reverse:false});
    to.adjacent.push({next:from.id,index,reverse:true});
  }
  for (let j=north; j<=south; ++j) {
    for (let i=west;i<=east;++i) {
      if (i<east) {
        if (i===4) {
          if (bridges.has(j)) edge(i,j,i+1,j,bridges.get(j),'bridge',48);
        } else {
          const major=avenueH.has(j), speed=j===-1?45:j===-3?39:major?40:27;
          edge(i,j,i+1,j,eastWest[j-north],major?'artery':'street',speed);
        }
      }
      if (j<south) {
        const major=avenueV.has(i);
        edge(i,j,i,j+1,northSouth[i-west],major?'artery':'street',i===2?46:major?39:27);
      }
    }
  }
  // Long radial avenues on both banks. Neither crosses the water.
  for (let i=-12; i<4; ++i) {
    const j=-3-i;
    edge(i,j,i+1,j-1,'西城快速路','express',55);
  }
  for (let i=5; i<20; ++i) {
    const j=9-i;
    edge(i,j,i+1,j-1,'东城大道','express',52);
  }
  const definitions = [
    ['home','云栖里','住宅','云栖路 18 号',0,0,'home','家 住处 小区 回家'],
    ['museum','滨江美术馆','文化','美术馆路 16 号',6,-4,'art','美术馆 画展 艺术 展览'],
    ['office','星河科技园','办公','星河路 108 号',-2,1,'building','公司 上班 科创中心'],
    ['school','澜江实验学校','教育','云锦路 8 号',3,-2,'school','小学 中学 接孩子'],
    ['airport','澜江国际机场','交通','机场大道 1 号',15,-9,'plane','飞机 航站楼 乘机'],
    ['station','澜江东站','交通','江南大道 68 号',10,4,'train','高铁站 火车站 火车 高铁'],
    ['charge1','东桥快充站','充电','滨江东路 117 号',5,1,'charge','充电站 快充 电桩 补能 东桥站'],
    ['charge2','湖西快充站','充电','花苑路 21 号',3,-6,'charge','充电站 快充 电桩 补能 湖西站'],
    ['coffee1','松林咖啡','咖啡','梧桐大道 76 号',1,-1,'coffee','咖啡店 松林店'],
    ['coffee2','青禾咖啡','咖啡','兴业大道 29 号',8,2,'coffee','咖啡店 青禾店'],
    ['park','月湖公园','公园','云栖路 126 号',0,-3,'park','散步 花园 露营 景点'],
    ['restaurant1','松林小馆','餐饮','月溪路 21 号',-1,-2,'food','餐厅 饭店 美食 松林'],
    ['restaurant2','青禾餐厅','餐饮','滨江东路 56 号',5,-2,'food','饭店 美食 吃饭 青禾'],
    ['restaurant3','东桥食堂','餐饮','清川路 81 号',7,-5,'food','餐厅 饭店 美食 东桥'],
    ['mall','澜江中心','购物','环城路 59 号',2,1,'shop','商场 超市 购物中心'],
    ['parking','江畔停车场','停车','滨江西路 6 号',4,-4,'parking','车位 泊车'],
    ['hospital','市第一医院','医疗','望海路 27 号',-2,-4,'hospital','就医 急诊'],
    ['library','澜江市图书馆','文化','望海路 52 号',2,-4,'art','书店 借书'],
    ['stadium','市体育中心','休闲','花苑路 38 号',0,-6,'sport','体育馆 球场 运动'],
    ['pier','南岸码头','休闲','滨江西路 801 号',4,3,'park','渡口 公园 滨水'],
    ['hotel','江湾酒店','酒店','兴业大道 99 号',8,-1,'hotel','宾馆 住宿'],
    ['concert','澜江音乐厅','文化','澜江大道 78 号',8,-3,'art','音乐会 剧院'],
    ['market','锦绣集市','购物','锦绣路 38 号',-4,-1,'shop','市场 菜市场 购物'],
    ['plain','南苑社区','住宅','南环路 19 号',0,3,'home','小区'],
    ['island','花港湿地','公园','云顶大道 78 号',8,-8,'park','公园 湿地 观鸟']
  ];
  const byId=new Map(), byNode=new Map(), keywords=new Map();
  const places=definitions.map(([id,name,category,address,i,j,icon,aliases])=>{
    const {x,y}=node(i,j);
    const place=Object.freeze({id,name,category,address,icon,x,y});
    byId.set(id,place); byNode.set(id,key(i,j));
    keywords.set(id,[name,category,address,aliases,id].join(' ').toLowerCase());
    return place;
  });
  Object.freeze(places);
  function get(id) { return byId.get(id); }
  function search(query='') {
    const terms=String(query??'').trim().toLowerCase().split(/\s+/);
    return places.filter(p=>terms.every(term=>keywords.get(p.id).includes(term)));
  }
  function placeNode(id) {
    const n=byNode.get(id);
    if (!n) throw new RangeError('未找到地点 '+String(id));
    return n;
  }

  function closestEdge(p) {
    let best=null, dist=Infinity;
    for (const e of edges) {
      for (let a=1;a<e.points.length;++a) {
        const u=e.points[a-1], v=e.points[a];
        const dx=v.x-u.x, dy=v.y-u.y;
        const t=clamp(((p.x-u.x)*dx+(p.y-u.y)*dy)/(dx*dx+dy*dy),0,1);
        const q={x:u.x+t*dx,y:u.y+t*dy};
        const d=(q.x-p.x)**2+(q.y-p.y)**2;
        if (d<dist) { dist=d; best={e,a,q}; }
        if (dist<1e-16) return best;
      }
    }
    return best;
  }
  function origins(from) {
    if (typeof from==='string') {
      const id=placeNode(from), n=nodes.get(id);
      return [{id,points:[{x:n.x,y:n.y}],cost:0}];
    }
    if (!from || !Number.isFinite(from.x) || !Number.isFinite(from.y)
        || Math.abs(from.x)>10000 || Math.abs(from.y)>10000) {
      throw new RangeError('起点坐标无效');
    }
    const start={x:from.x,y:from.y};
    const {e,a,q}=closestEdge(start);
    // Both directions on an existing segment are legal. Starting halfway along a
    // street must not teleport the car back to its previous intersection.
    function join(id,tail) {
      const points=[start,q,...tail];
      let cost=0;
      for (let i=1;i<points.length;++i) cost+=norm(points[i],points[i-1])*METRES*3.6/e.speed;
      return {id,points,cost,road:e.road,speed:e.speed};
    }
    return [join(e.a,e.points.slice(0,a).reverse()),join(e.b,e.points.slice(a))];
  }
  function fastest(origins,end) {
    // This graph is small. A binary heap also keeps route previews cheap when
    // computing detours for several alternatives in the same frame.
    const heap=[], costs=new Map(), previous=new Map();
    function push(id,cost,prev) {
      if (cost>=(costs.get(id)??Infinity)) return;
      costs.set(id,cost);previous.set(id,prev);
      let p=heap.length;
      while (p>0 && heap[(p-1)>>1].cost>cost) {
        const parent=(p-1)>>1;
        heap[p]=heap[parent]; p=parent;
      }
      heap[p]={id,cost};
    }
    function pop() {
      const first=heap[0], last=heap.pop();
      if (heap.length) {
        let k=0;
        while (2*k+1<heap.length) {
          let child=2*k+1;
          if (child+1<heap.length && heap[child+1].cost<heap[child].cost) child++;
          if (heap[child].cost>=last.cost) break;
          heap[k]=heap[child]; k=child;
        }
        heap[k]=last;
      }
      return first;
    }
    for (const start of origins) push(start.id,start.cost,{start});
    while (heap.length) {
      const here=pop();
      if (here.cost!==costs.get(here.id)) continue;
      if (here.id===end) break;
      for (const link of nodes.get(here.id).adjacent) {
        const e=edges[link.index];
        push(link.next,here.cost+e.seconds,{id:here.id,e,reverse:link.reverse});
      }
    }
    const sections=[];
    let step=previous.get(end);
    if (!step) throw new RangeError('不可达的地点');
    while (!step.start) {
      const {points,road,speed}=step.e;
      sections.push({points:step.reverse?points.slice().reverse():points,road,speed});
      step=previous.get(step.id);
    }
    return [step.start,...sections.reverse()];
  }
  function route(from,destId,via=[]) {
    if (!Array.isArray(via)) throw new RangeError('途经点需要数组');
    const points=[], stops=[], turns=[];
    let start=origins(from), distanceM=0,durationS=0;
    for (const id of [...via,destId]) {
      const target=placeNode(id);
      for (const section of fastest(start,target)) {
        for (const p of section.points) {
          const prev=points[points.length-1];
          if (prev) {
            const d=norm(prev,p)*METRES;
            if (d<1e-7) continue;
            distanceM+=d;
            durationS+=d*3.6/section.speed;
            prev.road=section.road;
          }
          points.push({x:p.x,y:p.y,m:distanceM,road:section.road||get(id).name});
        }
      }
      stops.push({id,m:distanceM});
      start=origins(id);
    }
    for (let i=1;i+1<points.length;i++) {
      const a=points[i-1],b=points[i],c=points[i+1];
      const deg=(bearing(b,c)-bearing(a,b)+540)%360-180;
      if (Math.abs(deg)>40 || (a.road!==b.road && b.road.endsWith('大桥'))) {
        turns.push({m:b.m,road:b.road,direction:Math.abs(deg)<=40?'straight':deg>0?'right':'left'});
      }
    }
    turns.push({m:distanceM,road:get(destId).name,direction:'arrive'});
    return {points,distanceM,durationS,via:via.slice(),destId,stops,turns};
  }
  function progress(r,m) { return clamp(Number(m)||0,0,r.distanceM); }
  function at(r,m=0) {
    const list=r.points,d=progress(r,m);
    if (list.length===1) return {x:list[0].x,y:list[0].y,bearing:0,road:list[0].road};
    let lo=0, hi=list.length-1;
    while (hi-lo>1) {
      const mid=(hi+lo)>>1;
      if (list[mid].m<=d) lo=mid;
      else hi=mid;
    }
    const a=list[lo],b=list[hi],t=clamp((d-a.m)/(b.m-a.m),0,1);
    return {x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y),bearing:bearing(a,b),road:a.road};
  }
  function nextTurn(r,m=0) {
    const d=progress(r,m), t=r.turns.find(item=>item.m>d+1e-5)||r.turns[r.turns.length-1];
    return {distanceM:Math.max(t.m-d,0),road:t.road,direction:t.direction};
  }
  const geometry={edges,xAt,yAt,west,east,north,south,project,river};
  root.City=Object.freeze({HOME,DEFAULT_DEST,places,get,search,route,at,nextTurn,geometry,metresPerUnit:METRES});
  if (typeof module!=='undefined' && module.exports) module.exports=root.City;
})(globalThis);
