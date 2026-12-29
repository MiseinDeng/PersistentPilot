(()=>{
  const test=require('node:test'),assert=require('node:assert/strict');
  require('../sim/city.js');const VehicleSim=require('../sim/vehicle.js');
  require('../ui/graphics.js');require('../ui/components.js');
  const {caption}=CabinUI;
  test('字幕只显示已进行的部分，暂停冻结、静音遮蔽、打断清空',()=>{
    const s=new VehicleSim();
    s.dispatch('speak',{segments:['第一组。','第二组。','后续内容'],segmentMs:1000});
    s.advance(1500);assert.equal(caption(s.state),'第二…');
    s.dispatch('speech',{action:'pause'});s.advance(3000);assert.equal(caption(s.state),'第二…');
    s.dispatch('speech',{action:'resume'});s.advance(600);assert.equal(caption(s.state),'…');
    s.dispatch('media',{action:'mute',muted:true});assert.equal(caption(s.state),'当前已静音');
    s.dispatch('call',{action:'incoming'});assert.equal(caption(s.state),'');
  });
})();
