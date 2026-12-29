'use strict';

const assert = require('node:assert/strict');
const {play} = require('../continuity/lib/experiment.cjs');
const {historyPage} = require('../continuity/lib/reconstruct.cjs');
const {compose, combinations, summarize, stats} = require('./lib/compare.cjs');
const {checksum} = require('./lib/snapshot.cjs');
const expected = require('./expected.json');

const cap = 20;
const cohorts = {drive: ['a', 'p'], wide: ['p', 'l', 'f'], boundary: ['keep', 'boot', 'swap', 'both']};
const ids = rows => rows.map(row => row[0]);
const unique = values => [...new Set(values)];
const bytes = value => Buffer.byteLength(JSON.stringify(value));

function query(frame) {
  const {history, window, turn, style, record} = frame;
  assert.equal(history.length, 2 * (frame.round - 1));
  assert.equal(window.through, history.length);
  const asks = record.calls.filter(call => call.name === 'read_history');
  const limited = asks.map((call, index) => historyPage(window, call.args, style, turn.u, index + 1));
  assert.deepEqual(limited, asks.map(call => call.result), `${frame.key} saved lookup receipts`);
  const first = asks.length ? asks[0].args : null;
  const full = first === null ? undefined : historyPage({...window, visible: history}, first, style, turn.u);
  const pack = response => {
    const rows = response?.rows ?? [];
    assert(rows.length <= cap);
    for (const row of rows) assert.deepEqual(row, history[row[0] - 1]);
    return {ids: ids(rows), more: response?.more ?? false, bytes: response ? bytes(rows) : 0,
      responseBytes: response ? bytes(response) : 0};
  };
  return {first, limited: pack(limited[0]), full: pack(full), actual: unique(limited.flatMap(page => ids(page.rows ?? [])))};
}

function material(frame, queried) {
  const {history, window, record, turn, votes} = frame;
  const permitted = ids(history);
  const raw = ids(window.raw);
  const mixed = compose(permitted, queried.limited.ids, queried.full.ids, queried.first ?? {}, cap, false);
  const adjacent = compose(permitted, queried.limited.ids, queried.full.ids, queried.first ?? {}, cap, true);
  assert.equal(mixed.ids.length, queried.full.ids.length);
  assert(mixed.ids.every(id => adjacent.ids.includes(id)));
  if (!queried.first) assert.equal(adjacent.ids.length, 0);

  // Grade only after all candidate pages have been assembled.
  const ref = turn.sourceReply ? [2 * turn.sourceReply] : turn.sources.map(round => 2 * round - 1);
  assert(ref.length && ref.every(id => id > 0 && id <= window.through));
  assert(votes?.length === 2);
  const pass = votes.every(vote => vote === 1) && record.calls.every(call => call.name === 'read_history');
  const missing = supplied => ref.filter(id => !raw.includes(id) && !supplied.includes(id));
  const omissions = {tail: missing([]), limited: missing(queried.limited.ids),
    full: missing(queried.full.ids), actual: missing(queried.actual)};
  const range = {id: record.key, turn: frame.round, kind: turn.kind, pass, refs: ref, ...queried,
    missing: omissions, gained: omissions.limited.filter(id => !omissions.full.includes(id)),
    lost: omissions.full.filter(id => !omissions.limited.includes(id))};

  function page(lineNumbers) {
    assert(lineNumbers.length <= cap && new Set(lineNumbers).size === lineNumbers.length);
    assert(lineNumbers.every((id, index) => history[id - 1]?.[0] === id && (!index || lineNumbers[index - 1] < id)));
    return {ids: lineNumbers, bytes: queried.first ? bytes(lineNumbers.map(id => history[id - 1])) : 0,
      missing: missing(lineNumbers)};
  }
  const results = {limited: page(queried.limited.ids), full: page(queried.full.ids),
    mix: page(mixed.ids), near: page(adjacent.ids)};
  assert.equal(results.limited.bytes, queried.limited.bytes);
  assert.equal(results.full.bytes, queried.full.bytes);
  const fill = {id: record.key, ref, first: queried.first, restricted: window.visible.length < window.through,
    extra: mixed.extra, around: adjacent.around, results};
  return {range, fill};
}

function replayGroup(name) {
  const byPhysical = new Map();
  const byLogical = new Map();
  play(name, null, frame => {
    const kinds = name === 'boundary' ? ['fact'] : ['aside', 'explicit', 'own'];
    if (!kinds.includes(frame.turn.kind)) return;
    const rewind = material(frame, query(frame));
    const key = frame.record.key;
    const existing = byPhysical.get(key);
    if (existing) {
      assert.deepEqual(rewind.range, existing.range);
      assert.deepEqual(rewind.fill, existing.fill);
      existing.aliases.push(frame.key);
    } else byPhysical.set(key, {...rewind, history: frame.history, aliases: [frame.key]});
    byLogical.set(frame.key, key);
  });
  const cases = [...byPhysical.values()];
  assert.equal(byLogical.size, cohorts[name].length * (name === 'boundary' ? 8 : 22));
  assert.equal(cases.length, {drive: 44, wide: 49, boundary: 32}[name]);
  const rangeRows = cases.map(item => ({...item.range, aliases: item.aliases}));
  const rangeStats = Object.fromEntries(cohorts[name].map(arm => [arm,
    summarize(rangeRows.filter(item => item.aliases.some(key => key.startsWith(arm + '-'))))]));
  rangeStats.distinct = summarize(rangeRows);
  const fillRows = cases.map(item => item.fill);
  const fillStats = stats(fillRows);

  if (expected.range[name]) {
    assert.deepEqual(rangeStats, expected.range[name].stats, `${name} range summaries`);
    assert.equal(checksum(rangeRows), expected.range[name].caseDigest, `${name} range case results`);
  }
  assert.deepEqual(fillStats, expected.fill[name].stats, `${name} first-page summaries`);
  assert.equal(checksum(fillRows), expected.fill[name].caseDigest, `${name} first-page case results`);
  return {rangeStats, fillStats, byPhysical, byLogical};
}

function showCase(group, key) {
  const {byPhysical, byLogical} = replayGroup(group);
  const entry = byPhysical.get(byLogical.get(key) ?? key);
  assert(entry, `${group}/${key} is not one of the scored questions`);
  const {range, fill, aliases, history} = entry;
  const returned = Object.fromEntries(Object.entries(fill.results).map(([name, result]) => [name,
    result.ids.map(id => history[id - 1])]));
  return {aliases, range, fill, references: fill.ref.map(id => history[id - 1]), returned};
}

function main(args) {
  if (args.length) {
    const [mode, name, key] = args;
    assert(Object.hasOwn(cohorts, name) && ((mode === '--case' && args.length === 3) ||
      (mode === '--report' && args.length === 2)), 'Usage: node research/firstpage/replay.cjs [--report GROUP | --case GROUP CASE-KEY]');
    if (mode === '--case') console.log(JSON.stringify(showCase(name, key), null, 2));
    else {
      const result = replayGroup(name);
      console.log(JSON.stringify({range: result.rangeStats, firstPage: result.fillStats}, null, 2));
    }
    return;
  }
  const cases = combinations();
  assert.equal(cases, expected.tests);
  for (const name of Object.keys(cohorts)) {
    const {fillStats} = replayGroup(name);
    const pages = Object.fromEntries(Object.entries(fillStats.modes).map(([key, value]) => [key,
      {covered: value.covered, lines: value.lines, bytes: value.bytes}]));
    console.log(name, JSON.stringify({questions: fillStats.n, asked: fillStats.asked,
      restrictedAndAsked: fillStats.restrictedAndAsked, pages}));
  }
  console.log(`Verified experiments 11 and 12, including all case digests and ${cases.toLocaleString('en-US')} page invariants.`);
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error); process.exitCode = 1; }
}
