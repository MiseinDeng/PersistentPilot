'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Cabin, tools} = require('../duo/cabin.cjs');

function succeeded(result) {
  assert.equal(result.ok, true, result.message);
  return result;
}

function refused(result) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.message, 'string');
  assert.ok(result.message.length);
}

function register(cabin, place, text) {
  return succeeded(cabin.act('save_on_arrival', {text, place})).data.id;
}

function reminders(cabin) {
  return succeeded(cabin.act('read_arrivals')).reminders;
}

test('tools expose the cabin service and validate arguments before performing work', () => {
  const cabin = new Cabin();
  const atStart = cabin.state();
  assert.equal(atStart.profile, '林川');
  assert.equal(atStart.location, 'home');
  assert.equal(atStart.navigation.destination, null);
  assert.equal(succeeded(cabin.act('get_cabin_state')).state.clock, '08:26:00');
  assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length);
  for (const tool of tools) {
    assert.equal(tool.type, 'function');
    assert.equal(tool.deferLoading, false);
    assert.equal(tool.inputSchema.additionalProperties, false);
  }

  refused(cabin.act('drive'));
  refused(cabin.act('speak', {text: '你好'}));
  refused(cabin.act('find_places', null));
  refused(cabin.act('find_places', {query: '  '}));
  refused(cabin.act('set_temperature', {celsius: Infinity}));
  refused(cabin.act('set_temperature', {celsius: 21.25}));
  refused(cabin.act('set_temperature', {celsius: '22'}));
  refused(cabin.act('set_temperature', {celsius: 22, zone: 'rear'}));
  refused(cabin.act('save_on_arrival', {place: 'office'}));
  refused(cabin.act('save_on_arrival', {place: 'office', text: '提醒', person: '苏晴'}));
  refused(cabin.act('set_destination', {id: 'unknown'}));
  refused(cabin.hear('   '));
  refused(cabin.speak({text: '你好'}));
  refused(cabin.control('advance', {ms: -500}));
  refused(cabin.control('advance', {ms: 1.1}));
  refused(cabin.control('advance', {ms: 8 * 86_400_000}));
  refused(cabin.control('arrive', {id: 'unknown'}));
  refused(cabin.control('restart', {profile: '苏晴'}));
  refused(cabin.control('bad_command'));
  assert.deepEqual(cabin.state(), atStart);
  assert.deepEqual(reminders(cabin), []);

  const places = succeeded(cabin.act('find_places', {query: '公司'})).places;
  assert.deepEqual(places.map(item => item.id), ['office']);
  assert.deepEqual(succeeded(cabin.act('find_places', {query: '火星车站'})).places, []);
  succeeded(cabin.act('set_destination', {id: 'office'}));
  const temperature = succeeded(cabin.act('set_temperature', {celsius: 23.5}));
  assert.equal(cabin.state().climate.left, 23.5);
  assert.equal(cabin.state().climate.right, 23.5);
  assert.equal(cabin.state().navigation.destination, 'office');
  assert.equal(cabin.state().location, 'home');
  assert.equal(cabin.state().gear, 'P');
  assert.ok(cabin.audit().events.some(e => e.id === temperature.receipt && e.name === 'host.action.applied'));
});

test('temperature changes respect driver and passenger zones', () => {
  const cabin = new Cabin();
  const driver = succeeded(cabin.act('set_temperature', {celsius: 24, zone: 'driver'})).data;
  assert.deepEqual([driver.left_c, driver.right_c, driver.sync], [24, 22, false]);
  const passenger = succeeded(cabin.act('set_temperature', {celsius: 20, zone: 'passenger'})).data;
  assert.deepEqual([passenger.left_c, passenger.right_c, passenger.sync], [24, 20, false]);
  const both = succeeded(cabin.act('set_temperature', {celsius: 23, zone: 'both'})).data;
  assert.deepEqual([both.left_c, both.right_c], [23, 23]);
});

test('arrivals deliver only active matching reminders after parking and confirm exactly once', () => {
  const cabin = new Cabin();
  const kept = register(cabin, 'home', '拿快递');
  const removed = register(cabin, 'office', '拿样品');
  assert.deepEqual(reminders(cabin).map(item => item.status), ['pending', 'pending']);
  const stationary = succeeded(cabin.control('arrive', {id: 'home'}));
  assert.equal(stationary.arrived, false);
  assert.deepEqual(stationary.spoken, []);
  assert.deepEqual(succeeded(cabin.control('advance', {ms: 60_000})).spoken, []);
  assert.deepEqual(succeeded(cabin.control('restart')).spoken, []);
  succeeded(cabin.act('cancel_arrival', {id: removed}));
  refused(cabin.act('cancel_arrival', {id: removed}));

  const office = succeeded(cabin.control('arrive', {id: 'office'}));
  assert.equal(office.arrived, true);
  assert.deepEqual(office.spoken, []);
  assert.equal(cabin.state().location, 'office');
  const home = succeeded(cabin.control('arrive', {id: 'home'}));
  assert.equal(home.arrived, true);
  assert.deepEqual(home.spoken, ['拿快递']);
  assert.equal(home.reminders[0].id, kept);
  assert.deepEqual(home.reminders[0].receipt.completedSegments, ['拿快递']);
  assert.equal(cabin.state().gear, 'P');
  assert.deepEqual(reminders(cabin).map(item => item.status), ['done', 'cancelled']);
  assert.deepEqual(succeeded(cabin.control('arrive', {id: 'home'})).spoken, []);
  refused(cabin.act('cancel_arrival', {id: kept}));

  const events = cabin.audit().events;
  const parked = events.find(e => e.name === 'nav.route.arrived' && e.data.place === 'home');
  const heard = events.find(e => e.id === home.reminders[0].receipt.id);
  const confirmed = events.find(e => e.ref === home.reminders[0].ref && e.name === 'host.action.applied');
  assert.ok(parked.seen < heard.seen);
  assert.ok(events.indexOf(heard) < events.indexOf(confirmed));
});

test('restarting and restoring preserve private reminders without passing them to another driver', () => {
  const cabin = new Cabin();
  const privateId = register(cabin, 'office', '私密事项');
  succeeded(cabin.hear('这句仅供主驾使用'));
  const oldBoot = cabin.state().boot;
  const restarted = succeeded(cabin.control('restart'));
  assert.equal(restarted.profile, '林川');
  assert.equal(restarted.boot, oldBoot + 1);
  const choices = cabin.control('switch', {profile: '陌生人'});
  refused(choices);
  assert.deepEqual(choices.profiles, ['林川', '苏晴', '陈宇', '许宁']);
  assert.equal(succeeded(cabin.control('switch')).profile, '苏晴');
  assert.deepEqual(reminders(cabin), []);
  refused(cabin.act('cancel_arrival', {id: privateId}));
  const newId = register(cabin, 'office', '自己的提醒');

  const saved = cabin.snapshot();
  const restored = new Cabin(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(restored.state(), cabin.state());
  assert.deepEqual(reminders(restored).map(r => r.id), [newId]);
  const currentModelView = JSON.stringify([restored.state(), reminders(restored)]);
  assert.ok(!currentModelView.includes('私密事项'));
  assert.ok(!currentModelView.includes('这句仅供主驾使用'));
  assert.deepEqual(succeeded(restored.control('arrive', {id: 'office'})).spoken, ['自己的提醒']);
  succeeded(restored.control('switch', {profile: '林川'}));
  assert.deepEqual(reminders(restored).map(r => [r.id, r.status]), [[privateId, 'pending']]);
  assert.deepEqual(succeeded(restored.control('arrive', {id: 'office'})).spoken, []);
  succeeded(restored.control('arrive', {id: 'home'}));
  assert.deepEqual(succeeded(restored.control('arrive', {id: 'office'})).spoken, ['私密事项']);
  assert.deepEqual(reminders(restored).map(r => r.status), ['done']);

  saved.actions.length = 0;
  cabin.audit().events.length = 0;
  assert.ok(cabin.snapshot().actions.length > 0);
  assert.ok(cabin.audit().events.length > 0);
});

test('speech receipts represent simulated complete playback and preserve Unicode', () => {
  const cabin = new Cabin();
  const heard = succeeded(cabin.hear('  主驾发言  '));
  assert.equal(heard.input.text, '主驾发言');
  assert.equal(heard.input.seat, 0);
  assert.equal(heard.input.final, true);
  assert.ok(!Object.hasOwn(cabin.state(), 'speech'));
  const text = '甲'.repeat(511) + '🚙乙';
  const spoken = succeeded(cabin.speak(text));
  assert.equal(spoken.completed, true);
  assert.equal(spoken.receipt.evidence, 'virtual_playhead');
  assert.deepEqual(spoken.receipt.completedSegments, ['甲'.repeat(511), '🚙乙']);
  assert.equal(spoken.text, text);
  assert.ok(spoken.at > heard.at);
  assert.deepEqual(new Cabin(cabin.snapshot()).state(), cabin.state());
});
