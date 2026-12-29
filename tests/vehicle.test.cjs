// Run with node --test tests/vehicle.test.cjs. Uses the same classic scripts as file://.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const City = require('../sim/city.js');
const VehicleSim = require('../sim/vehicle.js');
const catalog = require('../interfaces/catalog.json');

function act(v, type, payload = {}) {
  const result = v.dispatch(type, payload);
  assert.equal(result.ok, true, type + ': ' + result.message);
  return result;
}
function refuse(v, type, payload = {}) {
  const before = structuredClone(v.state);
  assert.equal(v.dispatch(type, payload).ok, false, type);
  assert.deepEqual(v.state, before);
}
function events(v, name) { return v.events.filter(e => e.name === name); }
const ids = xs => xs.map(e => e.id);
const week = 7 * 86400000;

test('classic scripts load directly and expose no dependency on DOM, clocks or network', () => {
  const isolated = vm.createContext({});
  for (const file of ['city.js','vehicle.js']) {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../sim', file), 'utf8'), isolated);
  }
  const v = new isolated.VehicleSim();
  assert.equal(v.clock(), '08:26');
  assert.equal(v.state.gear, 'P');
  assert.equal(v.state.seats.length, 4);
  assert.equal(v.state.nav.destination, City.DEFAULT_DEST);
  assert.ok(v.state.nav.remaining > 0);
  act(v, 'drive');
  v.advance(1000);
  assert.equal(v.state.nav.distance, 1);
  assert.equal(v.clock(v.state.now, true), '08:26:01');
  assert.ok(v.state.speed > 0);
});

test('doors, unbuckled riders, missing driver and power-off states gate driving', () => {
  const v = new VehicleSim();
  act(v, 'occupant', {seat: 0, person: null});
  refuse(v, 'drive');
  act(v, 'occupant', {seat: 0, person: '陈宇'});
  act(v, 'navigate', {id: 'museum'});
  act(v, 'occupant', {seat: 1, person: '苏晴'});
  act(v, 'door', {seat: 3, open: true});
  refuse(v, 'drive');
  act(v, 'door', {seat: 3, open: false});
  act(v, 'belt', {seat: 1, fastened: false});
  refuse(v, 'drive');
  act(v, 'belt', {seat: 1, fastened: true});
  act(v, 'drive');
  refuse(v, 'belt', {seat: 1, fastened: false});
  refuse(v, 'door', {seat: 0, open: true});
  refuse(v, 'occupant', {seat: 0, person: '苏晴'});
  refuse(v, 'power', {mode: 'sleep'});
  act(v, 'park');
  act(v, 'power', {mode: 'off'});
  refuse(v, 'drive');
  refuse(v, 'climate', {left: 25});
  act(v, 'occupant', {seat: 0, person: '苏晴'});
  assert.deepEqual(v.state.seats.map(x => x.person), ['苏晴','陈宇',null,null]);
  act(v, 'power', {mode: 'on'});
  assert.equal(v.state.profile, '苏晴');
  assert.equal(v.state.nav.route, null);
  act(v, 'navigate', {id: 'office'});
  act(v, 'drive');
  v.advance(900000);
  assert.equal(v.state.location, 'office');
  assert.equal(v.state.nav.arrived, true);
});

test('pause, resume, pass waypoints, arrive once and route back home', () => {
  const v = new VehicleSim();
  refuse(v, 'navigate', {id: 'home'});
  const original = v.state.nav.rev;
  act(v, 'addStop', {id: 'coffee1', rev: original});
  refuse(v, 'addStop', {id: 'coffee1'});
  refuse(v, 'removeStop', {id: 'coffee1', rev: original});
  act(v, 'addStop', {id: 'park'});
  act(v, 'removeStop', {id: 'park'});
  const distance = v.state.nav.total;
  act(v, 'drive');
  v.advance(54000);
  act(v, 'park');
  const before = structuredClone(v.state.position);
  v.advance(999999);
  assert.deepEqual(v.state.position, before);
  assert.equal(v.state.gear, 'P');
  act(v, 'drive');
  v.advance(v.state.nav.eta * 1000);
  assert.equal(v.state.location, 'museum');
  assert.equal(v.state.speed, 0);
  assert.equal(v.state.nav.remaining, 0);
  assert.deepEqual(v.state.nav.stops, []);
  assert.ok(Math.abs(v.state.odometer - distance) < 1e-6);
  assert.ok(v.state.battery < 82);
  assert.deepEqual(events(v, 'nav.route.arrived').map(e => e.data.place), ['coffee1','museum']);
  refuse(v, 'drive');
  act(v, 'navigate', {id: 'home'});
  act(v, 'drive');
  v.advance(2000000);
  assert.equal(v.state.location, 'home');
  assert.equal(events(v, 'nav.route.arrived').length, 3);
});

test('low battery stops the virtual drive, a recharge permits resumption', () => {
  const v = new VehicleSim();
  act(v, 'charge', {percent: 0.01});
  act(v, 'drive');
  v.advance(60000);
  assert.equal(v.state.gear, 'P');
  assert.equal(v.state.battery, 0);
  assert.ok(Math.abs(v.state.nav.distance - 48) < 0.02);
  refuse(v, 'drive');
  act(v, 'charge', {percent: 80});
  act(v, 'drive');
  v.advance(1500000);
  assert.equal(v.state.location, 'museum');
});

test('route revision invalidates a late estimate and protects a fresh result', () => {
  const v = new VehicleSim();
  act(v, 'drive');
  v.advance(30000);
  const rev = v.state.nav.rev;
  const estimate = act(v, 'estimate', {id: 'coffee1', delay: 5700});
  v.advance(400);
  const start = structuredClone(v.state.position);
  act(v, 'navigate', {id: 'station'});
  assert.equal(v.state.gear, 'D');
  assert.ok(Math.hypot(start.x - v.state.position.x, start.y - v.state.position.y) < 1e-3);
  act(v, 'estimate', {id: 'coffee2', delay: 100});
  v.advance(5300);
  const estimates = events(v, 'nav.route.estimate');
  assert.deepEqual(estimates.map(e => e.data.stale), [false, true]);
  assert.equal(estimates[1].at, 30000);
  assert.equal(estimates[1].seen, 35700);
  assert.equal(estimates[1].ref, estimate.ref);
  assert.equal(v.state.nav.estimate.place, 'coffee2');
  refuse(v, 'addStop', {id: 'coffee1', rev});
  act(v, 'network', {online: false});
  refuse(v, 'estimate', {id: 'restaurant1'});
  act(v, 'navigate', {id: 'airport'});
  act(v, 'endRoute');
  assert.equal(v.state.gear, 'P');
  assert.equal(v.state.nav.route, null);
  refuse(v, 'drive');
});

test('a snapshot taken immediately after a short reroute is independent of the next clock tick', () => {
  const v = new VehicleSim();
  act(v, 'drive');
  v.advance(118386); // The initial trip now passes very close to coffee1.
  act(v, 'navigate', {id: 'coffee1'});
  const saved = v.snapshot();
  const restored = new VehicleSim().restore(saved);
  v.advance(0);
  assert.deepEqual(v.state, restored.state);
  v.advance(60000);
  restored.advance(60000);
  assert.deepEqual(v.snapshot(), restored.snapshot());
});

test('results belong to callers and editing them cannot change delayed receipts', () => {
  const v = new VehicleSim();
  const ack = act(v, 'climate', {left: 19.5});
  ack.data.left_c = 100;
  v.advance(350);
  assert.equal(events(v, 'host.action.applied').at(-1).data.left_c, 19.5);
  assert.deepEqual(new VehicleSim().restore(v.snapshot()).events, v.events);
});

test('request accepted, setpoint applied, reboot before receipt, cabin temperature remains distinct', () => {
  const v = new VehicleSim();
  const ref = act(v, 'climate', {left: 23}).ref;
  assert.equal(v.state.climate.left, 23);
  assert.equal(v.state.climate.actualLeft, 26);
  v.advance(200);
  act(v, 'power', {mode: 'cut'});
  v.advance(10000);
  assert.deepEqual(v.visibleEvents(), []);
  act(v, 'power', {mode: 'on'});
  assert.equal(v.state.boot, 2);
  assert.equal(v.state.climate.on, false);
  assert.equal(v.state.climate.left, 23);
  assert.ok(v.state.climate.actualLeft > 23);
  assert.equal(events(v, 'host.action.unknown')[0].ref, ref);
  assert.equal(events(v, 'car.comfort.actual_changed').at(-1).data.source, 'snapshot');
  assert.equal(events(v, 'host.action.applied').length, 0);
  act(v, 'climate', {right: 21.5, sync: true, fan: 7});
  assert.equal(v.state.climate.left, 21.5);
  v.advance(600000);
  assert.equal(v.state.climate.actualLeft, 21.5);
  assert.equal(v.state.climate.actualRight, 21.5);
  assert.equal(events(v, 'host.action.applied').length, 1);
});

test('an unavailable head unit observes a fresh snapshot on wake, not a trace of the outage', () => {
  const v = new VehicleSim();
  act(v, 'drive');
  v.advance(6000);
  act(v, 'power', {mode: 'cut'});
  assert.equal(v.state.gear, 'P');
  v.advance(200);
  act(v, 'network', {online: false});
  act(v, 'weather', {weather: '雪', outside: -2});
  act(v, 'door', {seat: 1, open: true});
  v.advance(400);
  act(v, 'occupant', {seat: 1, person: '苏晴'});
  act(v, 'door', {seat: 1, open: false});
  act(v, 'network', {online: true});
  act(v, 'weather', {weather: '雨', outside: 3});
  act(v, 'charge', {percent: 76});
  v.advance(400);
  const restored = new VehicleSim().restore(v.snapshot());
  act(v, 'power', {mode: 'on'});
  act(restored, 'power', {mode: 'on'});
  assert.deepEqual(v.visibleEvents(), restored.visibleEvents());
  const feed = v.visibleEvents();
  assert.ok(!feed.some(e => e.seen >= 6000 && e.seen < 7000));
  assert.deepEqual(feed.filter(e => e.name === 'os.network.availability').map(e => e.data.online), [true]);
  assert.deepEqual(feed.filter(e => e.name === 'hw.environment.ambient').map(e => e.data.weather), ['雨']);
  const seat = feed.find(e => e.name === 'hw.cabin.occupancy_changed' && e.data.seat === 1);
  assert.equal(seat.data.occupied, true);
  assert.equal(seat.data.door, false);
  assert.equal(seat.data.source, 'snapshot');
  assert.equal(feed.find(e => e.name === 'hw.energy.level').data.percent, 76);
  assert.equal(feed.find(e => e.name === 'hw.motion.gear' && e.data.gear === 'P').seen, 7000);
  act(v, 'drive');
  assert.equal(v.state.gear, 'D');
});

test('phone suspends music at its exact position; hangup, refusal and timeout restore only previous playback', () => {
  const v = new VehicleSim();
  const media = v.state.media;
  act(v, 'media', {action: 'play'});
  v.advance(8400);
  for (const end of ['end','reject','timeout']) {
    act(v, 'call', {action: 'incoming', name: '测试来电'});
    assert.equal(v.state.call.status, 'ringing');
    assert.equal(media.playing, false);
    refuse(v, 'media', {action: 'play'});
    if (end === 'timeout') v.advance(30000);
    else {
      if (end === 'end') act(v, 'call', {action: 'answer'});
      v.advance(8000);
      act(v, 'call', {action: end});
    }
    assert.equal(v.state.call.status, 'idle');
    assert.equal(media.playing, true);
    assert.equal(media.position, 8.4);
  }
  act(v, 'call', {action: 'incoming'});
  act(v, 'media', {action: 'pause'});
  act(v, 'call', {action: 'end'});
  assert.equal(media.playing, false);
  act(v, 'call', {action: 'incoming'});
  act(v, 'call', {action: 'reject'});
  assert.equal(media.playing, false);
});

test('sleep resumes a track for the same driver only, cold boot remains paused', () => {
  const v = new VehicleSim();
  act(v, 'media', {action: 'select', index: 4});
  act(v, 'media', {action: 'seek', position: 149.5});
  act(v, 'power', {mode: 'sleep'});
  v.advance(3600000);
  act(v, 'power', {mode: 'on'});
  assert.equal(v.state.boot, 1);
  assert.equal(v.state.media.position, 149.5);
  v.advance(700);
  assert.equal(v.state.media.index, 0);
  assert.equal(v.state.media.position, 0.2);
  act(v, 'power', {mode: 'sleep'});
  act(v, 'occupant', {seat: 0, person: '苏晴'});
  act(v, 'power', {mode: 'on'});
  assert.equal(v.state.media.playing, false);
  act(v, 'media', {action: 'play'});
  act(v, 'power', {mode: 'off'});
  act(v, 'power', {mode: 'on'});
  assert.equal(v.state.media.playing, false);
});

test('shared screen and audio progress diverge; ASR edits keep their own origins during overlap', () => {
  const v = new VehicleSim();
  act(v, 'present', {items: ['restaurant1','restaurant2','restaurant3']});
  act(v, 'speak', {segments: ['松林','青禾','东桥'], segmentMs: 1000});
  v.advance(2100);
  act(v, 'utterance', {seat: 0, text: '最后一家', final: false});
  act(v, 'utterance', {seat: 1, text: '空调', final: false});
  act(v, 'utterance', {seat: 0, text: '你念完的最后一家'});
  v.advance(30000);
  assert.equal(v.state.screen.items.length, 3);
  assert.equal(v.state.speech.completed, 2);
  assert.equal(v.state.speech.status, 'interrupted');
  assert.deepEqual(events(v, 'speech.output.interrupted')[0].data.completed_segments, ['松林','青禾']);
  assert.equal(events(v, 'speech.output.completed').length, 0);
  assert.equal(v.state.speech.input.rev, 2);
  assert.equal(v.state.speech.input.id, events(v, 'speech.input.partial')[0].data.segment);
  assert.equal(v.state.speech.input.final, true);
  act(v, 'speak', {segments: ['一', '二'], segmentMs: 1000});
  v.advance(1500);
  act(v, 'speech', {action: 'pause'});
  v.advance(1000);
  assert.equal(v.state.speech.progress, .75);
  act(v, 'speech', {action: 'resume'});
  v.advance(500);
  assert.equal(v.state.speech.status, 'completed');
  assert.equal(events(v, 'speech.output.completed').length, 1);
});

test('revoke or defer personal reminders across drivers, shared reminders remain visible', () => {
  const v = new VehicleSim();
  act(v, 'remind', {afterMs: 20000, text: '林川的私人提醒'});
  const cancel = act(v, 'remind', {afterMs: 20000, text: '不应出现'});
  act(v, 'cancelReminder', cancel.data);
  act(v, 'remind', {afterMs: 20000, text: '共享提醒', person: null});
  act(v, 'power', {mode: 'off'});
  v.advance(30000);
  assert.equal(events(v, 'time.reminder.due').length, 0);
  act(v, 'occupant', {seat: 0, person: '许宁'});
  act(v, 'power', {mode: 'on'});
  assert.deepEqual(v.visibleReminders().map(r => r.text), ['共享提醒']);
  assert.equal(events(v, 'time.reminder.due').length, 1);
  assert.equal(JSON.stringify(v.visibleEvents()).includes('私人提醒'), false);
  act(v, 'occupant', {seat: 0, person: '林川'});
  assert.equal(events(v, 'time.reminder.due').length, 2);
  assert.equal(v.visibleReminders()[0].status, 'due');
  act(v, 'dismissReminder', {id: 'r1'});
  act(v, 'remind', {place: 'office', text: '拿包'});
  act(v, 'navigate', {id: 'office'});
  act(v, 'drive');
  v.advance(800000);
  assert.equal(events(v, 'time.reminder.due').at(-1).data.text, '拿包');
  assert.equal(events(v, 'time.reminder.due').length, 3);
});

test('new riders cannot accidentally finish earlier partial utterances on the same input channel', () => {
  const v = new VehicleSim();
  act(v, 'occupant', {seat: 1, person: '许宁'});
  act(v, 'utterance', {seat: 1, text: '请帮我', final: false});
  const first = v.state.speech.input.id;
  act(v, 'occupant', {seat: 1, person: '苏晴'});
  assert.equal(v.state.speech.input, null);
  assert.equal(events(v, 'speech.input.speech_ended').at(-1).data.reason, 'occupancy_changed');
  act(v, 'utterance', {seat: 1, text: '看地图'});
  assert.notEqual(v.state.speech.input.id, first);
  assert.equal(v.state.speech.input.rev, 1);
});

test('arbitrary clock partitions, action replay and JSON round trips are deterministic', () => {
  const v = new VehicleSim();
  act(v, 'occupant', {seat: 1, person: '许宁'});
  act(v, 'climate', {left: 23, right: 24.5});
  act(v, 'addStop', {id: 'coffee1'});
  act(v, 'remind', {text: '到达后取物', place: 'museum'});
  act(v, 'media', {action: 'play'});
  act(v, 'drive');
  v.advance(10130);
  act(v, 'estimate', {delay: 2400, id: 'school'});
  act(v, 'speak', {segments: ['正在通过','下一路口']});
  v.advance(100);
  const saved = JSON.parse(JSON.stringify(v.snapshot()));
  const restored = new VehicleSim().restore(saved);
  for (let i = 0; i < 18000; i++) v.advance(100);
  restored.advance(1800000);
  assert.deepEqual(restored.snapshot(), v.snapshot());
  const replay = new VehicleSim().replay(v.actions, v.state.now);
  assert.deepEqual(replay.snapshot(), v.snapshot());
  const before = v.snapshot();
  const bad = structuredClone(before);
  bad.state.speed++;
  assert.throws(() => v.restore(bad), TypeError);
  assert.throws(() => v.replay([{type: 'drive', payload: {}, at: -10}], 40), TypeError);
  assert.throws(() => v.advance(-1), RangeError);
  assert.throws(() => v.advance(Number.NaN), RangeError);
  assert.throws(() => v.advance(week + 1), RangeError);
  assert.deepEqual(v.snapshot(), before);
});

test('offline event log uses catalog names; replay scrollback exposes observations only', () => {
  const v = new VehicleSim();
  act(v, 'media', {action: 'play'});
  act(v, 'drive');
  act(v, 'climate', {on: false});
  v.advance(week);
  const allowed = new Set(catalog.ports.flatMap(p => [...p.ops, ...p.events].map(name => p.id + '.' + name)));
  const known = new Set();
  let seen = -1;
  for (const e of v.events) {
    assert.equal(allowed.has(e.name), true, e.name);
    assert.ok(e.seen >= seen && e.at <= e.seen);
    if (e.ref) assert.ok(known.has(e.ref));
    known.add(e.id);
    seen = e.seen;
  }
  assert.equal(v.actions.length, 3);
  assert.ok(v.events.length < 4000);
  const visible = v.visibleEvents();
  assert.ok(visible.every(e => e.kind === 'obs'));
  assert.equal(new Set(ids(visible)).size, visible.length);
  visible[0].message = 'changed';
  assert.notEqual(v.visibleEvents()[0].message, 'changed');
});
