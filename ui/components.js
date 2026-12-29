(()=>{
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const {icon, album} = Art;
  const seats = ['主驾','副驾','左后','右后'];
  const songs = ['日落航线','清晨来信','夜色漫游','木星以南','远岸'];
  const styles = ['轻爵士','木吉他','Lo-fi','氛围音乐','钢琴'];
  const tracks = songs.map((name,i)=>({name,artist:'澜行电台 · '+styles[i]}));
  const restaurants = ['restaurant1','restaurant2','restaurant3'];
  const restaurantSpeech = ['第一家，松林小馆。','第二家，青禾餐厅。','第三家，东桥食堂。'];
  const place = id => City.get(id)?.name || '未指定地点';
  const placeIcon = p => ['home','building','charge','coffee','food'].includes(p?.icon) ? p.icon : 'pin';
  const time = seconds => Math.floor(seconds/60)+':'+String(Math.floor(seconds)%60).padStart(2,'0');
  const distance = meters => meters < 1000 ? Math.round(meters)+' 米' : (meters/1000).toFixed(1)+' 公里';
  const minutes = seconds => seconds > 59 ? Math.ceil(seconds/60)+' 分钟' : Math.ceil(seconds)+' 秒';
  function caption(s){
    const v=s.speech;
    if(!['speaking','paused'].includes(v.status))return '';
    if(s.media.muted||s.media.volume===0)return '当前已静音';
    const letters=Array.from(v.segments[v.completed]||'');
    const f=Math.min(1,Math.max(0,v.progress*v.segments.length-v.completed));
    return letters.slice(0,Math.floor(f*letters.length)).join('')+'…';
  }
  const button = (action,val,label,cls='secondary',attr='') => `<button type="button" data-do="${esc(action)}" data-val="${esc(val)}" class="${cls}" ${attr}>${label}</button>`;
  const glyph = (action,val,name,desc,extra='') => button(action,val,icon(name),'icon '+extra,`aria-label="${esc(desc)}" title="${esc(desc)}"`);
  const chip = (a,v,t,active=false,disabled=false) => button(a,v,esc(t),'chip'+(active?' active':''),disabled?'disabled':'');
  const row = (a,v,ic,title,sub='',selected=false,trail='') => button(a,v,
    `<span class="dialog-icon">${icon(ic)}</span><span class="rows"><b>${esc(title)}</b>${sub?`<small>${esc(sub)}</small>`:''}</span>`+
    (trail||icon(selected?'check':'right')),'dialog-row'+(selected?' active':''));
  const text = (id,x) => {const el=$(id); if(el && el.textContent!==String(x)) el.textContent=x;};
  const content = (id,html) => {
    const el=$(id);
    if(el && el._rendered!==html) {el.innerHTML=html;el._rendered=html;}
  };
  const percent = n => Math.min(100, Math.max(0, n))+'%';
  const meter = (el,n) => el.style.setProperty('--stop',percent(n));
  const setOptions = pairs => pairs.map(([v,label])=>`<option value="${esc(v)}">${esc(label)}</option>`).join('');
  function download(title,value,format='application/json') {
    const url=URL.createObjectURL(new Blob([value],{type:format+';charset=utf-8'}));
    const a=document.createElement('a');
    a.download=title;a.href=url;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),20000);
  }
  globalThis.CabinUI={$,esc,icon,album,seats,tracks,restaurants,restaurantSpeech,place,placeIcon,time,distance,minutes,button,glyph,chip,row,text,content,percent,meter,setOptions,download,caption};
})();
