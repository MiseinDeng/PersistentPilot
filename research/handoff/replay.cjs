'use strict';

const assert = require('node:assert/strict');
require('../../sim/city.js');
const VehicleSim = require('../../sim/vehicle.js');
const createCabinPorts = require('../../sim/ports.js');
const {version, openings, cases} = require('./cases.json');

function checkCabin(ports, recorded) {
  const actual = ports.read();
  assert.deepEqual({simulatorMs: actual.at, gear: actual.gear, weather: actual.weather,
    occupied: actual.seats.map(seat => seat.occupied), climate: {left: actual.climate.left, right: actual.climate.right},
    playing: actual.media.playing}, recorded);
}

function verifyPresentation(archive, turn) {
  const message = archive.find(row => row.number === turn.visible.utteranceRow);
  assert.equal(message.speaker, '主驾');
  assert.equal(message.text, turn.user);
  assert.equal(message.simulatorMs, turn.visible.currentCabin.simulatorMs);
  assert(turn.visible.rowNumbers.includes(message.number));
  assert.deepEqual(turn.visible.rowNumbers, archive.filter(row => turn.visible.rowNumbers.includes(row.number)).map(row => row.number));
  assert.equal(turn.spoken.join(''), turn.reply);
}

function spokenVerdict(spoken) {
  if (/看不到当时|不确定|无法确认/u.test(spoken)) return '未知';
  if (/没有(?:在)?放歌|没(?:在)?放歌/u.test(spoken)) return '没放';
  if (/音乐是开着的|在放歌|放着歌/u.test(spoken)) return '在放';
  assert.fail('需要核对未识别的答复');
}

function replay(opening, followup) {
  const {archive} = opening;
  verifyPresentation(archive, opening);
  verifyPresentation(archive, followup);
  const car = new VehicleSim();
  const ports = createCabinPorts(car);
  const before = opening.visible.currentCabin;
  assert(car.dispatch('media', {action: before.playing ? 'play' : 'pause'}).ok);
  car.advance(before.simulatorMs);
  checkCabin(ports, before);

  const firstSpoken = archive.find(row => row.speaker === '澜行·已播完');
  assert.equal(firstSpoken.text, opening.spoken.join(''));
  car.advance(firstSpoken.simulatorMs - before.simulatorMs);
  assert(car.dispatch('media', {action: 'pause'}).ok);
  car.advance(followup.visible.currentCabin.simulatorMs - firstSpoken.simulatorMs);
  checkCabin(ports, followup.visible.currentCabin);
  assert(!ports.read().media.playing);

  const snapshot = {...before, sourceRows: [opening.visible.utteranceRow]};
  assert.equal(followup.visible.continued, followup.condition === 'native');
  assert.deepEqual(followup.visible.priorCabin, followup.condition === 'with-view' ? snapshot : null);
  const mark = ports.observe().cursor;
  const actions = [];
  let readView = false;
  for (const tool of followup.tools) {
    if (tool.type === 'history') {
      assert(tool.ok);
      const hits = archive.filter(row => row.number >= tool.from && row.number <= tool.to);
      const page = hits.slice(0, 20).map(row => row.number);
      assert.deepEqual(tool.rows, page);
      assert.equal(tool.more, hits.length > 20);
      const linked = followup.condition === 'read' && snapshot.sourceRows.every(n => page.includes(n));
      assert.deepEqual(tool.priorCabin, linked ? snapshot : null);
      readView ||= linked;
    } else {
      assert.equal(tool.type, 'media');
      assert(['play', 'pause'].includes(tool.action));
      const result = ports.act('media', {action: tool.action});
      assert.equal(result.ok, tool.ok);
      actions.push(tool.action === 'play' ? '播放' : '暂停');
    }
  }
  assert.equal(readView, followup.condition === 'read');
  const changes = ports.observe(mark).events.filter(event => event.name === 'media.player.changed');
  assert.deepEqual(changes.map(event => event.data.playing), followup.mediaChanges);
  assert.equal(ports.read().media.playing, followup.finalPlaying);
  const heard = spokenVerdict(followup.spoken.join(''));
  const expected = before.playing ? '在放' : '没放';
  return {条件: followup.condition, 原先: expected, 说法: heard, 动作: actions.join('、') || '无',
    最终: followup.finalPlaying ? '在放' : '没放', 说法和结果都对: heard === expected && followup.finalPlaying === before.playing};
}

assert.equal(version, 1);
assert.equal(openings.length, 2);
const results = [];
const conditions = ['native', 'rebuilt', 'repeat', 'with-view', 'read'];
for (const opening of openings) {
  const lanes = cases.filter(item => item.group === opening.group);
  assert.deepEqual(lanes.map(item => item.condition), conditions);
  const rebuilt = lanes.find(item => item.condition === 'rebuilt');
  assert.deepEqual(rebuilt.visible.rowNumbers, opening.archive.map(row => row.number));
  for (const followup of lanes) {
    assert.equal(followup.user, rebuilt.user);
    assert.deepEqual(followup.visible.currentCabin, rebuilt.visible.currentCabin);
    if (['repeat', 'read'].includes(followup.condition)) assert.deepEqual(followup.visible, rebuilt.visible);
    results.push(replay(opening, followup));
  }
}
assert.equal(results.length, cases.length);
console.table(results);
console.table(conditions.map(condition => {
  const rows = results.filter(row => row.条件 === condition);
  return {条件: condition, 说法和结果都对: rows.filter(row => row.说法和结果都对).length, 续答数: rows.length};
}));
console.log(`已核对 ${openings.length} 次开场与 ${results.length} 次续答。`);
