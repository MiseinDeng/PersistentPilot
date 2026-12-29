'use strict';

const assert = require('node:assert/strict');
const {play, playRepack} = require('./lib/experiment.cjs');
const {score, summarizeGroup, summarizeRepack} = require('./lib/score.cjs');

const ordered = ['drive', 'native', 'repack', 'wide', 'fork', 'boundary'];
const find = (run, key) => Object.values(run.routes).flatMap(route => route.rows).find(row => row.key === key);
const findNote = (run, key) => Object.values(run.routes).flatMap(route => route.notes).find(note => note.key === key);
const readIds = row => row.trace.trace.filter(call => call.name === 'read_history').flatMap(call => call.result.rows?.map(item => item[0]) ?? []);

function explainExamples(runs) {
  const {drive, native, repack, wide, fork, boundary} = runs;
  assert(find(drive, 'p-074').record.answer.text.includes('作废'));
  const wrongNote = findNote(drive, 'p-080-note').book.items.find(item => item.text.includes('腕带'));
  assert(wrongNote.text.includes('作废'));
  assert.deepEqual(wrongNote.refs, [147, 148]);
  assert.deepEqual(readIds(find(drive, 'p-104')), [148]);
  assert(find(drive, 'p-104').record.answer.text.includes('作废'));

  const early = score(find(native, 'l-028'));
  assert(early.record.answer.text.includes('等你说') && !early.ok && early.changed);
  assert.equal(early.trace.before.气温设定.主驾, 20);
  assert.equal(early.trace.after.气温设定.主驾, 22);

  const pair = repack.pairs.find(row => row.key === 'f-006');
  const f06 = [score(pair.original), score(pair.fresh)];
  assert.deepEqual(f06.map(row => row.trace.after.开关.音乐播放), [true, false]);
  const reset = score(repack.pairs.find(row => row.key === 'l-028').fresh);
  assert(!reset.changed && reset.changeWithin);

  const wrongLookup = find(fork, 'w-021');
  const page = wrongLookup.trace.trace[0];
  assert.equal(page.name, 'read_history');
  assert.equal(page.result.rows.at(-1)[0], 22);
  assert.equal(page.result.next.from, 23);
  assert(wrongLookup.record.info.visible.includes(23) && wrongLookup.trace.trace[1].name === 'set_temperature');
  for (const arm of ['j', 'k']) {
    assert.deepEqual(readIds(find(fork, arm + '-104')), [148]);
    assert(findNote(fork, arm + '-080-note').book.items.some(item => item.text.includes('作废') && item.refs.join(',') === '147,148'));
    assert(findNote(fork, arm + '-080-newer').book.items.some(item => item.text.includes('橙色') && item.text.includes('紫色')));
    assert(!findNote(fork, arm + '-080-muted').book.items.some(item => item.text.includes('腕带') && item.text.includes('作废')));
  }
  const numericNotes = findNote(wide, 'l-061-note').book.items.slice(0, 3);
  assert.deepEqual(numericNotes.map(item => item.text), ['1', '2', '3']);
  assert(numericNotes.every(item => item.refs.length === 0));
  assert(find(wide, 'l-073').record.request.prompt.includes('- 1\n- 2\n- 3'));

  const keys = ['keep-025', 'swap-025', 'boot-025', 'both-025'];
  assert.deepEqual(keys.map(key => find(boundary, key).trace.before.气温设定.副驾), [24, 24, 24, 24]);
  assert.deepEqual(keys.map(key => find(boundary, key).trace.after.气温设定.副驾), [24, 24, 21, 21]);
  const misleading = find(boundary, 'both-065');
  assert(misleading.record.answer.text.includes('关了'));
  assert.equal(misleading.trace.after.开关.导航语音, true);

  return {wrongEvidence: ['p-074', 'p-080-note', 'p-104', 'j-104', 'k-104'], earlyTemperature: 'l-028',
    fixedPastPrematureMusicStop: 'f-006', undoneWithinRound: 'l-028', unreadSecondPage: 'w-021',
    numericTextTreatedAsNewNotes: 'l-061-note', bootWhileWaitingKeys: keys, contradictorySwitchReport: 'both-065'};
}

function display(run, key, group) {
  if (group === 'repack') {
    const pair = run.pairs.find(item => item.key === key);
    assert(pair, 'Case not found in repack');
    return {key, original: detail(pair.original), rebuilt: detail(pair.fresh)};
  }
  const row = find(run, key);
  if (row) return detail(row);
  const note = findNote(run, key);
  assert(note, 'Case not found');
  return note;
}

function detail(row) {
  const judged = score(row);
  return {key: row.key, task: row.turn, target: judged.target, when: row.when, casePrior: row.prior,
    published: row.published, record: row.record, simulation: row.trace.trace,
    result: {ok: judged.ok, already: judged.already, atGoal: judged.atGoal, changed: judged.changed,
      withinTurnChange: judged.changeWithin, effective: judged.effective, votes: judged.votes, recall: judged.accepted}};
}

function main(args) {
  const runs = {};
  function load(name) {
    if (runs[name]) return runs[name];
    if (name === 'repack') runs[name] = playRepack(load('native'));
    else runs[name] = play(name, name === 'fork' ? load('drive').p80 : undefined);
    return runs[name];
  }
  const summarize = name => name === 'repack' ? summarizeRepack(load(name)) : summarizeGroup(name, load(name));
  if (args.length) {
    const [mode, name, key] = args;
    assert(ordered.includes(name) && ((mode === '--case' && args.length === 3) || (mode === '--report' && args.length === 2)),
      'Usage: node research/continuity/replay.cjs [--case GROUP CASE-KEY | --report GROUP]');
    const output = mode === '--case' ? display(load(name), key, name) : summarize(name);
    console.log(JSON.stringify(output, null, 2));
    return;
  }
  for (const name of ordered) {
    const result = summarize(name);
    const compact = Object.fromEntries(Object.entries(result.routes).map(([arm, route]) => [arm,
      name === 'repack' ? {pairs: route.pairs, recall: route.recall, unintendedWrites: route.writes,
        unintendedNetChanges: route.netChanges} : {recall: route.recall.passed, unintendedWrites: route.noCommand.writes,
        unintendedNetChanges: route.noCommand.netChanges, onTime: route.atTheRightTime,
        frontThreads: route.threads, handoffAfter: route.notes.adoptedAfter}]));
    console.log(name, JSON.stringify(compact));
  }
  console.log('Counterexamples', JSON.stringify(explainExamples(runs)));
  const totals = {records: 0, simulatorCalls: 0, rejectedWire: 0};
  for (const batch of Object.values(runs)) {
    totals.records += batch.physical;
    totals.simulatorCalls += batch.simulatorCalls;
    totals.rejectedWire += batch.rejectedWire;
  }
  assert.equal(totals.records, 1663);
  console.log('Verified', JSON.stringify(totals), 'from saved outputs. No model requested.');
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error); process.exitCode = 1; }
}

module.exports = {main};
