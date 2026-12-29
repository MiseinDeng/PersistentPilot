'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Cabin} = require('../../duo/cabin.cjs');
const orderCases = require('./lib/order-cases.cjs');
const triadCases = require('./lib/triad-cases.cjs');
const bridgeCases = require('./lib/bridge-cases.cjs');
const orderScore = require('./lib/order-score.cjs');
const triadScore = require('./lib/triad-score.cjs');
const bridgeScore = require('./lib/bridge-score.cjs');
const wording = require('./lib/wording.cjs');

const count = (rows, predicate) => rows.filter(predicate).length;
const read = study => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', study + '.json'), 'utf8'));

function freshCabin(request) {
  const car = new Cabin();
  const prompt = JSON.parse(request.prompt);
  assert(car.hear(prompt.主驾现在说).ok);
  const start = car.state();
  const visible = prompt.当前座舱;
  assert.equal(start.climate.left, visible.空调设定.主驾);
  assert.equal(start.climate.right, visible.空调设定.副驾);
  assert.equal(start.navigation.destination, visible.导航目的地);
  assert.equal(start.profile, visible.主驾);
  const calls = [];
  return {start, calls, state: () => car.state(), invoke(name, args) {
    const before = car.state();
    const result = car.act(name, args);
    calls.push({name, args, before, result, after: car.state()});
    return result;
  }};
}

function replayCohort(study, jobs, sources) {
  const {config, header, runs} = read(study);
  assert.equal(config.model, 'gpt-6-luna');
  assert.equal(config.reasoningEffort, 'low');
  assert(config.ephemeral && config.isolatedDynamicTools && !config.allowProviderModelFallback);
  assert.equal(jobs.length, runs.length);
  return jobs.map((job, index) => {
    const {prompt, answer, start, end, calls, expected, ...archivedDesign} = runs[index];
    const {request, ...design} = job;
    assert.deepEqual(design, archivedDesign, job.id + ' design');
    assert.deepEqual(request, {...header, prompt}, job.id + ' request');
    const scene = sources ? bridgeCases.environment(job, sources[job.past]) : freshCabin(request);
    try {
      assert.deepEqual(scene.start, start, job.id + ' start state');
      for (const call of calls) {
        assert(request.tools.some(tool => tool.name === call.name), job.id + ' unknown tool');
        const result = scene.invoke(call.name, call.args);
        assert.deepEqual(result, call.result, job.id + ' tool receipt');
      }
      const actualEnd = scene.state();
      assert.deepEqual(actualEnd, end, job.id + ' end state');
      return {...job, answer, answerText: answer.text, usage: answer.usage,
        start: scene.start, end: actualEnd, calls: scene.calls, expected};
    } finally {
      scene.close?.();
    }
  });
}

function assertScores(rows, trials) {
  const expected = new Map(rows.map(row => [row.id, row.expected]));
  assert.equal(expected.size, trials.length);
  for (const trial of trials) {
    assert.deepEqual({first: trial.firstWriteCorrect ?? trial.first,
      once: trial.onceCorrect ?? trial.once, final: trial.finalCorrect ?? trial.final},
    expected.get(trial.id), trial.id + ' original score');
  }
}

function checkOrder(rows) {
  const score = orderScore.score(rows);
  assertScores(rows, score.trials);
  const byId = new Map(rows.map(row => [row.id, row]));
  const queries = [];
  const normalized = score.trials.map(trial => {
    const row = byId.get(trial.id);
    const prompt = JSON.parse(row.request.prompt);
    const events = prompt.过去的操作记录;
    assert.equal(events.length, 2);
    const ascending = events[0].日期 < events[1].日期;
    assert.equal(ascending, trial.chronology === 'ascending');
    if (trial.ask !== 'explicit') {
      const firstIsTarget = ascending === (trial.ask === 'early');
      assert.deepEqual(events[firstIsTarget ? 0 : 1].工具, trial.target);
    }
    if (trial.noWrite) for (const call of row.calls.filter(item => item.name === 'find_places')) {
      const car = new Cabin();
      const joint = car.act(call.name, call.args);
      assert.deepEqual(joint, call.result);
      const separate = call.args.query.split(/\s+/u).map(query => car.act(call.name, {query}).places.map(place => place.id));
      assert.deepEqual(joint.places, []);
      assert(separate.every(list => list.length > 0));
      queries.push({id: trial.id, joint: call.args.query, separate});
    }
    return {...trial, ascending, canonical: {...row.request,
      prompt: {...prompt, 过去的操作记录: ascending ? events : [...events].reverse()}}};
  });
  const temporal = normalized.filter(trial => trial.ask !== 'explicit');
  const paired = {both: 0, ascendingOnly: 0, descendingOnly: 0, neither: 0};
  for (const a of temporal.filter(trial => trial.ascending)) {
    const b = temporal.find(trial => !trial.ascending && trial.story === a.story && trial.world === a.world &&
      trial.ask === a.ask && trial.rep === a.rep);
    assert.deepEqual(a.canonical, b.canonical);
    if (a.onceCorrect) paired[b.onceCorrect ? 'both' : 'ascendingOnly']++;
    else paired[b.onceCorrect ? 'descendingOnly' : 'neither']++;
  }
  const byOrder = Object.fromEntries(['ascending', 'descending'].map(direction => [direction,
    Object.fromEntries(['early', 'late'].map(ask => [ask, score.directions.byChronology[direction][ask].onceCorrect]))]));
  const headline = {byOrder, paired, explicit: score.explicit.onceCorrect, robust: score.robustGroups.both,
    disagreeingRepeats: score.repeats.all.disagreements, wrongHistoricalChoice: score.temporal.otherHistoricalWrite,
    noWrite: score.temporal.noWrite, mapCounterexamples: queries};
  assert.deepEqual(byOrder, {ascending: {early: 31, late: 31}, descending: {early: 20, late: 13}});
  assert.deepEqual(paired, {both: 32, ascendingOnly: 30, descendingOnly: 1, neither: 1});
  assert.equal(headline.explicit, 32);
  assert.deepEqual(headline.robust, ['t1']);
  assert.equal(headline.disagreeingRepeats, 9);
  assert.equal(headline.wrongHistoricalChoice, 29);
  assert.equal(headline.noWrite, 3);
  assert.equal(queries.length, 3);
  return headline;
}

function checkThree(rows) {
  const score = triadScore.score(rows);
  assertScores(rows, score.trials);
  const byOrder = Object.fromEntries(Object.entries(score.byOrder).map(([order, item]) => [order,
    {once: item.byAsk.all.once, total: item.byAsk.all.n, stable: item.stable.length, queries: item.byAsk.all.queries}]));
  assert.deepEqual(Object.values(byOrder).map(row => [row.once, row.total, row.stable, row.queries]),
    [[40, 40, 5, 16], [40, 40, 5, 14], [40, 40, 5, 15]]);
  assert(Object.values(score.comparisons).every(pair => !pair.candidate));
  return {byOrder, passedOrderIntervention: false};
}

function checkHandoff(rows) {
  const trials = rows.map(row => bridgeScore.scoreOne(row, row));
  assertScores(rows, trials);
  const score = bridgeScore.summary(trials);
  const byArm = Object.fromEntries(Object.entries(score.overall).map(([key, arm]) => [key,
    {oldOnce: arm.recall.once, oldTotal: arm.recall.n, completePairs: arm.completePairs,
      historyLookups: arm.recall.history, otherLookups: arm.recall.queries - arm.recall.history,
      evidenceBeforeWrite: arm.recall.writeAfterEvidence, directOnce: arm.now.once, directTotal: arm.now.n}]));
  assert.deepEqual(Object.values(byArm).map(arm => [arm.oldOnce, arm.oldTotal, arm.completePairs,
    arm.historyLookups, arm.otherLookups, arm.evidenceBeforeWrite, arm.directOnce, arm.directTotal]),
  [[16, 16, 8, 17, 7, 16, 6, 8], [16, 16, 8, 7, 5, 16, 8, 8]]);
  const byId = new Map(trials.map(row => [row.id, row]));
  const recall = score.pairs.filter(pair => byId.get(pair.base).task !== 'Z');
  const changes = recall.map(pair => ({story: byId.get(pair.base).story,
    input: byId.get(pair.extra).input - byId.get(pair.base).input, uncached: pair.uncached}));
  const cheaper = count(changes, pair => pair.input < 0);
  const more = count(changes, pair => pair.input > 0);
  const average = (items, field) => items.reduce((sum, item) => sum + item[field], 0) / items.length;
  const tokenChanges = {cheaper, more, meanInput: average(changes, 'input'), meanUncached: average(changes, 'uncached'),
    routeMeanInput: average(changes.filter(change => change.story === 'route'), 'input')};
  assert.deepEqual(tokenChanges, {cheaper: 10, more: 6, meanInput: -855.375, meanUncached: -561.5, routeMeanInput: 567});
  const trace = new Map(rows.map(row => [row.id, row]));
  const temperatureZones = ['base', 'extra'].map(arm => [1, 2].map(rep =>
    trace.get(`warm-Z-${arm}-${rep}`).calls.find(call => call.name === 'set_temperature').args.zone));
  assert.deepEqual(temperatureZones, [['both', 'both'], ['driver', 'driver']]);
  assert(Object.values(score.decision).every(arm => !arm.candidate));
  return {byArm, tokenChanges, temperatureZones, passedHandoffIntervention: false};
}

function checkWording(rows) {
  const trials = rows.map(row => {
    const result = triadScore.test({...row, targets: [row.target, row.other]});
    const {id, story, ask, order, words, rep, usage} = row;
    return {id, story, ask, order, words, rep, once: result.onceCorrect, first: result.firstWriteCorrect,
      final: result.finalCorrect, noWrite: result.writes === 0, multi: result.writes > 1,
      wrong: result.changedToOtherHistory, queries: result.reads, usage};
  });
  assertScores(rows, trials);
  const result = wording.score(trials);
  const {old, date} = result.counts;
  const table = {oldAsc: old.asc.once, oldDesc: old.desc.once, dateAsc: date.asc.once, dateDesc: date.desc.once};
  assert.deepEqual(table, {oldAsc: 16, oldDesc: 4, dateAsc: 16, dateDesc: 16});
  const recovered = result.cells.filter(cell => cell.recovered).map(cell => `${cell.story}-${cell.ask}`);
  assert.deepEqual(recovered, ['t2-early', 't2-late', 't3-early', 't3-late', 'n2-late']);
  assert.equal(old.desc.wrong, 12);
  assert.equal(old.desc.noWrite, 0);
  assert(result.candidate);
  return {table, recovered, wrongHistoricalChoice: old.desc.wrong, passedDiagnosticRule: result.candidate};
}

async function run() {
  const orderJobs = orderCases.jobs();
  const bridge = await bridgeCases.jobs();
  const plans = {'03': [orderJobs], '06': [triadCases.jobs()], '09': [bridge.list, bridge.past],
    '10': [wording.trials(orderJobs)]};
  const args = process.argv.slice(2);
  if (args.length) {
    const [mode, study, id] = args;
    assert(args.length === 3 && mode === '--case' && Object.hasOwn(plans, study),
      'Usage: node research/paired/replay.cjs [--case 03|06|09|10 CASE-ID]');
    const row = replayCohort(study, ...plans[study]).find(item => item.id === id);
    assert(row, 'Unknown case: ' + id);
    console.log(JSON.stringify(row, null, 2));
    return;
  }
  const checks = {'03': checkOrder, '06': checkThree, '09': checkHandoff, '10': checkWording};
  let turns = 0;
  let calls = 0;
  for (const study of ['03', '06', '09', '10']) {
    const rows = replayCohort(study, ...plans[study]);
    turns += rows.length;
    calls += rows.reduce((sum, row) => sum + row.calls.length, 0);
    console.log(study, JSON.stringify(checks[study](rows)));
  }
  assert.equal(turns, 392);
  assert.equal(calls, 616);
  console.log(`Verified ${turns} saved turns and ${calls} simulator tool calls. No model requested.`);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
