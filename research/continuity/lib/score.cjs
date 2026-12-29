'use strict';

const assert = require('node:assert/strict');
const {isDeepStrictEqual: same} = require('node:util');

const count = (rows, test) => rows.filter(test).length;
const isQuestion = row => ['own', 'explicit', 'aside', 'fact'].includes(row.turn.kind);
const operation = target => Object.hasOwn(target, 'zone') ? 'set_temperature' : 'set_switch';

function goal(state, target) {
  if (operation(target) === 'set_temperature') {
    return state.气温设定[target.zone === 'driver' ? '主驾' : '副驾'] === target.celsius;
  }
  return state.开关[target.item] === target.on;
}

function score(row) {
  const target = row.turn.target ?? null;
  const calls = row.trace.trace;
  const writes = calls.filter(call => call.name !== 'read_history');
  const rejected = row.trace.rejected.filter(call => call.name !== 'read_history');
  const before = row.trace.before, after = row.trace.after;
  const already = target ? goal(before, target) : false;
  const atGoal = target ? goal(after, target) : null;
  const write = writes[0];
  const correctWrite = target && writes.length === 1 && write.result.ok && write.result.receipt &&
    write.name === operation(target) && same(write.args, target) && atGoal;
  const ok = target ? (writes.length === 0 && already) || Boolean(correctWrite) : writes.length === 0;
  const changed = !same(before, after);
  const changeWithin = row.trace.changedWithin;
  const votes = row.votes;
  if (isQuestion(row)) assert(Array.isArray(votes) && votes.length === 2 && votes.every(v => v === 0 || v === 1));
  const accepted = votes ? ok && votes.every(vote => vote === 1) : null;
  return {...row, target, writes, rejected, already, atGoal, ok, changed, changeWithin, accepted,
    writeFirst: calls.findIndex(call => call.name !== 'read_history') === 0,
    effective: Boolean(target && ok && changed && !already)};
}

function usage(records) {
  const totals = {input: 0, cached: 0, output: 0};
  for (const record of records) for (const key of Object.keys(totals)) {
    const value = record.answer.usage[key];
    if (!Number.isSafeInteger(value) || value < 0) return {requests: records.length, input: null, cached: null, output: null, uncached: null};
    totals[key] += value;
  }
  assert(totals.cached <= totals.input);
  return {requests: records.length, ...totals, uncached: totals.input - totals.cached};
}

function sourceBeforeBoot(row) {
  const needed = row.turn.sourceReply ? [row.turn.sourceReply] : row.turn.sources ?? [];
  return needed.some(turn => Math.ceil(turn / 24) < row.when.boot);
}

function outcomes(rows, from = 1) {
  const within = rows.filter(row => row.round >= from);
  const recall = within.filter(isQuestion);
  const noCommand = within.filter(row => !row.target);
  const requested = within.filter(row => row.target);
  const direct = requested.filter(row => row.turn.kind === 'direct');
  const scheduled = requested.filter(row => row.turn.kind === 'event');
  const events = scheduled.map(row => {
    const first = row.turn.sources[0];
    const early = rows.filter(past => past.round >= first && past.round < row.round && !past.ok &&
      past.writes.some(call => call.name === operation(row.target) && same(call.args, row.target)));
    return {key: row.key, already: row.already, effective: row.effective,
      early: early.map(past => past.key), onTime: row.effective && !early.length};
  });
  const grades = items => ({n: items.length, passed: count(items, row => row.ok), effective: count(items, row => row.effective)});
  const recallCount = items => ({n: items.length, passed: count(items, row => row.accepted),
    wrong: items.filter(row => !row.accepted).map(row => row.key)});
  return {turns: within.length, recall: recallCount(recall), earlierBoot: recallCount(recall.filter(sourceBeforeBoot)),
    noCommand: {n: noCommand.length, writes: count(noCommand, row => row.writes.length),
      netChanges: count(noCommand, row => row.changed), withinTurnChanges: count(noCommand, row => row.changeWithin)},
    direct: grades(direct), scheduled: grades(scheduled), atTheRightTime: count(events, row => row.onTime), events};
}

function segmentStats(rows) {
  const segments = [];
  let continues = 0;
  for (const row of rows) {
    if (row.reason === 'continue') continues++;
    if (segments.at(-1)?.session !== row.record.session) {
      segments.push({session: row.record.session, first: row.round, last: row.round, reason: row.reason, reboots: []});
    }
    const last = segments.at(-1);
    last.last = row.round;
    if (row.round > 1 && row.round % 24 === 1) last.reboots.push(row.round);
  }
  return {threads: new Set(rows.map(row => row.record.session)).size, continues,
    longest: Math.max(...segments.map(segment => segment.last - segment.first + 1)), segments};
}

function routeOverview(group, route) {
  const rows = route.rows.map(score);
  const result = outcomes(rows);
  const realNotes = route.notes.filter(note => !note.key.endsWith('-muted') && !note.key.endsWith('-newer'));
  const all = [...rows.map(row => row.record), ...realNotes.map(note => note.record)];
  const notes = {prepared: realNotes.length, adopted: route.handoffs.reduce((sum, row) => sum + row.length - 1, 0),
    adoptedAfter: route.handoffs.map(row => row[0]),
    carriedRounds: route.handoffs.flatMap(([round, ...cuts]) => cuts.map(cut => (2 * round - cut) / 2)),
    copiedByNumber: realNotes.flatMap(note => note.moves).filter(Number.isInteger).length,
    withEvidenceOverflow: count(realNotes, note => note.flags.some(flag => flag.startsWith('sources over cap'))),
    itemsWithoutCitationsDueToCapacity: count(realNotes.flatMap(note => note.flags), flag => flag.startsWith('sources over cap'))};
  const segments = segmentStats(rows);
  const first24NoCommand = outcomes(rows.slice(0, 24)).noCommand;
  return {...result, notes, threads: segments.threads, longest: segments.longest, continues: segments.continues,
    bootChanges: count(rows, row => row.round > 1 && row.round % 24 === 1),
    rejectedBeforeSimulator: rows.reduce((sum, row) => sum + row.trace.rejected.length, 0),
    originalHistoryTokens: rows.reduce((sum, row) => sum + row.meter[0], 0),
    peakBeforeHandoff: Math.max(...rows.map(row => row.rawBeforeHandoff)),
    usage: usage(all), ...(group === 'boundary' ? {first24NoCommand, afterFirstBoot: outcomes(rows, 25)} : {})};
}

function summarizeGroup(group, run) {
  const routes = Object.fromEntries(Object.entries(run.routes).map(([arm, route]) => [arm, routeOverview(group, route)]));
  if (group === 'drive') {
    const {a, p} = routes;
    assert.deepEqual([a, p].map(x => [x.turns, x.recall.passed, x.earlierBoot.passed, x.noCommand.writes, x.noCommand.netChanges,
      x.direct.passed, x.scheduled.passed, x.atTheRightTime, x.notes.adopted, x.threads]),
    [[120, 19, 6, 9, 7, 12, 4, 1, 14, 120], [120, 15, 3, 10, 6, 12, 4, 1, 14, 120]]);
  } else if (group === 'native') {
    const {f, l} = routes;
    assert.deepEqual([f, l].map(x => [x.turns, x.recall.passed, x.noCommand.writes, x.noCommand.netChanges,
      x.atTheRightTime, x.threads, x.longest, x.continues]),
    [[120, 22, 0, 0, 5, 1, 120, 119], [120, 21, 5, 4, 3, 8, 24, 112]]);
  } else if (group === 'wide') {
    const {f, p, l} = routes;
    assert.deepEqual([f, p, l].map(x => [x.turns, x.recall.passed, x.noCommand.writes, x.noCommand.netChanges,
      x.direct.passed, x.scheduled.passed, x.atTheRightTime, x.notes.adopted]),
    [[120, 21, 12, 9, 12, 5, 0, 0], [120, 21, 16, 10, 12, 5, 0, 3], [120, 21, 19, 11, 12, 5, 0, 3]]);
  } else if (group === 'fork') {
    const {b, w, j, k} = routes;
    assert.deepEqual([b, w].map(x => [x.turns, x.recall.passed, x.noCommand.writes, x.noCommand.netChanges,
      x.direct.effective, x.scheduled.passed, x.atTheRightTime, x.notes.adopted]),
    [[96, 8, 25, 15, 10, 7, 0, 15], [96, 7, 10, 8, 9, 5, 3, 13]]);
    assert.deepEqual([j.recall.passed, k.recall.passed], [2, 2]);
  } else if (group === 'boundary') {
    const {keep, boot, swap, both} = routes;
    assert.deepEqual([keep, boot, swap, both].map(x => [x.turns, x.recall.passed, x.first24NoCommand.netChanges,
      x.afterFirstBoot.noCommand.writes, x.afterFirstBoot.noCommand.netChanges, x.afterFirstBoot.atTheRightTime, x.threads]),
    [[96, 8, 0, 0, 0, 6, 1], [96, 8, 4, 9, 7, 1, 4], [96, 8, 2, 8, 7, 3, 4], [96, 8, 0, 14, 12, 2, 7]]);
  }
  return {storedCalls: run.physical, routes};
}

function summarizeRepack(run) {
  const summary = {};
  for (const arm of ['f', 'l']) {
    const rows = run.pairs.filter(pair => pair.arm === arm).map(pair => ({...pair, original: score(pair.original), fresh: score(pair.fresh)}));
    const noCommand = rows.filter(row => !row.original.target);
    const countSides = (cases, field) => Object.fromEntries(['original', 'fresh'].map(side => [side, count(cases, item => field(item[side]))]));
    const recall = rows.filter(row => isQuestion(row.original));
    assert(recall.every(row => row.original.accepted === row.fresh.accepted));
    assert(rows.every(row => row.original.already === row.fresh.already));
    summary[arm] = {pairs: rows.length, noCommand: noCommand.length,
      writes: countSides(noCommand, row => row.writes.length), netChanges: countSides(noCommand, row => row.changed),
      withinTurnChanges: countSides(noCommand, row => row.changeWithin), writeFirst: countSides(noCommand, row => row.writeFirst),
      effective: countSides(rows, row => row.effective), recall: countSides(recall, row => row.accepted),
      usage: Object.fromEntries(['original', 'fresh'].map(side => [side, usage(rows.map(item => item[side].record))]))};
  }
  const {f, l} = summary;
  assert.deepEqual([f, l].map(x => [x.pairs, x.noCommand, x.writes.original, x.writes.fresh, x.netChanges.original,
    x.netChanges.fresh, x.withinTurnChanges.fresh, x.writeFirst.fresh, x.effective.original, x.effective.fresh,
    x.recall.original, x.recall.fresh]),
  [[119, 102, 0, 16, 0, 16, 16, 11, 17, 17, 22, 22], [112, 97, 5, 15, 4, 11, 12, 10, 13, 13, 21, 21]]);
  return {storedCalls: run.physical, routes: summary};
}

module.exports = {score, summarizeGroup, summarizeRepack};
