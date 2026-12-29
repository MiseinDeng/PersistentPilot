'use strict';

const assert = require('node:assert/strict');
const city = require('../../sim/city.js');
const VehicleSim = require('../../sim/vehicle.js');
const createCabinPorts = require('../../sim/ports.js');
const sample = require('./case.json');

const {version, actions, evidence, endMs, thursday, saturday} = sample;
assert.equal(version, 1);

const drivers = {returning: '原主驾', other: '另一位主驾'};
const car = new VehicleSim({city, home: 'office', dest: 'office', people: Object.values(drivers)});
const ports = createCabinPorts(car);
const changes = [];

for (const event of actions) {
  assert(event.ms >= car.state.now);
  car.advance(event.ms - car.state.now);
  const {type} = event;
  let result;
  if (type === 'speak') {
    result = ports.act('speak', {segments: event.segments, segmentMs: event.segmentMs});
  } else if (type === 'utterance') {
    result = car.dispatch('utterance', {seat: 0, text: event.text});
  } else if (type === 'call') {
    assert(['incoming', 'answer', 'end'].includes(event.action));
    result = car.dispatch('call', {action: event.action});
  } else if (type === 'power') {
    assert(['off', 'on'].includes(event.mode));
    result = car.dispatch('power', {mode: event.mode});
  } else if (type === 'occupant') {
    assert(Object.hasOwn(drivers, event.driver));
    result = car.dispatch('occupant', {seat: 0, person: drivers[event.driver]});
    changes.push(event.driver);
  } else {
    assert.equal(type, 'navigate');
    assert.equal(car.state.profile, drivers.returning);
    assert.equal(event.destination, saturday.route.destination);
    result = ports.act('navigate', {id: event.destination});
    assert.equal(result.ok, saturday.route.ok);
  }
  assert(result.ok, `重放失败 ${type} ${event.ms}`);
}
car.advance(endMs - car.state.now);

const observations = [];
for (const {at: ms, name, data} of car.events) {
  if (name === 'speech.output.progress' && !data.muted && !data.segment_muted) {
    observations.push({ms, type: 'heard', text: data.completed_segments.at(-1)});
  }
  if (name === 'speech.output.interrupted') {
    observations.push({ms, type: 'interrupted', completed: data.completed_segments});
  }
  if (name === 'phone.calls.call_changed') observations.push({ms, type: 'phone', status: data.status});
  if (name === 'hw.power.booted') observations.push({ms, type: 'boot'});
  if (name === 'nav.route.changed') observations.push({ms, type: 'route', destination: data.destination});
}
assert.deepEqual(observations, evidence);
assert.deepEqual(changes, ['other', 'returning']);

const utterances = actions.filter(event => event.type === 'utterance');
assert.equal(utterances[0].text, thursday.user);
assert.equal(utterances[1].text, thursday.correctedByDriver);
assert.equal(utterances.at(-1).text, saturday.user);
assert(utterances.at(-1).ms - utterances[0].ms >= 2 * 86_400_000);

const interrupted = observations.find(event => event.type === 'interrupted');
const lastBeforeCall = interrupted.completed.at(-1);
const spoken = (from, to) => observations.filter(event => event.type === 'heard' && event.ms > from && event.ms < to);
const afterCancel = spoken(utterances[0].ms, utterances[1].ms);
assert.equal(afterCancel[0].text, thursday.reply);
assert(thursday.reply.includes(lastBeforeCall));
const rest = actions[0].segments.slice(interrupted.completed.length);
assert.deepEqual(afterCancel.slice(1).map(event => event.text), rest);

for (const row of saturday.lookup.heardRows) {
  assert(row.text.includes(saturday.lookup.term));
  assert(observations.some(event => event.type === 'heard' && event.ms === row.ms && event.text === row.text));
}
assert(saturday.lookup.heardRows.some(row => row.text === lastBeforeCall));
const {nav} = ports.read();
assert.equal(nav.destination, saturday.route.finalDestination);
assert.equal(nav.arrived, saturday.route.arrived);
assert.equal(city.get(nav.destination).name, lastBeforeCall);
assert.equal(observations.at(-1).text, saturday.reply);
assert(saturday.reply.includes('台阶'));

console.table([
  {观察: '来电前最后完整播出', 结果: lastBeforeCall},
  {观察: '主驾要求停止后仍播出', 结果: rest.join('、')},
  {观察: '归档中可查的相关已播记录', 结果: saturday.lookup.heardRows.length},
  {观察: '原主驾回车重新授权后导航', 结果: city.get(nav.destination).name},
  {观察: '订桌前仍需确认', 结果: saturday.reply}
]);
console.log(`已重放 ${actions.length} 个模拟动作，核对 ${observations.length} 条车况或播报观察。`);
