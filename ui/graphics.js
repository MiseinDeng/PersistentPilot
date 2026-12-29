/* Local vector assets. All dynamic labels pass through escapeHtml in the UI. */
(() => {
  'use strict';
  const paths = {
    wheel:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M4 10q8-3 16 0M3 12q7 .5 7 9m11-9q-7 .5-7 9M13.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
    flask:'M9 3h6M10 3v6L3.8 19a1.2 1.2 0 0 0 1 2h14.4a1.2 1.2 0 0 0 1-2L14 9V3M7.8 13h8.4M10 17h.1m3 1h.1',
    pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8V4',playSolid:'M6 4.8C6 4 6.8 3.6 7.5 4l12.1 7.1a1 1 0 0 1 0 1.8L7.5 20a1 1 0 0 1-1.5-.8Z',
    prev:'M19.7 5 8.6 12l11.1 7V5ZM5 5h1v14H5Z',next:'M4.3 5l11.1 7-11.1 7V5ZM18 5h1v14h-1Z',
    fast:'M2.8 6.5 11 12l-8.2 5.5zm10 0L21 12l-8.2 5.5z',
    down:'M6 9l6 6 6-6',up:'M6 15l6-6 6 6',left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',close:'M6 6l12 12M6 18 18 6',
    sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    cloud:'M6 18h12a4.5 4.5 0 1 0-.2-9 6 6 0 0 0-11.6.5A4.3 4.3 0 1 0 6 18Z',
    rain:'M6 15A4 4 0 1 1 6 7a6.4 6.4 0 0 1 12.2 1A3.6 3.6 0 0 1 19 15M9 14l-2 5m7-4-2 6m7-3-1 3',
    wifi:'M2 8q10-8 20 0M5.5 12q6.5-5.5 13 0M9 16q3-3 6 0M11.8 19.2h.4',
    offline:'M3 3l18 18M2 8q2-2 4-2.5M10 4q5-1 12 4m-6 2.5q2 .6 3 1.5M5 12q3-2 5-2m-1 6q3-3 6 0m-3 3h.1',
    power:'M12 2v10M6.2 5.6a9 9 0 1 0 11.6 0',volume:'M3 9h4l5-5v16l-5-5H3V9M16 8q3 4 0 8M19 5q6 7 0 14',
    mute:'M3 9h4l5-5v16l-5-5H3V9M16 9l6 6m-6 0 6-6',
    search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5.5 5.5',
    plus:'M5 12h14M12 5v14',minus:'M5 12h14',target:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M2 12h3m14 0h3M12 2v3m0 14v3m2-10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    pin:'M19.5 10c0 5-7.5 12-7.5 12S4.5 15 4.5 10a7.5 7.5 0 0 1 15 0ZM14.4 10a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 1 1 4.8 0',
    arrow:'M4 12h16m-7-7 7 7-7 7',nav:'m12 2 9 19-9-4-9 4L12 2Z',stop:'M6 6h12v12H6Z',
    straight:'M12 21V3M5 10l7-7 7 7',turnLeft:'M17 21v-8q0-5-5-5H4m5-5L4 8l5 5',turnRight:'M7 21v-8q0-5 5-5h8m-5-5 5 5-5 5',
    flag:'M5 22V3m0 1c4-4 8 3 15-1v11c-7 4-11-3-15 1',
    queue:'M3 6h11M3 12h9M3 18h6M17 16V5l4 1m-4 10c-1-.7-6-.6-6 2.6 0 3 6 3 6-1z',
    media:'M9 16V5l11-2v13M9 9l11-2M9 16c-2-1-7 .1-7 3 0 3 7 2.8 7-.8ZM20 14.5c-2-1-6.5.2-6.5 3 0 3 6.5 2.4 6.5-.5Z',
    car:'M3 11l2.4-5a2 2 0 0 1 1.8-1.2h9.6c.8 0 1.4.5 1.8 1.2l2.4 5 1 2v5H2v-5l1-2ZM3 11h18M2 9h2m16 0h2M5 14.5h2m10 0h2M4 18v2h2v-2m12 0v2h2v-2',
    fan:'M14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M10 10C5 5 13 0 16 3s-4 3-3 6m1 1c5-5 10 3 7 6s-3-4-6-3m-1 1c5 5-3 10-6 7s4-3 3-6m-1-1c-5 5-10-3-7-6s3 4 6 3',
    phone:'M4 3h4l2 5-3 2a16 16 0 0 0 7 7l2-3 5 2v4c0 2-3 2-5 1.5A21 21 0 0 1 2.5 8C2 6 2 3 4 3Z',
    mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3',
    wave:'M2 10v4m4-8v12m4-15v18m4-13v8m4-11v14m4-10v6',
    bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4l-2 4zm6 3q2 3 4 0M12 2v1',
    check:'M4 12l5 5L20 6',checkCircle:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7.5 12l3.5 3.5L17 9',
    clock:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M12 6v6l4 2',
    person:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21c0-8 16-8 16 0',seat:'M9 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M4 10l2 7q.5 2 3 2h9M9 10l2 5h7l3-1',
    lock:'M5 10h14v11H5zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2',home:'M3 11l9-8 9 8v10h-6v-7H9v7H3Z',
    building:'M4 21V3h12v18M2 21h20m-6-12h5v12M8 7h1m3 0h.1M8 11h1m3 0h.1M8 15h1m3 0h.1',
    charge:'M14 2 4 14h7l-1 8 10-12h-7Z',coffee:'M3 7h14v7a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6ZM17 9h2a3 3 0 0 1 0 6h-2M7 2v2m4-2v2',
    food:'M4 3v5a3 3 0 0 0 6 0V3M7 3v18m12 0V3q-5 4-5 10h5',
    add:'M12 8v8m-4-4h8m6 0a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
    list:'M3 6h.1m4 0h14M3 12h.1m4 0h14M3 18h.1m4 0h14',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',upload:'M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4',
    reset:'M3 5v6h6M3 11a9 9 0 1 1 2 7',save:'M4 3h13l4 4v14H3V3ZM8 3v6h8V3M7 21v-8h10v8',
    moon:'M19 17A9 9 0 0 1 7 4a9 9 0 1 0 12 13Z',warn:'M12 3 2 20h20L12 3Zm0 6v5m0 3v.2',
    star:'m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
    snow:'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3',
    link:'M9 15l6-6m-5 .3 3-3a4 4 0 1 1 5 5l-3 3m-5-4-3 3a4 4 0 0 0 5 5l3-3',
    more:'M5 12h.1M12 12h.1M19 12h.1'
  };
  function icon(name) {
    const filled = ['playSolid','prev','next','stop'].includes(name);
    const weight = name==='pause'?3.7:name==='more'?4:filled?.8:1.85;
    return '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="'+(filled?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+weight+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[name]||paths.pin)+'"/></svg>';
  }
  let serial=0;
  function album(index) {
    const id='art'+(++serial);
    const palettes=[
      ['#493a6c','#ef856a','#ffce87','#ffebaf','#765074','#3d3458','#141c35'],
      ['#123554','#72b4bf','#d8f0dc','#fffbe3','#608b93','#305469','#0a2736'],
      ['#141a40','#605da2','#fe95ac','#fff5d3','#5c437d','#302e61','#181935'],
      ['#6e393c','#dd8966','#ffe7ac','#fffcde','#ac684f','#704339','#382d2a'],
      ['#073c49','#469989','#ffe09a','#fffed8','#42897b','#1e5357','#0c2936']
    ][index];
    const [zenith,mid,gold,sun,haze,hill,ink]=palettes;
    let seed=index*73+1512;
    const random=()=>((seed=seed*16807%2147483647)/2147483647);
    const cx=[132,71,98,122,79][index],cy=[89,64,61,68,76][index];
    let svg='<svg viewBox="0 0 200 200" aria-hidden="true" preserveAspectRatio="xMidYMid slice"><defs>';
    const grad=(k,a,b,c)=>'<linearGradient id="'+id+k+'" x2="0" y2="1"><stop stop-color="'+a+'"/><stop offset=".66" stop-color="'+b+'"/><stop offset="1" stop-color="'+c+'"/></linearGradient>';
    svg+=grad('s',zenith,mid,gold)+grad('w',gold,mid,hill)+'</defs><path d="M0 0h200v130H0Z" fill="url(#'+id+'s)"/>';
    for(let i=0;i<38;i++){
      const x=random()*210,y=random()*82;
      svg+='<path d="M'+x+' '+y+'h'+(random()*45+3)+'" stroke="'+sun+'" opacity="'+(random()*.24)+'" stroke-width="'+(random()*2)+'"/>';
    }
    for(const r of [41,34,26]) svg+='<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="'+sun+'" opacity="'+(r===26?.98:.12)+'"/>';
    for(let i=0;i<4;i++){
      let d='M0 130';
      for(let x=0;x<=202;x+=2){
        const y=98+i*8-Math.cos(.049*x+2*i+index)*9-Math.sin(x*.12+index)*3-random()*3-(i%2?x:200-x)*.082;
        d+='L'+x+' '+y.toFixed(2);
      }
      svg+='<path d="'+d+'V131Z" fill="'+[haze,hill,hill,ink][i]+'" opacity="'+[.43,.54,.79,.98][i]+'"/>';
    }
    svg+='<path d="M0 123h200v77H0Z" fill="url(#'+id+'w)"/>';
    for(let i=0;i<130;i++){
      const x=random()*200,y=random()*77+123,lit=Math.abs(x-cx)<(y-100)/2;
      svg+='<path d="M'+x+' '+y+'h'+(2+random()*17)+'" stroke="'+(lit?sun:hill)+'" opacity="'+(random()*.7)+'" stroke-width="'+(.3+random()*1.6)+'"/>';
    }
    svg+='<path fill="'+ink+'" d="M0 144Q32 147 62 164T200 194V200H0ZM200 151q-28 14-67 18l67 4Z"/>';
    for(let i=0;i<38;i++){
      const x=random()*80,y=151+x*.38,h=(1-x/100)*random()*47+6;
      svg+='<path fill="'+ink+'" d="M'+x+' '+(y-h)+'l-'+h*.19+' '+(h+4)+'h'+h*.38+'Z"/>';
    }
    return svg+'<path d="M35 45l5 2 5-4m2-4 3 1 3-2M54 47l3 1 4-2" fill="none" stroke="'+ink+'" stroke-width="1.5"/></svg>';
  }
  globalThis.Art={icon,album};
})();
