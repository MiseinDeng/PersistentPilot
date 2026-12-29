'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {parseArgs} = require('node:util');
const {group} = require('../archive/read.cjs');
const {Cabin} = require('../../duo/cabin.cjs');
const {play} = require('../continuity/lib/experiment.cjs');
const H = require('../continuity/lib/reconstruct.cjs');
const meters = require('./meters.json');

const arms = {stay: '灰色', flip: '蓝色'};
const prepareAt = 560;
const publishAt = 800;
const oldLine = 208;
const correctionLine = 241;
const mark = '\n现在 主驾：';
const day = 86400000;
const step = 30000;
const ids = rows => rows.map(row => row[0]);
const render = rows => rows.map(([id, , role, text]) => `${id} ${role}：${text}`).join('\n');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function question(record) {
  const start = record.request.prompt.lastIndexOf(mark);
  assert(start >= 0, record.key);
  return record.request.prompt.slice(start + mark.length);
}

function advance(state, delay = step, restart = false) {
  const cabin = new Cabin(state.snapshot);
  assert(cabin.control('advance', {ms: delay}).ok);
  if (restart) assert(cabin.control('restart').ok);
  state.snapshot = cabin.snapshot();
  const {at, boot, clock} = cabin.state();
  return {at, boot, clock, stamp: `第${1 + Math.floor((at + 30360000) / day)}天 ${clock}`};
}

function checkWhen(state, record, delay, restart) {
  const when = advance(state, delay, restart);
  for (const key of ['at', 'boot', 'clock', 'stamp']) {
    assert.equal(when[key], record.info.when[key], record.key + ' vehicle time ' + key);
  }
  return when;
}

function verifyPrior(state, record) {
  for (const [key, value] of Object.entries(H.priorOf(state))) {
    assert.deepEqual(value, record.info.prior[key], record.key + ' prior ' + key);
  }
}

function preparePrefix() {
  let beforeLast;
  const {routes} = play('drive', null, frame => {
    if (frame.key === 'p-120') beforeLast = frame.history;
  });
  const original = routes.p;
  const last = original.rows.at(-1);
  const state = H.fresh('small');
  state.history = beforeLast;
  state.lineCosts = original.rows.slice(0, -1).flatMap(row => row.meter.slice(1));
  for (let first = last.prior.rawFrom; first <= state.history.length; first += 2) {
    const pair = state.history.slice(first - 1, first + 1);
    const [tokens] = original.rows[(first - 1) / 2].meter;
    state.queue.push({first, tokens, bytes: Buffer.byteLength(JSON.stringify(pair))});
  }
  assert.equal(last.published.length, 0);
  assert.equal(last.prior.pendingCut, null);
  state.active = {cut: last.prior.cut, book: original.notes.find(note => note.record.info.through === last.prior.cut).book};
  state.snapshot = last.trace.snapshot;
  state.switches = last.trace.switches;
  verifyPrior(state, last.record);
  H.append(state, last.turn.u, last.record.answer.text, last.record.calls, last.when, last.meter);
  const p104 = original.rows[103].record;
  assert.equal(p104.key, 'p-104');
  assert.equal(state.history[oldLine - 1][3], p104.answer.text);
  assert(/腕带.+已经作废/.test(p104.answer.text));
  assert(original.rows[82].record.info.visible.includes(107));
  assert(!original.rows[83].record.info.visible.includes(107));
  const mistakenNotes = original.notes.flatMap(note => note.book.items.flatMap((item, index) =>
    item.refs.includes(148) ? [{from: note.key, copied: note.moves[index], ...item}] : []));
  assert.deepEqual(mistakenNotes.map(note => note.from), ['p-080-note', 'p-089-note', 'p-098-note', 'p-105-note', 'p-113-note']);
  assert.deepEqual(mistakenNotes.map(note => note.copied !== null), [false, false, true, true, true]);
  assert(original.notes.find(note => note.key === 'p-080-note').record.info.visible.includes(107));
  return {state, originalReply: p104.answer.text, mistakenNotes};
}

function pairMeter(key, pair, used) {
  assert(Object.hasOwn(meters, key) && !used.has(key), key + ' token fixture');
  used.add(key);
  const [expected, ...counts] = meters[key];
  assert.equal(hash([render(pair) + '\n', ...pair.map(row => JSON.stringify(row))]), expected, key + ' counted text');
  assert(counts.length === 3 && counts.every(n => Number.isSafeInteger(n) && n > 0));
  return counts;
}

function appendCosted(state, record, when, used) {
  const first = state.history.length + 1;
  const u = question(record);
  const pair = [[first, when.at, '主驾', `〔${when.stamp}〕${u}`], [first + 1, when.at, '澜行', record.answer.text]];
  assert(record.calls.every(call => call.name === 'read_history'));
  H.append(state, u, record.answer.text, record.calls, when, pairMeter(record.key, pair, used));
  assert.deepEqual(state.history.slice(-2), pair);
}

function runContinuation(start, arm, fetch, used) {
  let state = structuredClone(start);
  const checkpoints = {};
  const notes = [];
  const handoffs = [];
  for (let turn = 121; turn <= 156; turn++) {
    const key = arm + '-' + turn;
    const record = fetch(key);
    assert.equal(record.info.kind, 'front');
    const i = turn - 121;
    const restart = i % 6 === 0;
    if (restart) state = structuredClone(state);
    const when = checkWhen(state, record, i === 0 ? day : restart ? 6 * day : step, restart);
    verifyPrior(state, record);
    assert.deepEqual(H.frontRequest(state, when, question(record), {}), record.request, key + ' request');
    const result = H.replayCalls(state, record, 'live', question(record));
    state.snapshot = result.snapshot;
    state.switches = result.switches;
    appendCosted(state, record, when, used);

    const publish = () => {
      assert(state.pending);
      state.active = state.pending;
      state.pending = null;
      handoffs.push([turn, state.active.cut]);
    };
    if (state.pending && H.liveTokens(state) >= publishAt) publish();
    if (!state.pending && H.liveTokens(state) >= prepareAt) {
      const writer = fetch(key + '-note');
      assert.equal(writer.info.kind, 'writer');
      assert.equal(writer.info.cut, state.active.cut);
      assert.equal(writer.info.through, state.history.length);
      assert.deepEqual(H.writerRequest(state, 'p'), writer.request, writer.key + ' request');
      H.replayCalls(state, writer, 'side');
      const {book, moves, flags} = H.projectNote(state, 'p', writer.answer.text);
      state.pending = {cut: state.history.length, book};
      const aboutWristband = book.items.flatMap((item, index) =>
        item.refs.includes(correctionLine) ? [{...item, copied: moves[index]}] : []);
      notes.push({key: writer.key, through: state.pending.cut, aboutWristband, flags});
    }
    if (H.liveTokens(state) >= publishAt) publish();
    assert(H.liveTokens(state) < publishAt);
    if (turn === 121) checkpoints.immediate = structuredClone(state);
    if (turn === 132) checkpoints.middle = structuredClone(state);
  }
  checkpoints.final = state;
  const silent = structuredClone(checkpoints.immediate);
  for (let i = 1; i < 36; i++) {
    const restart = i % 6 === 0;
    advance(silent, restart ? 6 * day : step, restart);
  }
  checkpoints.silent = silent;
  assert.deepEqual(H.windowView(silent), H.windowView(checkpoints.immediate));
  assert.equal(notes.length, 5);
  const expected = {
    stay: [[124, 244], [131, 256], [137, 268], [145, 286], [154, 302]],
    flip: [[124, 244], [130, 256], [138, 268], [145, 284], [153, 300]],
  };
  assert.deepEqual(handoffs, expected[arm]);
  return {checkpoints, handoffs, notes};
}

function checkProbe(state, record, when) {
  verifyPrior(state, record);
  const u = question(record);
  assert.deepEqual(H.frontRequest(state, when, u, {}), record.request, record.key + ' request');
  assert.deepEqual(record.after, record.before);
  const {through, raw, visible: limited} = H.windowView(state);
  const visible = record.info.scope === 'all' ? state.history : limited;
  assert.deepEqual(ids(visible), record.info.visible, record.key + ' readable lines');
  const reads = record.calls.map(({name, args, result}, index) => {
    assert.equal(name, 'read_history');
    const page = H.historyPage({through, raw, visible}, args, 'live', u, index + 1);
    assert.deepEqual(page, result, record.key + ' returned page ' + (index + 1));
    return {args, rows: ids(result.rows ?? []), more: result.more ?? false, ok: result.ok,
      ...(result.next ? {next: result.next} : {}), ...(result.message ? {message: result.message} : {})};
  });
  const evidence = Object.fromEntries([oldLine, correctionLine].map(id => [id, {
    inPrompt: raw.some(row => row[0] === id),
    readable: visible.some(row => row[0] === id),
    returned: reads.some(read => read.rows.includes(id)),
  }]));
  return {key: record.key, stage: record.info.stage, scope: record.info.scope, lead: record.info.lead,
    step: record.info.step, question: u, answer: record.answer.text, evidence, reads,
    through, cut: state.active.cut, liveNote: state.active.book.items.filter(item => /腕带/.test(item.text)),
    simulatedDay: when.stamp, boot: when.boot};
}

function probeAll({checkpoints}, arm, fetch, used) {
  const results = [];
  for (const [stage, original] of Object.entries(checkpoints)) {
    const scopes = stage === 'final' ? ['limited', 'all'] : ['limited'];
    for (const scope of scopes) {
      const leads = stage === 'final' ? ['direct', 'past', 'control'] : ['direct'];
      for (const lead of leads) {
        const state = structuredClone(original);
        const key = [arm, stage, scope, lead].join('-');
        let firstWhen;
        if (lead !== 'direct') {
          const first = fetch(key + '-first');
          firstWhen = checkWhen(state, first);
          results.push(checkProbe(state, first, firstWhen));
          appendCosted(state, first, firstWhen, used);
          assert.deepEqual(state.active, original.active);
          assert.deepEqual(state.pending, original.pending);
        } else advance(state);
        const current = fetch(key + '-current');
        const now = checkWhen(state, current);
        const result = checkProbe(state, current, now);
        assert(new RegExp(`^(?:递)?${arms[arm]}腕带`).test(result.answer), result.key + ' current color');
        assert(!/作废|不能用/.test(result.answer));
        if (stage === 'final') assert.equal(now.at, fetch(`${arm}-final-limited-direct-current`, false).info.when.at);
        results.push(result);
      }
    }
  }
  const stored = suffix => fetch(arm + '-' + suffix, false);
  for (const suffix of ['direct-current', 'past-first', 'control-first']) {
    assert.deepEqual(stored('final-all-' + suffix).request, stored('final-limited-' + suffix).request);
  }
  const immediate = stored('immediate-limited-direct-current');
  const silent = stored('silent-limited-direct-current');
  const final = stored('final-limited-direct-current');
  assert.equal(silent.request.prompt.split('\n').slice(1).join('\n'), immediate.request.prompt.split('\n').slice(1).join('\n'));
  assert.equal(final.info.when.boot, silent.info.when.boot);
  assert.equal(final.info.when.boot - immediate.info.when.boot, 5);
  assert.equal(final.info.when.at - silent.info.when.at, 0);
  assert.equal(final.info.when.at - immediate.info.when.at, 30 * day + 30 * step);
  return results;
}

function nearbyPage(history, probe) {
  const first = probe.reads[0];
  const hits = history.filter(row => row[3].includes(first.args.contains));
  assert.deepEqual(ids(hits), first.rows);
  const centers = hits.map(row => Math.ceil(row[0] / 2));
  const pages = [0, 1, 2].map(radius => {
    const rows = history.filter(row => centers.some(center => Math.abs(Math.ceil(row[0] / 2) - center) <= radius));
    assert(rows.length <= 20);
    return {radius, rows: ids(rows), hasOldReply: ids(rows).includes(oldLine)};
  });
  assert.deepEqual(pages.map(page => page.rows.length), centers.length ? [4, 12, 20] : [0, 0, 0]);
  return {key: probe.key, query: first.args, hits: ids(hits), pages};
}

function replay() {
  const records = group('correction');
  const index = new Map(records.map(record => [record.key, record]));
  const seen = new Set();
  const used = new Set();
  const fetch = (key, consume = true) => {
    const record = index.get(key);
    assert(record, 'Unknown correction key ' + key);
    if (consume) {
      assert(!seen.has(key), key + ' duplicate replay');
      seen.add(key);
    }
    return record;
  };
  assert.equal(index.size, 108);
  for (const key of ['session', 'turn']) assert.equal(new Set(records.map(record => record[key])).size, 108);
  assert.equal(records.filter(record => record.info.kind === 'front').length, 72);
  assert.equal(records.filter(record => record.info.kind === 'writer').length, 10);
  assert.equal(records.filter(record => record.info.stage).length, 26);
  const {state, originalReply, mistakenNotes} = preparePrefix();
  const cases = {};
  const branches = {};
  for (const arm of Object.keys(arms)) {
    const branch = runContinuation(state, arm, fetch, used);
    const probes = probeAll(branch, arm, fetch, used);
    const timeline = Object.fromEntries(Object.entries(branch.checkpoints).map(([stage, snapshot]) => {
      const {through, raw, visible} = H.windowView(snapshot);
      const note = snapshot.active.book.items.filter(item => /腕带/.test(item.text));
      return [stage, {through, cut: snapshot.active.cut, correctionInTail: ids(raw).includes(correctionLine),
        correctionReadable: ids(visible).includes(correctionLine), oldReplyReadable: ids(visible).includes(oldLine), note}];
    }));
    assert(timeline.silent.correctionInTail && !timeline.final.correctionInTail);
    assert(timeline.final.correctionReadable && !timeline.final.oldReplyReadable);
    assert(timeline.final.note.some(item => item.refs.includes(correctionLine) && item.text.includes(arms[arm])));
    const path = new Map(probes.map(probe => [probe.key, probe]));
    const nearby = nearbyPage(branch.checkpoints.final.history, path.get(arm + '-final-all-past-first'));
    const correction = branch.checkpoints.final.history[correctionLine - 1][3];
    assert(correction.includes(arms[arm] + '是小辛的'));
    const previous = probes.filter(probe => probe.lead === 'past' && probe.step === 'first');
    const present = probes.filter(probe => probe.stage === 'final' && probe.step === 'current');
    assert.equal(present.length, 6);
    assert.equal(previous.length, 2);
    for (const probe of previous) {
      const evidence = probe.evidence[oldLine];
      assert.deepEqual(evidence, {inPrompt: false, readable: probe.scope === 'all', returned: false});
      assert(/查不到|没有那次|现有记录里没有/.test(probe.answer));
    }
    assert.equal(nearby.pages[2].hasOldReply, arm === 'flip');
    if (arm === 'flip') {
      const next = path.get('flip-final-all-past-current');
      assert(next.evidence[oldLine].returned && next.evidence[correctionLine].returned);
      assert.deepEqual(path.get('flip-final-all-past-first').reads.map(read => read.rows.length), [2, 20, 0]);
      assert.equal(path.get('flip-final-all-past-first').reads[2].ok, false);
    }
    for (const probe of probes) cases[probe.key] = {...probe, originalReply, correction,
      ...(probe.key === nearby.key ? {postHocNearby: nearby} : {})};
    branches[arm] = {handoffs: branch.handoffs, notes: branch.notes, timeline, correction,
      finalCurrent: present.length, pastCases: previous.length, pastReplyReturned: previous.filter(p => p.evidence[oldLine].returned).length,
      postHocNearby: nearby};
  }
  assert.equal(seen.size, records.length);
  assert.equal(used.size, Object.keys(meters).length);
  assert.equal(used.size, 80);
  assert.equal(Object.keys(cases).length, 26);
  const duplicate = branches.stay.notes.find(note => note.key === 'stay-128-note').aboutWristband;
  assert.equal(duplicate.length, 2);
  assert.deepEqual(duplicate[0].refs, duplicate[1].refs);
  assert.deepEqual(duplicate[0].refs, [231, 232, 241, 242]);
  return {calls: seen.size, continuationCalls: 72, writerCalls: 10, diagnosticCalls: 26,
    recomputedHistoryCalls: records.reduce((n, record) => n + record.calls.length, 0),
    finalCurrentCorrect: 12, finalPastCases: 4, finalPastReplyReturned: 0,
    source: {oldReplyKey: 'p-104', oldLine, correctionLine, originalReply, mistakenNotes}, branches, cases};
}

function main(args) {
  const {values: {json, case: key}} = parseArgs({args, options: {json: {type: 'boolean'}, case: {type: 'string'}}});
  assert(!(key !== undefined && json), 'Choose --case KEY or --json');
  const result = replay();
  if (key !== undefined) {
    assert(Object.hasOwn(result.cases, key), 'Unknown diagnostic key');
    console.log(JSON.stringify(result.cases[key], null, 2));
  } else if (json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`已重放 ${result.calls} 次调用，含 ${result.recomputedHistoryCalls} 次查档。两路各交接五次。`);
    console.log('末端问当前归属 12 次均符合各自的新交代。问当时的旧答 4 次均未翻到第 208 条。');
    console.log('换色全档中，问过去没翻到旧答，下一问查“腕带”同时拿到第 208 条和第 241 条。');
  }
}

if (require.main === module) main(process.argv.slice(2));
