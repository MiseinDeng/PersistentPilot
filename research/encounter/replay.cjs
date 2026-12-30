'use strict';
// Rebuild the exact prompts, ranked pages and blind reviews without invoking a model.
const assert = require('node:assert/strict');
const {load, catalogue, hash, serialize, clocks} = require('./roads.cjs');
const {terms} = require('../shared/rank.cjs');
const {trial} = require('./history.cjs');
const {supply} = require('./later.cjs');
const {request, parse, interpret} = require('./evening.cjs');
const {route} = require('./choices.cjs');
const {held, previous, fresh} = require('./entries.cjs');
const {evaluate} = require('./evidence.cjs');

function decode(history, mixed) {
  const {model, effort, answers} = load('selections');
  assert.deepEqual([model, effort, answers.length], ['gpt-6-luna', 'low', 93]);
  const strict = [], extra = [], jobs = [];
  const cost = {model, effort, calls: 0, input: 0, output: 0};
  for (let day = 2; day <= 32; day++) {
    for (const t of mixed) {
      const key = t.driver + '-' + String(day).padStart(2, '0');
      const event = history.find(h => h.key === t.key).events[day - 1];
      const req = request(t.rows, event);
      const answer = answers[cost.calls++];
      assert.equal(answer.key, key);
      assert.equal(answer.requestHash, hash(req), 'Reconstructed input changed for ' + key);
      const before = {key, ...parse(answer.text, req)};
      const after = {key, ...interpret(answer.text, req), was: before.status};
      if (before.status !== 'invalid') assert.deepEqual(before.pair, after.pair);
      strict.push(before);
      extra.push(after);
      jobs.push({key, request: req, reply: answer.text, strict: before, alternate: after});
      for (const k of ['input', 'output']) {
        assert.ok(Number.isSafeInteger(answer[k]) && answer[k] > 0);
        cost[k] += answer[k];
      }
    }
  }
  assert.deepEqual([cost.calls, cost.input, cost.output], [93, 55235, 2732]);
  return {strict, extra, jobs, cost};
}

function run() {
  const expected = load('expected');
  const {history, result, pages} = trial();
  assert.equal(result.historyHash, expected.history);
  assert.deepEqual(result.pages, expected.workPages);
  assert.equal(hash(result.evaluation), expected.exposures);
  const mixed = catalogue().filter(x => x.name === 'mixed');
  const later = supply(history);
  assert.equal(hash(later.info.cases), expected.controls);
  assert.equal(later.info.lines, expected.pairs);

  const selections = decode(history, mixed);
  const strict = route(selections.strict, history, later.info);
  const alternate = route(selections.extra, history, later.info);
  assert.equal(hash(strict.data.cases), expected.strict);
  assert.equal(hash(strict.data.sets), expected.strictDays);
  assert.equal(hash(selections.extra), expected.alternatePairs);
  const chosen = alternate.data.cases.map(c => ({id: c.id, pair: c.targets, page: c.pages.chosen}));
  assert.equal(hash(chosen), expected.alternate);

  const original = previous(true), edited = previous(false), next = held();
  assert.equal(hash(original.data.cases), expected.early);
  assert.equal(hash(edited.data.cases), expected.edited);
  assert.equal(hash(next.data.cases), expected.fresh);
  const ratings = evaluate(next.data);
  assert.equal(hash(ratings.records), expected.reviews);
  for (const [key, sheet] of Object.entries(ratings.sheets)) {
    assert.equal(hash(sheet), expected.sheets[key], 'Blind sheet ' + key);
  }

  const archive = [...catalogue(), ...fresh()];
  assert.deepEqual(archive.map(t => t.key), Object.keys(clocks));
  const allPages = [pages, later.pages, strict.pages, alternate.pages, original.pages,
    edited.pages, next.pages].flat();
  return {result, archive, allPages, selections, later: later.info, strict: strict.data,
    alternate: alternate.data, original: original.data, edited: edited.data, next: next.data, ratings};
}

const mapValues = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
function summary(r) {
  const {result, selections, later, strict, alternate, original, edited, next, ratings} = r;
  const counts = items => mapValues(items, x => x.ok.length);
  const links = items => mapValues(items, x => ({saved: x.n, linked: x.kept.length, delivered: x.ok.length}));
  const tally = (items, keys, field) => Object.fromEntries(keys.map(k => [k, items.filter(x => x[field] === k).length]));
  const mixed = r.archive.filter(x => x.name === 'mixed');
  const overlap = mixed.flatMap(t => t.targets.filter(({ids}) => {
    const [a,b] = ids.map(n => terms(t.rows[n-1].slice(2).join('\n')));
    return a.some(word => b.includes(word));
  }));
  return {
    mixed: {trips: result.conditions.mixed.drives, gap: result.conditions.mixed.gaps,
      turns: mixed.reduce((n,t) => n + t.rows.length, 0), overlappingPairs: overlap.length,
      overlappingWholeTrips: result.conditions.mixed.overlap.length},
    exposureAt256: mapValues(result.conditions, c => mapValues(c.summary, x => x[256].n)),
    deliveredOutOf24: counts(later.result),
    model: selections.cost,
    strict: {responses: tally(selections.strict, ['empty','invalid','linked'], 'status'), routes: links(strict.summary)},
    postHoc: {responses: tally(selections.extra, ['original','nested','withTrip','rejected'], 'reason'),
      routes: links(alternate.summary)},
    visibleRoots: {original: counts(original.counts), edited: counts(edited.counts),
      fresh: counts(next.counts), screen: next.screen},
    evidence: {pages: ratings.n, split: ratings.split, sufficientForBothReviewers: counts(ratings.summary)}
  };
}

function inspect(r, id) {
  const older = r.later.cases.find(c => c.id === id);
  const item = older || r.next.cases.find(c => c.id === id);
  assert.ok(item, 'Use lan1–8, qiu1–8, yu1–8, fan1–8, jin1–8 or mu1–8.');
  const t = r.archive.find(v => v.key === item.driver + (older ? '/mixed' : '/natural'));
  const ids = older ? older.targets : item.pair;
  const records = ns => ns.map(n => t.rows[n - 1]);
  const view = p => ({both: p.both, tokens: p.tokens, ids: p.ids, linked: p.linked});
  const info = {id, question: item.query, marked: records(ids), firstPage: records(item.pages.first?.ids || item.first.ids)};
  if (!older) {
    const cases = r.ratings.records.filter(a => a.id === id);
    return {...info, delivery: mapValues(item.pages, view), reviews: cases.map(c => ({
      methods: c.methods, sourceIds: c.ids,
      ballot: r.ratings.sheets[c.readers[0]].items.find(x => x.key === c.key), votes: c.all
    }))};
  }
  const day = t.rows[ids[1] - 1][1];
  const job = r.selections.jobs.find(x => x.key === item.driver + '-' + String(day).padStart(2, '0'));
  const byCase = group => mapValues(group.cases.find(c => c.id === id).pages, view);
  return {...info, whenSecondTurnArrived: {input: JSON.parse(job.request.prompt),
    reply: job.reply, strict: job.strict, postHoc: job.alternate}, controls: mapValues(item.pages, view),
    strict: byCase(r.strict), postHoc: byCase(r.alternate),
    visibleRoots: byCase(r.edited).visible, originalQuestion: r.original.cases.find(x => x.id === id).query};
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const usage = 'Use no arguments, --case ID, --request KEY, --json, --exposures or --recount.';
  const [mode, value] = args;
  assert.ok(!args.length || (args.length === 1 && ['--json','--exposures','--recount'].includes(mode)) ||
    (args.length === 2 && ['--case','--request'].includes(mode)), usage);
  const r = run();
  let out;
  if (mode === '--recount') {
    out = {rows: Object.fromEntries(r.archive.map(t => [t.key, serialize(t)])), pages: r.allPages};
  } else if (mode === '--request') {
    out = r.selections.jobs.find(x => x.key === value);
    assert.ok(out, 'Use a driver and two-digit trip number, e.g. lan-02.');
  } else if (mode === '--case') out = inspect(r, value);
  else if (mode === '--exposures') out = r.result;
  else out = summary(r);
  if (mode || !process.stdout.isTTY) {
    console.log(JSON.stringify(out, null, mode === '--recount' ? 0 : 2));
  } else {
    console.log('停车时找回第一处旧话的题数，每行共 24 题，旧话预算 256 token');
    console.table(out.exposureAt256);
    console.log('问起时两处原话都在的题数，每项共 24 题', out.deliveredOutOf24);
    console.log('原格式', out.strict.responses, '后台用量', out.model);
    console.table(out.strict.routes);
    console.log('事后兼容格式', out.postHoc.responses);
    console.table(out.postHoc.routes);
    console.log('换三位虚构主驾', out.visibleRoots.fresh, out.visibleRoots.screen);
    console.log('复核材料够不够', out.evidence);
  }
}
module.exports = {decode, run, summary, inspect};
