// Run with node --test tests/city.test.cjs. No browser or tiles are required.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const City = require('../sim/city.js');

function near(a, b, message) {
  assert.ok(Math.abs(a - b) < 1e-6, (message || 'unexpected difference') + ' · ' + a + ' ≠ ' + b);
}
function samePoint(a, b) {
  near(a.x, b.x);
  near(a.y, b.y);
}

test('place searches and addresses agree with the map', () => {
  assert.equal(globalThis.City, City);
  assert.equal(new Set(City.places.map(p => p.id)).size, City.places.length);
  assert.deepEqual(City.search('  '), City.places);
  assert.deepEqual(City.search('回家'), [City.get(City.HOME)]);
  assert.equal(City.search('高铁站')[0].id, 'station');
  assert.equal(City.search('公司')[0].id, 'office');
  assert.equal(City.search('充电站').length, 2);
  assert.equal(City.search('快充 滨江')[0].id, 'charge1');
  assert.equal(City.search('不存在的地名').length, 0);
  for (const p of City.places) {
    assert.equal(City.get(p.id), p);
    assert.ok(City.geometry.edges.some(e => p.address.startsWith(e.road) &&
      e.points.some(q => q.x === p.x && q.y === p.y)), p.name);
  }
});

test('every ordered pair follows drawable road segments with matching distance and travel time', () => {
  const key = (a, b) => [a.x, a.y, b.x, b.y].join('/');
  const segments = new Map();
  for (const edge of City.geometry.edges) {
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1], b = edge.points[i];
      segments.set(key(a, b), edge);
      segments.set(key(b, a), edge);
    }
  }
  for (const from of City.places) for (const to of City.places) {
    const r = City.route(from.id, to.id);
    assert.equal(r.destId, to.id);
    assert.equal(r.distanceM === 0, from === to);
    assert.equal(r.durationS === 0, from === to);
    samePoint(City.at(r, -1), from);
    samePoint(City.at(r, r.distanceM + 1), to);
    assert.equal(r.points[0].m, 0);
    let seconds = 0;
    for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1], b = r.points[i];
      const road = segments.get(key(a, b));
      assert.equal(a.road, road.road);
      assert.ok(b.m > a.m);
      near(b.m - a.m, Math.hypot(b.x - a.x, b.y - a.y) * City.metresPerUnit);
      seconds += (b.m - a.m) * 3.6 / road.speed;
    }
    near(r.durationS, seconds);
    near(r.distanceM, r.points.at(-1).m);
    assert.deepEqual(City.nextTurn(r, r.distanceM), {direction:'arrive', road:to.name, distanceM:0});
  }
});

test('the default trip crosses the bridge and advances turn guidance without changing its input', () => {
  const r = City.route(City.HOME, City.DEFAULT_DEST);
  assert.ok(r.durationS >= 8 * 60 && r.durationS <= 18 * 60);
  assert.ok(r.points.some(p => p.road.endsWith('大桥')));
  const saved = structuredClone(r);
  const next = City.nextTurn(r);
  assert.equal(next.direction, 'right');
  assert.equal(next.road, '梧桐大道');
  assert.equal(City.at(r, next.distanceM).road, next.road);
  assert.notEqual(City.nextTurn(r, next.distanceM).road, next.road);
  near(City.nextTurn(r, next.distanceM - 1).distanceM, 1);
  for (let m = 0; m < r.distanceM; m += 57) {
    const p = City.at(r, m), q = City.at(r, m + 1);
    assert.ok(p.bearing >= 0 && p.bearing < 360);
    assert.ok(Math.hypot(q.x - p.x, q.y - p.y) * City.metresPerUnit <= 1 + 1e-6);
  }
  assert.deepEqual(r, saved);
});

test('inserting stops preserves order, reaches each stop and allows a round trip', () => {
  const via = Object.freeze(['charge2', 'airport', 'school']);
  const r = City.route(City.HOME, City.HOME, via);
  assert.deepEqual(r.stops.map(s => s.id), [...via, City.HOME]);
  let metres = 0, seconds = 0, previous = City.HOME;
  for (const stop of r.stops) {
    const leg = City.route(previous, stop.id);
    metres += leg.distanceM;
    seconds += leg.durationS;
    near(stop.m, metres);
    samePoint(City.at(r, stop.m), City.get(stop.id));
    previous = stop.id;
  }
  near(r.durationS, seconds);
  near(r.distanceM, metres);
  assert.equal(City.route(City.get('office'), 'office').distanceM, 0);
  assert.equal(City.route('office', 'office', ['office']).durationS, 0);
});

test('replanning from a moving vehicle starts at its exact location without teleporting', () => {
  for (const place of City.places) {
    const r = City.route(City.HOME, place.id);
    for (const ratio of [.137, .375, .71, .999]) {
      const m = r.distanceM * ratio;
      const pos = Object.freeze(City.at(r, m));
      const remaining = City.route(pos, place.id);
      samePoint(remaining.points[0], pos);
      near(remaining.distanceM, r.distanceM - m, place.id);
      const rerouted = City.route(pos, 'office', ['charge1']);
      samePoint(rerouted.points[0], pos);
      samePoint(City.at(rerouted, rerouted.distanceM), City.get('office'));
    }
  }
});

test('invalid locations and stop lists fail explicitly', () => {
  for (const from of [null, 'missing', {}, {x:0, y:NaN}, {x:Infinity, y:0}]) {
    assert.throws(() => City.route(from, City.DEFAULT_DEST), RangeError);
  }
  assert.throws(() => City.route('home', 'unknown'), RangeError);
  assert.throws(() => City.route('home', 'museum', ['unknown']), RangeError);
  assert.throws(() => City.route('home', 'museum', 'station'), RangeError);
});

// Hold the first animation frame. Camera and pointer handling should work
// without rasterizing the basemap or depending on a browser canvas in CI.
function cameraFixture(width, height, viewport) {
  const handlers = new Map();
  const canvas = {
    style:{}, getContext() {}, getBoundingClientRect:() => ({width,height,left:0,top:0}),
    addEventListener:(name, handler) => handlers.set(name, handler),
    removeEventListener:name => handlers.delete(name)
  };
  const sandbox = {
    City, innerWidth:viewport, document:{createElement:() => ({getContext() {}})},
    ResizeObserver:class { observe() {} disconnect() {} },
    requestAnimationFrame:() => 1, cancelAnimationFrame() {}
  };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../sim/map.js'), 'utf8'), sandbox);
  const events = [];
  const map = new sandbox.CockpitMap(canvas, {onViewChange: e => events.push(e)});
  return {map, events, handlers, screen(p) {
    const {x,y,s} = map.camera;
    return {x:(p.x - x)*s + width/2, y:(p.y - y)*s + height/2};
  }};
}

test('route overview keeps the car and flag visible on phones and short desktop panels', () => {
  const panels = [[292,385,316], [385,444,409], [390,463,762], [850,600,1440]];
  const views = panels.map(([w,h,v]) => ({...cameraFixture(w,h,v),w,h,phone:v<=760}));
  for (const from of City.places) for (const to of City.places) {
    if (from === to) continue;
    const route = City.route(from.id, to.id);
    for (const {map,screen,w,h,phone} of views) {
      map.update({route, progressM:0});
      const a = screen(from), b = screen(to);
      const label = [from.id, to.id, w, h].join(' ');
      assert.ok(a.x >= 23 && a.x <= w-23 && a.y >= 23 && a.y <= h-23, label);
      assert.ok(b.x >= 16 && b.x <= w-16 && b.y >= 43 && b.y <= h-6, label);
      // Leave clear space for the navigation and search controls above.
      assert.ok(b.x >= (phone?180:270) || b.y >= (phone?117:149), label);
      assert.ok(b.x <= w-(phone?88:184) || b.y >= (phone?105:116), label);
      assert.ok(a.x >= Math.min(w,480) || a.y <= h-(phone?138:136), label);
    }
  }
  views.forEach(o => o.map.destroy());
});

test('camera zoom, drag, locate and follow never change the active route', () => {
  const {map, events, handlers, screen} = cameraFixture(850,600,1440);
  const route = City.route('home', 'museum');
  map.update({route, progressM:0});
  const start = screen(City.get('home'));
  map.zoomBy(1);
  samePoint(screen(City.get('home')), start);
  assert.ok(events.at(-1).zoom > 0);
  const pointer = {button:0, pointerId:1, clientX:340,clientY:200};
  handlers.get('pointerdown')(pointer);
  handlers.get('pointermove')({...pointer, clientX:370});
  handlers.get('pointerup')({...pointer, clientX:370, type:'pointerup'});
  assert.equal(events.at(-1).following, false);
  near(screen(City.get('home')).x, start.x + 30);
  assert.equal(map.focusOn('unknown'), false);
  assert.equal(map.focusOn('airport'), true);
  samePoint(screen(City.get('airport')), {x:425,y:300});
  map.recenter();
  assert.equal(events.at(-1).following, true);
  assert.equal(map.route, route);
  samePoint(screen(City.get('home')), start);
  map.update({progressM:route.distanceM*.89});
  samePoint(map.position, City.at(route, route.distanceM*.89));
  map.destroy();
  assert.equal(handlers.size, 0);
});
