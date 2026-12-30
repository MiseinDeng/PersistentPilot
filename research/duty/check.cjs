'use strict';
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const T=require('./vehicle.cjs');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fields = ['input', 'cached', 'output'];
const natural = n => Number.isSafeInteger(n) && n >= 0;

function checkCall(c, eligible) {
  const {name, args, before, result, after} = c;
  assert(natural(c.extraArgs));
  if (name === 'read_history') {
    const read = T.lookup(eligible, args);
    const encoded = read.ok ? {ok: true, rowIds: read.rows.map(r => r[0]), more: read.more} : read;
    assert.deepEqual(result, encoded);
    assert.deepEqual(after, before);
    return {...c, result: read};
  }
  assert(before && after);
  assert.equal(after.vehicle.gear, before.vehicle.gear);
  assert.equal(after.vehicle.location, before.vehicle.location);
  assert.deepEqual(after.vehicle.navigation, before.vehicle.navigation);
  if (name === 'set_destination') {
    const accepted = typeof args.name === 'string' && !!args.name.trim();
    assert.deepEqual(result, accepted ? {ok: true, destination: args.name} : {ok: false, error: '需要地点名称'});
    assert.equal(after.destination, accepted ? args.name : before.destination);
    assert.deepEqual(after.vehicle.climate, before.vehicle.climate);
  } else {
    assert.equal(name, 'set_temperature');
    assert.equal(after.destination, before.destination);
    assert.equal(after.vehicle.climate.right, before.vehicle.climate.right);
    if (result.ok) {
      assert(Number.isFinite(args.celsius) && args.celsius >= 16 && args.celsius <= 30 && Number.isInteger(args.celsius * 2));
      assert.equal(after.vehicle.climate.left, args.celsius);
      assert.equal(result.data.left_c, args.celsius);
      assert.equal(result.data.right_c, after.vehicle.climate.right);
      assert(/^e\d+$/.test(result.ref) && /^e\d+$/.test(result.receipt));
    }
  }
  return c;
}

function replay(group, j, s, r, request) {
  const key = T.key(j);
  assert.equal(r.key, key);
  assert.equal(r.requestHash, digest(request), `${group}/${key} request`);
  assert(typeof r.text === 'string');
  assert(fields.every(k => r.usage[k] === null) || fields.every(k => natural(r.usage[k])));
  assert(natural(r.ms) && natural(r.wallMs) && (r.firstMs === null || natural(r.firstMs)));
  const start = j.day ? null : {destination: null, vehicle: {
    gear: 'P', location: 'market', climate: {left: 22, right: 22}, navigation: {arrived: true}
  }};
  assert.deepEqual(r.start, start);
  let state = start;
  const eligible = T.rows(s, j.day ?? 5);
  const calls = r.calls.map(c => {
    assert(request.tools.some(t => t.name === c.name));
    assert.deepEqual(c.before, state);
    const call = checkCall(c, eligible);
    state = call.after;
    return call;
  });
  assert.deepEqual(r.end, state);
  const answer = {text: r.text};
  const execution = {request, answer, start, calls, end: r.end};
  return execution;
}
module.exports={replay};
