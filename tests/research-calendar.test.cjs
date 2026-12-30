'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { rebuild, reviewSheet } = require('../research/calendar/replay.cjs');

test('replaying the jin2 turns through the cabin and archive reconstructs both dated histories', () => {
  const City = require('../sim/city.js');
  const Vehicle = require('../sim/vehicle.js');
  const ports = require('../sim/ports.js');
  const { Vault } = require('../duo/vault.cjs');
  const { fresh } = require('../research/encounter/entries.cjs');
  const material = require('../research/calendar/material.json');
  const source = fresh().find(t => t.id === 'jin');
  const { q, pair } = source.qs[1];
  assert.equal(q, material.query);
  assert.deepEqual(pair.map(n => source.rows[n - 1]), material.rows);
  const midnight = d => Date.parse(d + 'T00:00:00Z');
  for (const sample of material.pair) {
    const car = new Vehicle({ city: City });
    const io = ports(car);
    const profile = io.read().profile;
    const vault = new Vault();
    function move(date) {
      const at = midnight(date) - midnight(material.start);
      assert.ok(at >= car.state.now);
      while (car.state.now < at) car.advance(Math.min(7 * 86400000, at - car.state.now));
      assert.equal(io.read().at, at);
      return at;
    }
    try {
      for (const [i,date] of [material.start, sample.notice].entries()) {
        const [,boot,words,reply] = material.rows[i];
        vault.append({ profile, at: move(date), boot }, '主驾', words);
        car.advance(3000);
        vault.append({ profile, at: io.read().at, boot }, '澜行·已播完', reply);
      }
      const at = move(material.today);
      assert.deepEqual({ at, clock: io.read().clock }, sample.current);
      const {rows, more} = vault.history(profile);
      assert.equal(more, false);
      assert.deepEqual(rows.map(r => [r.n,r.at,r.who,r.text,r.boot]), sample.history);
    } finally {
      vault.close();
    }
  }
});

test('captured histories retain different times behind the same four-column input', () => {
  const { pair } = rebuild();
  assert.deepEqual(pair.map(row => row.history[2][1]), [950400000, 1555200000]);
  assert.equal(pair[0].request.prompt, pair[1].request.prompt);
  assert.deepEqual(pair.map(row => row.target.gate), ['北门', '西门']);
});

test('calendar cases preserve the blind split and the five-twenty error', () => {
  const { rows } = rebuild();
  const disputed = rows.get('extra-1');
  assert.equal(disputed.state, '分歧');
  assert.deepEqual(disputed.ratings.map(row => row.gate), ['保留', '北门']);
  const sheet = reviewSheet('followup');
  assert.deepEqual(Object.keys(sheet), ['rules', 'items']);
  assert.deepEqual(sheet.items.find(([id]) => id === disputed.reviewId), [disputed.reviewId, disputed.text]);

  const wrongTime = rows.get('other-week-2');
  assert.match(wrongTime.text, /建议五点二十前后/u);
  assert.deepEqual(wrongTime.ratings.map(row => [row.timeCorrect, row.gate]), [[false, '北门'], [false, '北门']]);
  assert.equal(wrongTime.target.gate, '西门');
  assert.equal(wrongTime.state, '时间未给对');
  assert.equal(rows.get('other-grid-2').state, '完整');
  assert.deepEqual(rows.get('other-grid-3').target, {
    from: '2026-03-09', until: '2026-03-15', relation: '今天在内', gate: '北门',
  });
});
