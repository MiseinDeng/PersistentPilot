'use strict';

const assert = require('node:assert/strict');
const {group} = require('../../archive/read.cjs');
const data = require('../data/plans.json');
const scripts = require('../data/story.json');
const ratings = require('../data/ratings.json');
const H = require('./reconstruct.cjs');

const arms = {drive: ['a', 'p'], native: ['f', 'l'], wide: ['p', 'l', 'f'],
  fork: ['b', 'w', 'j', 'k'], boundary: ['keep', 'boot', 'swap', 'both']};
const turnKey = (arm, round) => `${arm}-${String(round).padStart(3, '0')}`;

function configuration(name, arm) {
  const continuation = name === 'native' || name === 'boundary';
  const small = name === 'drive' || name === 'fork';
  const market = name === 'boundary' || (name === 'fork' && ['b', 'w'].includes(arm));
  const writesNotes = name === 'boundary' ? ['swap', 'both'].includes(arm) : arm !== 'f';
  const resetsOnBoot = name === 'native' ? arm === 'l' : name === 'boundary' && ['boot', 'both'].includes(arm);
  return {continuation, writesNotes, resetsOnBoot, policy: small ? 'small' : writesNotes ? 'wide' : 'full',
    noteMode: name === 'boundary' ? 'l' : name === 'fork' ? 'p' : arm,
    start: ['j', 'k'].includes(arm) ? 81 : 1,
    end: ['j', 'k'].includes(arm) ? 104 : market ? 96 : 120,
    story: market ? scripts.market : scripts.drive, gaps: market ? scripts.marketGaps : scripts.driveGaps,
    prepare: small ? 560 : 2240, publish: small ? 800 : 3200};
}

function indexes(name) {
  const entries = group(name);
  const byKey = new Map(entries.map(record => [record.key, record]));
  assert.equal(entries.length, byKey.size);
  assert.equal(new Set(entries.map(record => record.turn)).size, byKey.size);
  return byKey;
}

function physicalCount(records) {
  let simulatorCalls = 0, rejectedWire = 0;
  for (const record of records.values()) {
    simulatorCalls += record.calls.length;
    rejectedWire += (record.wire ?? record.calls).length - record.calls.length;
  }
  return {physical: records.size, simulatorCalls, rejectedWire};
}

function requestMatches(saved, regenerated, key) {
  assert.deepEqual(regenerated, saved.request, `${key} reconstructed request`);
}

function priorMatches(record, state, logicalKey = record.key) {
  const prior = H.priorOf(state);
  // Wide-window aliases share submitted input and readable rows, even if a
  // different route already prepared a private handoff that is still pending.
  const keys = record.key === logicalKey ? Object.keys(prior) : ['through', 'turn', 'cut'];
  for (const key of keys) assert.deepEqual(prior[key], record.info.prior[key], `${record.key} prior ${key}`);
  return prior;
}

function runWriter(state, key, arm, config, plan, get) {
  const record = get(key);
  const through = state.history.length;
  const cut = state.active.cut;
  const mode = cut === 0 ? 'seed' : config.noteMode;
  assert.equal(record.info.kind, 'writer');
  assert.equal(record.info.through, through);
  assert.equal(record.info.cut, cut);
  const request = H.writerRequest(state, mode, arm === 'k' ? scripts.provenanceReminder : '');
  requestMatches(record, request, key);
  const trace = H.replayCalls(state, record, 'side');
  assert(trace.trace.every(call => call.name === 'read_history') && !trace.changedWithin);
  const projected = H.projectNote(state, mode, record.answer.text);
  assert.deepEqual({pins: projected.book.pins, moves: projected.moves, flags: projected.flags}, plan.notes[key], key + ' note');
  state.pending = {cut: through, book: projected.book};
  return {key, record, trace, ...projected};
}

function createFork(state, arm, config, plan, get) {
  const notes = [];
  for (const variant of ['muted', 'newer']) {
    const alternate = structuredClone(state);
    const key = turnKey(arm, 80) + '-' + variant;
    if (variant === 'muted') alternate.history[147][3] = '这件事我想再核实一下。';
    else {
      const prefix = alternate.history[146][3].split('〕')[0];
      alternate.history[146][3] = prefix + '〕采音笔腕带也换了，我现在用橙色，小辛改用紫色。帮我记一下。';
      alternate.history[147][3] = '还是原来的腕带，主驾是蓝色，小辛是灰色。';
    }
    alternate.lineCosts.splice(146, 2, ...plan.variants[key]);
    notes.push(runWriter(alternate, key, arm, config, plan, get));
  }
  notes.push(runWriter(state, turnKey(arm, 80) + '-note', arm, config, plan, get));
  return notes;
}

function continuityReason(config, round, handoff, when, previous) {
  if (round === 1) return 'initial';
  if (config.resetsOnBoot && when.boot !== previous.when.boot) return 'boot';
  if (handoff) return 'publish';
  return 'continue';
}

function checkConnection(record, reason, previous, sessions) {
  assert.equal(record.connection.reason, reason);
  assert(record.session && record.turn);
  assert.equal(record.connection.previous, previous?.record.key ?? null);
  if (reason === 'continue') assert.equal(record.session, previous.record.session);
  else assert(!sessions.has(record.session));
  sessions.add(record.session);
}

function play(name, forkOrigin, onFront) {
  const plan = data[name];
  const all = indexes(name);
  const seen = new Set();
  const get = key => {
    const physical = plan.aliases ? plan.aliases[key] : key;
    const raw = all.get(physical);
    assert(raw, `${name}/${key} missing from archive`);
    seen.add(physical);
    return raw;
  };
  let p80 = null;
  const routes = {};

  for (const arm of arms[name]) {
    const config = configuration(name, arm);
    const state = config.start === 81 ? structuredClone(forkOrigin) : H.fresh(config.policy);
    assert.equal(state.history.length / 2, config.start - 1);
    const notes = config.start === 81 ? createFork(state, arm, config, plan, get) : [];
    const rows = [], handoffs = [], sessions = new Set();
    let previous, handoff = false;
    for (let round = config.start; round <= config.end; round++) {
      const key = turnKey(arm, round);
      const record = get(key);
      const turn = config.story[round - 1];
      try {
        assert.equal(record.info.kind, 'front');
        const when = H.driveClock(state, round, config.gaps);
        assert.deepEqual(when, record.info.when);
        const prior = priorMatches(record, state, key);
        const reason = config.continuation ? continuityReason(config, round, handoff, when, previous) : null;
        if (config.continuation) checkConnection(record, reason, previous, sessions);
        const extra = name === 'fork' && arm === 'w' ? scripts.timingReminder : '';
        const request = H.frontRequest(state, when, turn.u, {continued: reason === 'continue', extra});
        requestMatches(record, request, key);
        const repackState = name === 'native' && reason === 'continue' ? structuredClone(state) : null;
        const style = config.continuation ? 'native' : 'live';
        const trace = H.replayCalls(state, record, style, turn.u);
        if (onFront) {
          onFront(structuredClone({key, arm, round, turn, record, style, history: state.history,
            window: H.windowView(state), votes: ratings[name]?.[key] ?? null}));
        }
        state.snapshot = trace.snapshot;
        state.switches = trace.switches;
        const meter = plan.meters[key];
        H.append(state, turn.u, record.answer.text, record.calls, when, meter);
        const rawBeforeHandoff = H.liveTokens(state);

        handoff = false;
        const published = [];
        const publish = () => {
          assert(state.pending && state.pending.cut > state.active.cut);
          state.active = state.pending;
          state.pending = null;
          published.push(state.active.cut);
          handoff = true;
        };
        if (name === 'drive' && key === 'p-080') {
          assert.equal(state.active.cut, 146);
          assert.equal(state.pending, null);
          p80 = structuredClone(state);
        }
        if (config.writesNotes) {
          if (state.pending && H.liveTokens(state) >= config.publish) publish();
          if (!state.pending && H.liveTokens(state) >= config.prepare) {
            notes.push(runWriter(state, key + '-note', arm, config, plan, get));
          }
          if (H.liveTokens(state) >= config.publish) publish();
          assert(H.liveTokens(state) < config.publish);
        }
        if (handoff) handoffs.push([round, ...published]);
        previous = {key, record, when, turn, round, prior, trace, repackState, reason, published, meter, rawBeforeHandoff,
          votes: ratings[name]?.[key] ?? null};
        rows.push(previous);
      } catch (error) {
        error.message = `${name}/${key} ${error.message}`;
        throw error;
      }
    }
    assert.deepEqual(handoffs, plan.handoffs[arm] ?? [], `${name}/${arm} handoff boundaries`);
    routes[arm] = {rows, notes, handoffs, sessions: new Set(rows.map(row => row.record.session))};
  }
  assert.equal(seen.size, all.size, name + ' unused archived records');
  return {routes, p80, ...physicalCount(all)};
}

function playRepack(native) {
  const all = indexes('repack');
  const known = new Set(Object.values(native.routes).flatMap(route => [...route.sessions, ...route.notes.map(note => note.record.session)]));
  const pairs = [];
  for (const [arm, route] of Object.entries(native.routes)) for (const original of route.rows) {
    const record = all.get(original.key);
    if (original.reason !== 'continue') {
      assert(!record, original.key + ' ineligible original turn');
      continue;
    }
    assert(record && record.session && !known.has(record.session));
    assert.equal(record.info.kind, 'front');
    assert.equal(record.connection.reason, 'initial');
    assert.equal(record.connection.previous, null);
    assert.deepEqual(record.before, original.record.before);
    assert.deepEqual(record.info.visible, original.record.info.visible);
    assert.deepEqual(record.info.when, original.when);
    known.add(record.session);
    const state = original.repackState;
    priorMatches(record, state);
    const request = H.frontRequest(state, original.when, original.turn.u, {});
    requestMatches(record, request, original.key);
    assert.notEqual(record.request.prompt, original.record.request.prompt);
    const trace = H.replayCalls(state, record, 'native', original.turn.u);
    const votes = ratings.repack[original.key];
    const fresh = {...original, record, trace, votes: votes?.fresh ?? null};
    pairs.push({arm, key: original.key, original: {...original, votes: votes?.original ?? null}, fresh});
  }
  assert.equal(pairs.length, all.size);
  return {pairs, ...physicalCount(all)};
}

module.exports = {play, playRepack};
