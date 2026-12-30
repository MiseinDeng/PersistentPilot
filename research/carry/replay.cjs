'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const T = require('./protocol.cjs');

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
  const outcome = j.day ? {page: T.page(r.text)} : {score: T.grade(s, j, execution)};
  return {group, ...j, key, previous: T.previous(j), ...execution, ...outcome,
    usage: r.usage, ms: r.ms, wallMs: r.wallMs, firstMs: r.firstMs};
}

function audit(data) {
  assert.equal(data.format, 1);
  assert.equal(data.environment.model, 'gpt-6-luna');
  assert.equal(data.environment.effort, 'low');
  const stories = Object.fromEntries(data.stories.map(s => [s.id, s]));
  assert.deepEqual(Object.keys(stories).sort(), ['d1a', 'd1b', 'd2a', 'd2b', 'h1', 'h2', 'h3', 'h4']);
  assert.equal(data.stories.length, 8);
  const plan = T.schedule();
  const jobs17 = plan.blocks.flatMap(b => b.jobs).concat(plan.front);
  const jobs22 = T.schedule22(plan);
  assert.equal(data.collection.prepared17, jobs17.length - plan.front.length);
  assert.equal(data.collection.front17, plan.front.length);
  assert(natural(data.collection.orphaned17));
  assert.equal(data.run17.length, jobs17.length);
  assert.equal(data.run22.length, jobs22.length);
  const by17 = new Map();
  const rows17 = jobs17.map((j, i) => {
    const prev = T.previous(j);
    const request = T.request(stories[j.id], j, prev ? by17.get(prev).page : undefined);
    const v = replay('17', j, stories[j.id], data.run17[i], request);
    by17.set(v.key, v);
    return v;
  });
  for (const v of rows17.filter(r => r.again)) {
    assert.deepEqual(v.request, by17.get(T.key({...v, again: false})).request);
  }
  const rows22 = jobs22.map((j, i) => replay('22', j, stories[j.id], data.run22[i], T.withoutLookup(by17.get(T.key(j)).request)));
  return {stories, by17, rows: rows17.concat(rows22)};
}

function counts(rows) {
  const scores = rows.map(r => r.score);
  return {turns: rows.length, ok: scores.filter(s => s.ok).length,
    reads: scores.reduce((n, s) => n + s.reads, 0), withoutLookup: scores.filter(s => s.withoutLookup).length,
    wrong: scores.filter(s => s.wrong).length, rejected: scores.filter(s => s.rejected).length,
    none: scores.filter(s => s.none).length, repeated: scores.filter(s => s.repeated).length};
}

function report({stories, rows}) {
  const storyIds = Object.keys(stories).sort();
  return ['17', '22'].map(group => {
    const front = rows.filter(r => r.group === group && r.score);
    const scores = new Map(front.map(r => [r.key, r.score.ok]));
    const success = (id, arm, again = false) => scores.get(T.key({id, arm, q: 'past', again}));
    const groupCounts = ids => Object.fromEntries(T.arms.map(arm => {
      const picked = front.filter(r => r.arm === arm && ids.includes(r.id));
      return [arm, {past: counts(picked.filter(r => r.q === 'past' && !r.again)),
        again: counts(picked.filter(r => r.again)), neutral: counts(picked.filter(r => r.q === 'neutral'))}];
    }));
    return {group, development: groupCounts(storyIds.filter(id => id[0] === 'd')),
      held: groupCounts(storyIds.filter(id => id[0] === 'h')),
      pairs: storyIds.map(id => ({id, fresh: [success(id, 'fresh'), success(id, 'fresh', true)],
        kept: [success(id, 'kept'), success(id, 'kept', true)]})),
      mirrored: ['d1', 'd2'].map(story => ({story,
        bothInitial: Object.fromEntries(T.arms.map(arm => [arm, success(story + 'a', arm) && success(story + 'b', arm)]))}))};
  });
}

function usage(rows) {
  const known = rows.filter(r => r.usage.input !== null);
  const tokens = Object.fromEntries(fields.map(k => [k, known.reduce((sum, r) => sum + r.usage[k], 0)]));
  tokens.uncached = tokens.input - tokens.cached;
  return {turns: rows.length, withUsage: known.length, tokens,
    ms: rows.reduce((sum, r) => sum + r.ms, 0), wallMs: rows.reduce((sum, r) => sum + r.wallMs, 0)};
}

function chain(by17, row) {
  const steps = [];
  for (let k = row.previous; k; k = by17.get(k).previous) steps.unshift(by17.get(k));
  return steps;
}

function cost({by17, rows}) {
  return ['17', '22'].map(group => {
    const front = rows.filter(r => r.group === group && r.score);
    const backend = rows.filter(r => r.group === group && r.page);
    return {group, physical: {backend: usage(backend), front: usage(front)},
      arms: Object.fromEntries(T.arms.map(arm => {
        const picked = front.filter(r => r.arm === arm);
        const past = picked.filter(r => r.q === 'past' && !r.again);
        return [arm, {priorPath17: usage(past.flatMap(r => chain(by17, r))), past: usage(past),
          again: usage(picked.filter(r => r.again)), neutral: usage(picked.filter(r => r.q === 'neutral'))}];
      }))};
  });
}

function show(run, group, key) {
  const row = run.rows.find(r => r.group === group && r.key === key);
  assert(row, 'Unknown group or key. Use --list.');
  const story = run.stories[row.id];
  const sourceLines = row.score?.sourceLines ?? [];
  return {...row, expected: row.day ? null : row.q === 'past' ? story.expected : story.neutralExpected,
    evidence: T.rows(story).filter(r => sourceLines.includes(r[0])),
    sourcesInitiallyLiteral: sourceLines.filter(id => row.score.literal.includes(id)),
    sourcesReadBeforeWrite: sourceLines.filter(id => row.score.returned.includes(id)),
    handoffs: chain(run.by17, row).map(({key, page}) => ({key, ...page}))};
}

if (require.main === module) {
  try {
    const [mode, group, key] = process.argv.slice(2);
    const data = require('./evidence.json');
    const run = audit(data);
    let output;
    if (!mode) output = {verified: run.rows.length, environment: data.environment, collection: data.collection, report: report(run)};
    else if (mode === '--cost') output = cost(run);
    else if (mode === '--list') output = run.rows.map(r => [r.group, r.key]);
    else if (mode === '--show') output = show(run, group, key);
    else throw Error('Use --list, --show <17|22> <key>, or --cost.');
    console.log(JSON.stringify(output, null, 2));
  } catch (error) {
    console.error(error.code === 'MODULE_NOT_FOUND' ? 'evidence.json is required for replay.' : error.message);
    process.exitCode = 1;
  }
}

module.exports = {audit, report, show, cost};
