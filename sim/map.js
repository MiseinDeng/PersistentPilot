/* Offline vector map for 澜江市. Only the route overlay and car move between
 * ordinary frames. The street geometry is also the simulator's routing graph. */
(function (root) {
  'use strict';
  const City = root.City;
  const {west, east, north, south, xAt, yAt, project, river, edges} = City.geometry;
  const PI = Math.PI, TAU = PI*2, STEP = 1.36;
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
  const font='"Microsoft YaHei UI","PingFang SC","Noto Sans CJK SC",system-ui,sans-serif';
  const esc=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
  const same=(a,b)=>Math.abs(a-b)<1e-5;
  const stops=new Map(City.places.map(p=>[p.id,p]));
  function outline(ctx,points,close=false) {
    ctx.beginPath(); ctx.moveTo(points[0].x,points[0].y);
    for (let i=1;i<points.length;i++) ctx.lineTo(points[i].x,points[i].y);
    if (close) ctx.closePath();
  }
  function stroke(ctx,color,width) {
    ctx.strokeStyle=color; ctx.lineWidth=width; ctx.stroke();
  }
  function fill(ctx,color) { ctx.fillStyle=color; ctx.fill(); }
  function dot(ctx,x,y,r,color) {
    ctx.beginPath(); ctx.arc(x,y,r,0,TAU); fill(ctx,color);
  }
  function text(ctx,label,x,y,size,color,weight=500,halo='#12202c',align='center') {
    ctx.font=weight+' '+size+'px '+font;
    ctx.textAlign=align;ctx.textBaseline='middle';
    ctx.lineWidth=size<13?2.8:3.5;ctx.strokeStyle=halo;
    ctx.strokeText(label,x,y);ctx.fillStyle=color;ctx.fillText(label,x,y);
  }
  function rnd(seed) {
    let v=seed>>>0;
    return ()=>{ v=(Math.imul(v,1664525)+1013904223)>>>0;return v/4294967296; };
  }
  const rect=(x,y,w,h)=>({x,y,w,h});
  function overlaps(a,b,pad=0) {
    return !(a.x+a.w+pad<b.x || a.y+a.h+pad<b.y || b.x+b.w+pad<a.x || b.y+b.h+pad<a.y);
  }
  function bounds(points){
    let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
    for (const p of points) {x=Math.min(x,p.x);y=Math.min(y,p.y);r=Math.max(r,p.x);b=Math.max(b,p.y);}
    return rect(x,y,r-x,b-y);
  }
  function smooth(ctx,pts,r) {
    ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y);
    for (let i=1;i+1<pts.length;i++) {
      const a=pts[i-1],b=pts[i],c=pts[i+1];
      const d1=esc(a,b),d2=esc(b,c);
      if(d1<0.01 || d2<0.01) continue;
      const d=Math.min(r,0.46*d1,0.46*d2);
      ctx.lineTo(b.x+(a.x-b.x)*d/d1,b.y+(a.y-b.y)*d/d1);
      ctx.quadraticCurveTo(b.x,b.y,b.x+(c.x-b.x)*d/d2,b.y+(c.y-b.y)*d/d2);
    }
    const p=pts[pts.length-1];ctx.lineTo(p.x,p.y);
  }
  const land=['#182733','#172632','#172631','#182833','#172633','#182732'];
  const roof=['#213340','#20303e','#1e313e','#22323e','#213340','#1d2e3b'];
  const parkLots=new Set(['-1:-4','0:-4','0:-3','-3:-2','1:-5','3:-6','5:-1','6:-3','7:-5','1:1','2:0','6:0','-2:0','-4:-5','0:2','3:2','8:-2','9:-6','8:-4','-6:-3','3:-2','-1:-6']);
  const lots=[];
  for(let j=north;j<south;j++) {
    for (let i=west;i<east;i++) {
      if (i===4) continue;
      const l=xAt(i),r=xAt(i+1),t=yAt(j),b=yAt(j+1);
      const seed=(i+33)*6517+(j+95)*34367;
      const noise=rnd(seed);
      const outer=Math.abs(i)>15 || Math.abs(j)>12;
      const park=parkLots.has(i+':'+j) || (Math.abs(i)>5||Math.abs(j)>6) && noise()<(outer ? .31 : .093);
      const corners=[project(l,t),project(r,t),project(r,b),project(l,b)];
      lots.push({i,j,seed,l,r,t,b,corners,area:bounds(corners),park});
    }
  }
  const streetEdges=edges.map(e=>({...e,area:bounds(e.points)}));
  const reach=['street','artery','express','bridge'];
  function parcel(ctx,l,t,r,b) {
    const u=project(l,t),v=project(r,t),w=project(r,b),z=project(l,b);
    ctx.moveTo(u.x,u.y);ctx.lineTo(v.x,v.y);ctx.lineTo(w.x,w.y);ctx.lineTo(z.x,z.y);ctx.closePath();
  }
  // Draw service roads and footprints in local block coordinates. A block
  // keeps its own seed, so its internal layout never changes during a pan.
  function drawBlock(ctx,lot,s) {
    const {l,r,t,b,park,seed,i,j}=lot, random=rnd(seed);
    const w=r-l,h=b-t;
    if (park) {
      ctx.beginPath();parcel(ctx,l,t,r,b);
      fill(ctx,(i+j)%2?'#193a35':'#193933');
      if(s<.33) return;
      ctx.save();ctx.clip();
      for(let k=0;k<13;k++) {
        const p=project(l+random()*w,t+random()*h);
        dot(ctx,p.x,p.y,4+random()*12,k%3?'#1c3e36':'#193832');
      }
      const path=(u,v)=>project(l+u*w,t+v*h);
      const p=path(.23+random()*.3,0),q=path(.18+random()*.4,.65),a=path(1,.3+random()*.33);
      const d=path(.33+random()*.47,1),f=path(.35,.8);
      ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.quadraticCurveTo(q.x,q.y,a.x,a.y);
      ctx.moveTo((p.x+2*q.x+a.x)/4,(p.y+2*q.y+a.y)/4);ctx.quadraticCurveTo(f.x,f.y,d.x,d.y);
      stroke(ctx,'#275048',1.35);
      if((i===0 && j===-3) || (i+4*j)%9===0 && i+j!==-4 && i+j!==8) {
        // Curved shorelines in the local coordinates of the park.
        const pond=[],phase=random()*TAU;
        for(let k=0;k<32;k++) {
          const theta=TAU*k/32;
          const r=1+.16*Math.sin(3*theta+phase)+.07*Math.cos(5*theta-phase);
          pond.push(path(.49+.31*r*Math.cos(theta),.53+.25*r*Math.sin(theta)-.11*Math.cos(theta)));
        }
        outline(ctx,pond,true);fill(ctx,'#123d52');
        stroke(ctx,'#225054',1.55);
      }
      ctx.restore();
      return;
    }
    ctx.beginPath();parcel(ctx,l,t,r,b);
    fill(ctx,land[Math.floor(random()*land.length)]);
    if(s<.30) return;
    const nx=w>95?4:2+(random()>.5?1:0);
    const ny=h>96?4:2+(random()>.42?1:0);
    const x=[l], y=[t];
    for(let k=1;k<nx;k++) x.push(l+w*(k+(random()-.5)*.37)/nx);
    for(let k=1;k<ny;k++) y.push(t+h*(k+(random()-.5)*.36)/ny);
    x.push(r);y.push(b);
    const cross=random()>.48, cut=1+Math.floor(random()*(cross?nx-1:ny-1));
    ctx.beginPath();
    function lane(x0,y0,x1,y1) {
      const a=project(x0,y0),z=project(x1,y1);
      ctx.moveTo(a.x,a.y);ctx.lineTo(z.x,z.y);
    }
    for(let k=1;k<nx;k++) lane(x[k],t,x[k],k===cut&&!cross?y[ny-1]:b);
    for(let k=1;k<ny;k++) lane(k===cut&&cross?x[1]:l,y[k],r,y[k]);
    stroke(ctx,'#2c3d49',clamp(1.65*s,.72,3.1)/s);
    if(s<.47) return;
    for(let m=0;m<nx;m++) for(let n=0;n<ny;n++) {
      const x0=x[m]+(m===0?4:1.8),x1=x[m+1]-(m===nx-1?4:1.8);
      const y0=y[n]+(n===0?4:1.8),y1=y[n+1]-(n===ny-1?4:1.8);
      const gap=1+random()*1.9,style=random(),tint=random();
      const col=style<.06?'#1d3735':roof[Math.floor(tint*roof.length)];
      if (x1-x0<6 || y1-y0<6 || style>.965) continue;
      ctx.beginPath();
      if (style>.78 && x1-x0>10 && y1-y0>10) {
        const xm=x0+(x1-x0)*.45,ym=y0+(y1-y0)*.54;
        parcel(ctx,x0,y0,xm,y1);
        parcel(ctx,xm,style>.89?ym:y0,x1,style>.89?y1:ym);
      } else if (style<.15 || style>.75) {
        parcel(ctx,x0+gap*.35,y0+gap*.35,x1-gap*.35,y1-gap*.35);
      } else if (style<.42) {
        const xm=x0+(x1-x0)*.48;
        parcel(ctx,x0,y0,xm-gap*.5,y1-gap);
        parcel(ctx,xm+gap*.5,y0+gap,x1,y1);
      } else {
        const ym=y0+(y1-y0)*.46;
        parcel(ctx,x0,y0,x1-gap,ym-gap*.4);
        parcel(ctx,x0+gap,ym+gap*.4,x1,y1);
      }
      fill(ctx,col);
      if (s>1.4 && style>.75) stroke(ctx,'#2b404e',.45);
    }
  }
  function drawRiver(ctx,view,s) {
    const first=Math.floor((view.y-160)/8)*8, last=view.y+view.h+150;
    const left=[],right=[];
    for(let v=first;v<=last;v+=8) {
      left.push(river(v,-1));right.push(river(v,1));
    }
    outline(ctx,[...left,...right.slice().reverse()],true);
    stroke(ctx,'#15382f',37);
    stroke(ctx,'#25483e',11);
    stroke(ctx,'#1c5260',4);
    fill(ctx,'#103e5b');
    if(s<.24) return;
    for (let k=-3;k<=3;k++) {
      const band=[];
      for(let v=first;v<=last;v+=8) band.push(river(v,k/4.1));
      outline(ctx,band);
      stroke(ctx,k%2?'#113f5c':'#113c58',5.5);
    }
    // Piers lie flat on the river bank. Leave gaps for the bridges.
    for(const [v,side] of [[-425,-1],[-264,1],[-128,-1],[-34,1],[16,1],[218,-1],[449,1]]) {
      const p=river(v,side),q=river(v,side*.78);
      ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);stroke(ctx,'#334e59',3);
      ctx.beginPath();ctx.moveTo(q.x,q.y-4);ctx.lineTo(q.x,q.y+4);stroke(ctx,'#385564',2.4);
    }
  }
  function drawStreets(ctx,visible,s) {
    const width=clamp(s**.59,.48,1.7)/s;
    for(const kind of reach) {
      ctx.beginPath();
      for(const e of visible) {
        if (kind!==e.kind) continue;
        const p=e.points;
        ctx.moveTo(p[0].x,p[0].y);
        for(let i=1;i<p.length;i++) ctx.lineTo(p[i].x,p[i].y);
      }
      if (kind==='street') {
        stroke(ctx,'#14212b',5.5*width);
        stroke(ctx,'#334653',3.35*width);
      } else if (kind==='artery') {
        stroke(ctx,'#11212d',8.3*width);
        stroke(ctx,'#41535f',6.2*width);
        stroke(ctx,'#293e4a',1.22*width);
      } else if(kind==='express') {
        stroke(ctx,'#101c24',11.3*width);
        stroke(ctx,'#53616a',9*width);
        stroke(ctx,'#263945',1.65*width);
      } else {
        stroke(ctx,'#0b2638',10.6*width);
        stroke(ctx,'#516570',7.6*width);
        stroke(ctx,'#263f50',1.4*width);
      }
    }
  }
  // A few legible, locally drawn point symbols. No font icon or tile requests.
  const glyphs={
    charge:['M1 -6 L-4 1 L0 1 L-1 6 L4 -1 L0 -1Z','#62cfab',true],
    coffee:['M-5 -3 H2 V1 Q2 4 -1 4 H-2 Q-5 4 -5 1 Z M2 -2 H4 Q6 -2 5 0 Q4 2 2 2 M-5 6 H4','#e2b486'],
    food:['M-3 -5 V5 M-5 -5 V-2 Q-5 0 -3 0 Q-1 0 -1 -2 V-5 M4 5 V-5 Q1 -4 1 1 H4','#d69977'],
    park:['M0 -6 L-4 -1 H-2 L-5 3 H-1 V6 H1 V3 H5 L2 -1 H4 Z','#6dbb91',true],
    art:['M-5 -2 L0 -5 L5 -2 Z M-4 0 V3 M0 0 V3 M4 0 V3 M-5 5 H5','#a99dd8'],
    building:['M-4 5 V-4 H3 V5 M-5 5 H5 M-1 -1 H0 M-1 2 H0','#92b4cc'],
    home:['M-5 0 L0 -5 L5 0 M-4 0 V4 H4 V0 M0 4 V1','#8faec6'],
    hospital:['M-4 0 H4 M0 -4 V4','#de8f89'],
    school:['M-6 -2 L0 -5 L6 -2 L0 1 Z M-4 0 V3 Q0 5 4 3 V0 M6 -2 V2','#91afd8'],
    parking:['M-2 5 V-5 H1 A3 3 0 0 1 1 1 H-2','#80b8df'],
    hotel:['M-5 -4 V5 M-5 2 H5 V5 M-1 2 V-2 H3 Q5 -2 5 2 M-4 -1 H-3','#b2a7d5'],
    shop:['M-5 -2 H5 L4 5 H-4 Z M-2 -2 Q-2 -8 0 -6 Q2 -6 2 -2','#ba99c8'],
    train:['M-4 3 V-4 Q0 -6 4 -4 V3 Z M-3 3 L-5 5 M3 3 L5 5 M-4 -1 H4','#7eafdc'],
    plane:['M0 -6 L1 -6 L1 -1 L6 1 L6 2 L1 1 V4 L3 5 V6 L0 5 L-3 6 V5 L-1 4 V1 L-6 2 V1 L-1 -1 V-5Z','#91b6e2',true],
    sport:['M-4 0 A4 4 0 1 0 4 .01 A4 4 0 1 0 -4 0 M0 -4 V4 M-4 0 H4','#8db8ad']
  };
  const paths={};
  function pointSymbol(ctx,p,icon,selected) {
    const [d,color,solid]=glyphs[icon]||glyphs.park;
    const mark=paths[icon] || (paths[icon]=new Path2D(d));
    ctx.save();ctx.translate(p.x,p.y);
    if(selected) {
      dot(ctx,0,0,18,'#52e7c958');dot(ctx,0,0,13,'#dcfff8');
    }
    dot(ctx,0,0,10.5,'#0e202e');
    dot(ctx,0,0,9,selected?'#62e7d1':color);
    if (solid) {ctx.fillStyle='#162733';ctx.fill(mark);}
    else {ctx.strokeStyle='#142732';ctx.lineWidth=icon==='hospital'?2.6:1.4;ctx.stroke(mark);}
    ctx.restore();
  }
  function drawFlag(ctx,p) {
    ctx.save();ctx.translate(p.x,p.y);
    dot(ctx,0,0,6,'#0a1926');dot(ctx,0,0,3.3,'#ff9777');
    ctx.beginPath();ctx.moveTo(0,-3);
    ctx.bezierCurveTo(-4,-9,-15,-17,-15,-26);
    ctx.bezierCurveTo(-15,-46,15,-46,15,-26);
    ctx.bezierCurveTo(15,-17,4,-9,0,-3);
    ctx.closePath();
    stroke(ctx,'#15212b',4);fill(ctx,'#ff8f76');
    ctx.beginPath(); ctx.moveTo(-5,-19);ctx.lineTo(-5,-33);
    ctx.bezierCurveTo(-1,-36,1,-30,6,-33);
    ctx.lineTo(6,-25);ctx.bezierCurveTo(1,-22,-1,-28,-5,-25);
    ctx.closePath();fill(ctx,'#341b20');stroke(ctx,'#341b20',1.4);
    ctx.restore();
  }
  function drawCar(ctx,p,bearing) {
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(bearing*PI/180);
    const glow=ctx.createRadialGradient(0,0,10,0,0,43);
    glow.addColorStop(0,'#4eecd677');glow.addColorStop(1,'#4eecd600');
    dot(ctx,0,0,43,glow);
    const cone=ctx.createLinearGradient(0,0,0,-65);
    cone.addColorStop(0,'#86fff798');cone.addColorStop(1,'#86fff700');
    ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,66,-2*PI/3,-PI/3);ctx.closePath();fill(ctx,cone);
    dot(ctx,0,0,22,'#18484e85');stroke(ctx,'#7ef9e7ad',1.2);
    ctx.beginPath();ctx.moveTo(0,-19);ctx.lineTo(13,13);ctx.lineTo(0,8);ctx.lineTo(-13,13);ctx.closePath();
    stroke(ctx,'#06232d',7);stroke(ctx,'#f2ffff',4);fill(ctx,'#44e1cb');
    ctx.beginPath();ctx.moveTo(0,-16);ctx.lineTo(11,11);ctx.lineTo(0,7);ctx.closePath();fill(ctx,'#1caeaa');
    ctx.restore();
  }
  function drawRoute(ctx,screenPoints,progress,pos) {
    if (!screenPoints || screenPoints.length<2) return;
    const passed=screenPoints.filter(p=>p.m<progress),ahead=screenPoints.filter(p=>p.m>progress);
    const tip={x:pos.x,y:pos.y,m:progress};
    if(passed.length) {
      smooth(ctx,[...passed,tip],10);stroke(ctx,'#0b2331',9);stroke(ctx,'#407675',5);
    }
    if (!ahead.length) return;
    const rest=[tip,...ahead];
    smooth(ctx,rest,9);
    stroke(ctx,'#0b2934',12);
    ctx.save();ctx.shadowColor='#4cf3d749';ctx.shadowBlur=8;
    stroke(ctx,'#1fbba9',9);ctx.restore();
    stroke(ctx,'#53ecd0',6.4);
    let next=72;
    for (let i=1;i<rest.length;i++) {
      const a=rest[i-1],b=rest[i],len=esc(a,b);
      if (len<.05) continue;
      while(next<len) {
        const t=next/len,x=a.x*(1-t)+b.x*t,y=a.y*(1-t)+b.y*t;
        const turn=(u,v,w)=>Math.abs((v.x-u.x)*(w.y-v.y)-(v.y-u.y)*(w.x-v.x))>.6*esc(u,v)*esc(v,w);
        const nearBend=(next<8 && i>1 && turn(rest[i-2],a,b)) ||
          (len-next<8 && i+1<rest.length && turn(a,b,rest[i+1]));
        if (!nearBend && esc({x,y},rest[rest.length-1])>25) {
          ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(b.y-a.y,b.x-a.x));
          ctx.beginPath();ctx.moveTo(-2.6,-3);ctx.lineTo(1.5,0);ctx.lineTo(-2.6,3);stroke(ctx,'#12665f',1.9);
          ctx.restore();
        }
        next+=106;
      }
      next-=len;
    }
  }
  const districts=[
    ['云栖区',-75,-100],['滨江新区',694,-170],['月湖区',158,-381],['云港区',812,84],['南岸区',125,210],
    ['西城区',-398,-317],['国际空港',1291,-731],['长桥区',447,-653],['星洲区',-395,302]
  ];
  const smallControls=w=>Number.isFinite(root.innerWidth)?root.innerWidth<=760:w<560;
  function reserved(w,h) {
    const compact=smallControls(w);
    return [
      rect(0,0,compact?184:277,compact?82:111),
      rect(w-(compact?108:194),0,compact?108:194,compact?66:78),
      rect(0,h-(compact?98:116),Math.min(w,compact?w:487),124),
      rect(w-(compact?62:82),h-(compact?157:211),86,215)
    ];
  }
  class CockpitMap {
    constructor(canvas,options={}) {
      this.canvas=canvas;
      this.ctx=canvas.getContext('2d',{alpha:false});
      this.base=document.createElement('canvas');
      this.bg=this.base.getContext('2d',{alpha:false});
      this.onPlace=options.onPlace;
      this.onViewChange=options.onViewChange;
      this.route=null;
      this._signature='';
      this.position={...City.get(City.HOME),bearing:0};
      this.progressM=0;
      this.selectedId=null;
      this.following=true;this.zoom=0;
      this._manualScale=null;
      this.camera={x:0,y:0,s:1};
      this.w=0;this.h=0;this.hits=[];
      this._pointers=new Map();
      this._listeners=[];
      this._bind();
      if(typeof ResizeObserver!=='undefined') {
        this._observer=new ResizeObserver(()=>this.resize());
        this._observer.observe(canvas);
      } else this._listen(root,'resize',()=>this.resize());
      this.resize();
    }
    _listen(el,name,func,opts) {
      el.addEventListener(name,func,opts);
      this._listeners.push(()=>el.removeEventListener(name,func,opts));
    }
    _bind() {
      const c=this.canvas;
      c.style.touchAction='none';
      c.style.cursor='grab';
      const local=e=>{const b=c.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top};};
      this._listen(c,'pointerdown',e=>{
        if(e.button!==0) return;
        const p=local(e);
        this._pointers.set(e.pointerId,p);
        c.setPointerCapture?.(e.pointerId);
        if(this._pointers.size===1) {
          this._drag={start:p,anchor:{...this.camera},moved:false};
        } else if(this._pointers.size===2) {
          const [a,b]=this._pointers.values();
          this._drag={pinch:Math.max(1,esc(a,b)),anchor:{...this.camera},
            start:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},moved:true};
        }
        c.style.cursor='grabbing';
      });
      this._listen(c,'pointermove',e=>{
        const p=local(e);
        if(!this._pointers.has(e.pointerId)) {
          if(!this._pointers.size) c.style.cursor=this._hit(p)?'pointer':'grab';
          return;
        }
        const drag=this._drag;
        this._pointers.set(e.pointerId,p);
        if(!drag) return;
        let s=drag.anchor.s,center=p;
        if(drag.pinch) {
          if(this._pointers.size!==2) return;
          const [a,b]=this._pointers.values();
          s=this._scale(s*esc(a,b)/drag.pinch);
          center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
        }
        if(!drag.moved && esc(p,drag.start)<5) return;
        drag.moved=true;
        this.following=false;
        this._manualScale=s;
        this.camera={
          x:drag.anchor.x+(drag.start.x-this.w/2)/drag.anchor.s-(center.x-this.w/2)/s,
          y:drag.anchor.y+(drag.start.y-this.h/2)/drag.anchor.s-(center.y-this.h/2)/s,s
        };
        this._limitPan();this._dirty=true;this._schedule();
      });
      const end=e=>{
        if(!this._pointers.has(e.pointerId)) return;
        const drag=this._drag;
        this._pointers.delete(e.pointerId);
        this._drag=null;
        if (this._pointers.size) {
          this._drag={start:this._pointers.values().next().value,anchor:{...this.camera},moved:true};
          return;
        }
        c.style.cursor='grab';
        if (e.type==='pointerup' && drag && !drag.moved) {
          const hit=this._hit(local(e));
          if(hit) this.onPlace?.(hit.place);
        } else this._notify();
      };
      this._listen(c,'pointerup',end);
      this._listen(c,'pointercancel',end);
      this._listen(c,'lostpointercapture',end);
      this._listen(c,'wheel',e=>{
        if(!e.deltaY) return;
        e.preventDefault();
        this._zoomAt(clamp(-e.deltaY/(e.deltaMode?3:105),-1,1),local(e),false);
      },{passive:false});
    }
    _hit(p) {
      return this.hits.find(item=>overlaps(item.box,rect(p.x,p.y,0,0),4));
    }
    _scale(s) {
      return clamp(s,Math.max(.09,this.w/7390,this.h/4350),4.8);
    }
    _limitPan() {
      const c=this.camera;
      c.x=clamp(c.x,xAt(west)+290+this.w/(2*c.s),xAt(east)-320-this.w/(2*c.s));
      c.y=clamp(c.y,yAt(north)+340+this.h/(2*c.s),yAt(south)-210-this.h/(2*c.s));
    }
    _project(p) {
      return {x:(p.x-this.camera.x)*this.camera.s+this.w/2,
        y:(p.y-this.camera.y)*this.camera.s+this.h/2};
    }
    _fit() {
      if(!this.w || !this.h) return;
      const {w,h,route,position,progressM}=this;
      const arr=route?[position,...route.points.filter(p=>p.m>progressM)]:[position];
      const box=bounds(arr);
      const compact=smallControls(w),dest=route && City.get(route.destId);
      const backWest=dest && dest.x<position.x;
      const mx=(box.x+box.w*.5),my=(box.y+box.h*.5);
      const left=clamp(w*.165,w<560?55:105,139);
      const byTools=[position,dest].some(p=>p && p.x>mx && p.y>my);
      const right=byTools?Math.max(left,compact?99:105):left;
      const marginTop=Math.min(h*.34,compact?122:(backWest||w<625?156:146));
      const marginBottom=Math.min(h*.37,compact?142:151);
      const s=this._scale(Math.min((w-left-right)/Math.max(1,box.w),
        (h-marginTop-marginBottom)/Math.max(1,box.h),route?1.62:1.05));
      this._fitScale=s;
      this.zoom=0;
      this._manualScale=null;
      this.camera={x:mx+(right-left)/2/s,y:my+(marginBottom-marginTop)/2/s,s};
      this._fitFrom=this.progressM;
      this._limitPan();this._dirty=true;
    }
    _follow() {
      if(!this.following || !this.w || !this.h) return;
      if(this._manualScale===null && this.route) {
        const delta=this.progressM-this._fitFrom;
        const leg=this.route.distanceM-this._fitFrom;
        if (delta<-.01 || (delta>leg*.53 && leg>1400)) this._fit();
        // The overview already contains the entire remaining path. A second,
        // stricter follow box would push the destination off narrow screens.
        return;
      }
      const p=this._project(this.position);
      const lo=Math.min(113,this.h*.29), hi=this.h-Math.min(136,this.h*.31);
      const dx=p.x-clamp(p.x,Math.min(89,this.w*.13),this.w-Math.min(101,this.w*.17));
      const dy=p.y-clamp(p.y,lo,hi);
      if(Math.abs(dx)+Math.abs(dy)>.1) {
        // Keep room ahead and avoid repainting the whole basemap on every tick.
        this.camera.x=this.position.x;
        this.camera.y=this.position.y-(lo+hi-this.h)/2/this.camera.s;
        this._limitPan();this._dirty=true;
      }
    }
    resize() {
      if (this._disposed) return;
      const box=this.canvas.getBoundingClientRect();
      const w=Math.round(box.width), h=Math.round(box.height);
      const dpr=clamp(root.devicePixelRatio||1,1,2);
      if(!w || !h || w===this.w && h===this.h && this.dpr===dpr) return;
      this.w=w; this.h=h; this.dpr=dpr;
      this.canvas.width=this.base.width=Math.round(w*dpr);
      this.canvas.height=this.base.height=Math.round(h*dpr);
      if (this.following) this._fit();
      else {this.camera.s=this._scale(this.camera.s);this._limitPan();}
      this._dirty=true;this._schedule();
    }
    update(data={}) {
      const last=this.position, lastM=this.progressM;
      const r=Object.prototype.hasOwnProperty.call(data,'route')?data.route:this.route;
      const m=Number.isFinite(data.progressM)?data.progressM:this.progressM;
      this.route=r?.points?.length?r:null;
      this.progressM=clamp(m,0,this.route?.distanceM||0);
      const p=data.position;
      if(p && Number.isFinite(p.x) && Number.isFinite(p.y)) this.position={x:p.x,y:p.y,bearing:p.bearing??(this.route?City.at(this.route,this.progressM).bearing:0)};
      else if(this.route) this.position=City.at(this.route,this.progressM);
      if ('selectedId' in data && this.selectedId!==data.selectedId) {
        this.selectedId=data.selectedId;this._dirty=true;
      }
      const signature=this.route?[r.destId,r.distanceM,r.points[0].x,r.points[0].y,...r.via].join('/'):'none';
      if(signature!==this._signature) {
        this._signature=signature;this.following=true;this._fit();this._notify();
      }
      if(!this._dirty && lastM===this.progressM && last.x===this.position.x &&
         last.y===this.position.y && last.bearing===this.position.bearing) return;
      if(this.route?.stops.some(t=>(t.m<lastM)!==(t.m<this.progressM))) this._dirty=true;
      this._follow();this._schedule();
    }
    _notify() {
      this.zoom=Math.log(this.camera.s/(this._fitScale||1))/Math.log(STEP);
      this.onViewChange?.({zoom:this.zoom,following:this.following});
    }
    _zoomAt(amount,anchor,keepFollowing) {
      const current=this.camera.s, s=this._scale(current*STEP**amount);
      if(same(s,current)) return;
      const dx=anchor.x-this.w/2,dy=anchor.y-this.h/2;
      this.camera.x+=dx*(1/current-1/s);
      this.camera.y+=dy*(1/current-1/s);
      this.camera.s=s;this._manualScale=s;
      this.following=keepFollowing;
      this._limitPan();this._dirty=true;this._schedule();this._notify();
    }
    zoomBy(amount) {
      if(!Number.isFinite(amount)) return;
      this._zoomAt(clamp(amount,-6,6),this.following?this._project(this.position):{x:this.w/2,y:this.h/2},this.following);
    }
    recenter() {
      this.following=true;this._fit();this._schedule();this._notify();
    }
    focusOn(id) {
      const p=City.get(id);
      if(!p) return false;
      this.selectedId=id;this.following=false;
      this.camera={x:p.x,y:p.y,s:this._scale(Math.max(1.24,this.camera.s))};
      this._manualScale=this.camera.s;this._limitPan();
      this._dirty=true;this._schedule();this._notify();return true;
    }
    destroy() {
      this._disposed=true;
      if(this._raf!=null) cancelAnimationFrame(this._raf);
      this._observer?.disconnect();
      this._listeners.forEach(off=>off());
      this._listeners.length=0;
      this._pointers.clear();
    }
    _schedule() {
      if(this._disposed||!this.w||!this.h||this._raf!=null) return;
      this._raf=requestAnimationFrame(()=>{this._raf=null;this._draw();});
    }
    _drawBase() {
      const {x,y,s}=this.camera;
      const {w,h,dpr,bg:ctx}=this;
      const view=rect(x-w/(2*s),y-h/(2*s),w/s,h/s);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.fillStyle='#152630';ctx.fillRect(0,0,w,h);
      ctx.lineJoin='round';ctx.lineCap='round';
      ctx.save();ctx.translate(w/2,h/2);ctx.scale(s,s);ctx.translate(-x,-y);
      for(const lot of lots) if(overlaps(lot.area,view,14)) drawBlock(ctx,lot,s);
      drawRiver(ctx,view,s);
      const visible=streetEdges.filter(e=>overlaps(e.area,view,20));
      drawStreets(ctx,visible,s);
      ctx.restore();
      const vignette=ctx.createRadialGradient(w*.49,h*.51,Math.min(w,h)*.16,w*.49,h*.51,Math.hypot(w,h)*.59);
      vignette.addColorStop(0,'#02091700');vignette.addColorStop(.68,'#02091713');vignette.addColorStop(1,'#0209176a');
      ctx.fillStyle=vignette;ctx.fillRect(0,0,w,h);
      this._labels(visible);
      this._dirty=false;
    }
    _labels(visible) {
      const {w,h,bg:ctx,route}=this;
      const s=this.camera.s;
      const forbidden=reserved(w,h);
      const occupied=forbidden.slice(),roadNames=new Set();
      const fit=(box,pad=5)=>box.x>=5&&box.y>=6&&box.x+box.w<w-5&&box.y+box.h<h-5&&!occupied.some(r=>overlaps(box,r,pad));
      const screen=p=>this._project(p);
      const hits=[];
      if(route) {
        this._screenRoute=route.points.map(p=>({...screen(p),m:p.m}));
        for(let i=1;i<this._screenRoute.length;i++) {
          const a=this._screenRoute[i-1],b=this._screenRoute[i];
          const steps=Math.ceil(esc(a,b)/14);
          for(let j=0;j<steps;j++) {
            const t=j/steps;
            occupied.push(rect(a.x+(b.x-a.x)*t-8,a.y+(b.y-a.y)*t-8,16,16));
          }
        }
        const end=screen(City.get(route.destId));
        occupied.push(rect(end.x-17,end.y-44,34,49));
        const title=City.get(route.destId).name;
        const tw=title.length*13+12;
        const candidates=[
          rect(end.x-tw/2,end.y-66,tw,18),rect(end.x+24,end.y-35,tw,18),
          rect(end.x-tw-24,end.y-35,tw,18),rect(end.x-tw/2,end.y+14,tw,18)
        ];
        const box=candidates.find(r=>fit(r,2));
        if(box) {
          text(ctx,title,box.x+tw/2,box.y+9,13,'#f6e8e2',600,'#12202a');
          occupied.push(box);
          hits.push({box,place:City.get(route.destId)});
        }
        hits.push({box:rect(end.x-15,end.y-43,30,48),place:City.get(route.destId)});
        for(let i=0;i<route.via.length;i++) {
          if(route.stops[i].m<this.progressM) continue;
          const id=route.via[i];
          const p=screen(stops.get(id)),box=rect(p.x-12,p.y-12,24,24);
          occupied.push(box);hits.push({box,place:stops.get(id)});
        }
      } else this._screenRoute=null;
      const car=screen(this.position);
      occupied.push(rect(car.x-28,car.y-28,56,56));
      let budget=clamp(Math.round(w*h/55000),3,14);
      const points=City.places.slice().sort((a,b)=>{
        const rank=p=>p.id===this.selectedId?20:({charge:8,park:7,art:5,food:3,home:4,train:8,plane:8,building:6,school:4}[p.icon]||2);
        return rank(b)-rank(a);
      });
      const size=w<520?11:12;
      for(const place of points) {
        if (place.id===route?.destId||route?.via.includes(place.id)) continue;
        let p=screen(place);
        const sel=place.id===this.selectedId;
        if(!sel && !budget) continue;
        let marker=rect(p.x-10,p.y-10,20,20);
        // A business may share the same junction as the route. Place the
        // symbol on its block so that it never breaks the navigation line.
        if(!fit(marker,7) && route && s>.56 && place.id!==City.HOME &&
            route.points.some(a=>a.x===place.x && a.y===place.y) && esc(p,car)>52) {
          for(const [dx,dy] of [[0,-32],[0,32],[32,0],[-32,0]]) {
            const candidate=rect(marker.x+dx,marker.y+dy,20,20);
            if(!fit(candidate,7)) continue;
            p={x:p.x+dx,y:p.y+dy};marker=candidate;break;
          }
        }
        if(!sel && !fit(marker,7)) continue;
        if (!overlaps(marker,rect(0,0,w,h))) continue;
        const label=place.name, tw=label.length*size+5;
        const options=[
          rect(p.x+14,p.y-9,tw,18),
          rect(p.x-tw-14,p.y-9,tw,18),
          rect(p.x-tw*.5,p.y+14,tw,18),
          rect(p.x-tw*.5,p.y-32,tw,18)
        ];
        const area=options.find(box=>fit(box,6));
        if(!sel && !area && s<.5) continue;
        pointSymbol(ctx,p,place.icon,sel);
        occupied.push(marker);hits.push({box:marker,place});
        if(area) {
          const tint=sel?'#f4fffd':place.icon==='park'?'#a1c9b5':'#c1ced4';
          text(ctx,label,area.x+tw/2,area.y+9,size,tint,500);
          occupied.push(area);hits.push({box:area,place});
        }
        --budget;
      }
      this.hits=hits;
      for(const y of [-132,28,-358,216,-558,498,-729,761]) {
        const p=screen(river(y)),n=screen(river(y+9));
        const box=rect(p.x-22,p.y-24,44,48);
        if(!fit(box,3)) continue;
        ctx.save();ctx.translate(p.x,p.y);
        const a=Math.atan2(n.y-p.y,n.x-p.x);
        ctx.rotate(a>PI/2?a-PI:a);
        text(ctx,'澜   江',0,0,13,'#70a4bd',500,'#103c57');
        ctx.restore();occupied.push(box);break;
      }
      if(s<1.3 && w>540) {
        for(const [title,x,y] of districts) {
          const p=screen(project(x,y));
          const label=title.split('').join(' '),tw=label.length*13;
          const box=rect(p.x-tw/2,p.y-11,tw,22);
          if(!fit(box,15)) continue;
          text(ctx,label,p.x,p.y,16,'#728690',500,'#1a2b37');
          occupied.push(box);
        }
      }
      const rank={bridge:0,express:1,artery:2,street:3};
      const preferred=visible.slice().sort((a,b)=>
          rank[a.kind]-rank[b.kind] ||
          Math.abs(a.area.x-this.camera.x)+Math.abs(a.area.y-this.camera.y)-
          Math.abs(b.area.x-this.camera.x)-Math.abs(b.area.y-this.camera.y));
      const roadLabels=[];
      for (const e of preferred) {
        if(roadNames.has(e.road) || (e.kind==='street'&&s<.58)) continue;
        const a=screen(e.points[0]), b=screen(e.points[e.points.length-1]);
        const p={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
        const tw=e.road.length*11+7;
        let angle=Math.atan2(b.y-a.y,b.x-a.x);
        if(angle>PI/2) angle-=PI;
        if(angle<-PI/2) angle+=PI;
        if(Math.abs(angle)>1.51) angle=PI/2;
        const bw=Math.abs(tw*Math.cos(angle))+13*Math.abs(Math.sin(angle));
        const bh=Math.abs(tw*Math.sin(angle))+13*Math.abs(Math.cos(angle));
        const box=rect(p.x-bw/2,p.y-bh/2,bw,bh);
        if(!fit(box,8)||roadLabels.some(r=>esc(r,p)<118)) continue;
        ctx.save();ctx.translate(p.x,p.y);
        const color=e.kind==='street'?'#798e99':'#95a6ae';
        if(Math.abs(angle)>1.18) {
          for(let i=0;i<e.road.length;i++) {
            const dy=(i-(e.road.length-1)*.5)*12;
            text(ctx,e.road[i],dy/Math.tan(angle),dy,11,color,400,'#1e2e3a');
          }
        } else {
          ctx.rotate(angle);text(ctx,e.road,0,0,11,color,400,'#1e2e3a');
        }
        ctx.restore();roadNames.add(e.road);occupied.push(box);roadLabels.push(p);
        if(roadLabels.length>=Math.max(4,w*h/39000)) break;
      }
    }
    _draw() {
      if (this._disposed||!this.w||!this.h) return;
      if (this._dirty) this._drawBase();
      const {ctx,dpr,route}=this;
      ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(this.base,0,0);
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.lineJoin='round';ctx.lineCap='round';
      const p=this._project(this.position);
      if(route) {
        drawRoute(ctx,this._screenRoute,this.progressM,p);
        for(let i=0;i<route.via.length;i++) {
          if(route.stops[i].m<this.progressM) continue;
          const q=this._project(stops.get(route.via[i]));
          dot(ctx,q.x,q.y,13,'#082b30');dot(ctx,q.x,q.y,10,'#7bf7db');
          text(ctx,String(i+1),q.x,q.y+1,12,'#093238',700,'#7bf7db');
        }
        const end=this._project(stops.get(route.destId));
        if(esc(end,p)>39) drawFlag(ctx,end);
      }
      drawCar(ctx,p,this.position.bearing||0);
    }
  }
  root.CockpitMap=CockpitMap;
  if(typeof module!=='undefined'&&module.exports) module.exports=CockpitMap;
})(globalThis);
