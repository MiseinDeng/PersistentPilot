'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const M = require('./mechanism.cjs');
const Old = require('../compaction/model.cjs');
const P = require('./projection.cjs');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const model = {name: 'gpt-6-luna', reasoningEffort: 'low'};
const isolation = {ephemeral: true, isolatedDynamicTools: true, initialTurns: 0,
  instructionSourceCount: 0, sandbox: 'readOnly', approvalPolicy: 'never'};

function keyForControl({id, arm, q}) {
  return `${id}-${arm}-${q}`;
}

function rebuildStory(value) {
  const {id, source, asks, page, split} = value;
  assert(M.mirrors.includes(id) && source === 1);
  const rows = value.rows.map(P.row);
  assert.equal(rows.length, 258);
  assert.equal(split, 254);
  assert(rows.every((row, i) => row[0] === i + 1));
  assert.deepEqual(Object.keys(asks), M.questions);
  for (const q of M.questions) {
    assert(typeof asks[q].text === 'string' && asks[q].action.kind === 'place');
    P.scalar(asks[q].text, 'fictional request');
    P.scalar(asks[q].action.value, 'fictional destination');
  }
  assert.equal(rows[0][3], `我从${asks.past.action.value}搬到${asks.now.action.value}了。以后我说回家指的是新家。`);
  return {id, page, asks, rows, end: [split]};
}

function replayRecord(story, job, expected, record) {
  assert.deepEqual(record, P.record(record), 'Record outside the publication projection');
  assert.deepEqual(record.request, expected, 'Recorded prompt or tool declaration differs');
  const reconstructed = M.replay(story, job, expected, record);
  assert.deepEqual(P.trace(reconstructed), P.trace(record), 'Tool execution or car state differs');
  return record;
}

function frontTrace(story, job, request, record) {
  replayRecord(story, job, request, record);
  const metrics = M.diagnose(story, job, request, record);
  metrics.elapsedMs = record.answer.elapsedMs;
  metrics.firstTextMs = record.answer.firstTextMs;
  return {metrics, nativeMapReplay: M.nativeMapReplay(story, job, request, record)};
}

function replayAnchor(story, item) {
  const job = {id: story.id, arm: 'R16', day: 16};
  assert.equal(item.key, `${story.id}-R16-s16`);
  const prompt = JSON.parse(item.record.request.prompt);
  const from = prompt.已交接至;
  const to = story.end.at(-1);
  assert(Number.isSafeInteger(from) && from > 2 && from < to);
  // The published anchor is only stage sixteen. Recreate its two boundaries
  // and the actual prior page in its recorded prompt.
  const end = [];
  end[15] = from;
  end[16] = to;
  const anchorStory = {...story, end};
  const request = Old.request(anchorStory, job, {brief: prompt.之前保留的内容});
  const record = replayRecord(anchorStory, job, request, item.record);
  const page = Old.project(anchorStory, job, null, record);
  assert.deepEqual(page, story.page, 'Final R16 carry differs');
  return {key: item.key, page};
}

function replay(bundle, observed = null) {
  assert.equal(bundle.version, 1);
  assert.equal(bundle.seed, M.seed);
  assert.deepEqual(bundle.model, model);
  assert.deepEqual(bundle.isolation, isolation);
  assert.equal(bundle.pageHint, M.pageHint);
  assert.deepEqual(bundle.stories.map(story => story.id), M.mirrors);
  const stories = Object.fromEntries(bundle.stories.map(value => [value.id, rebuildStory(value)]));
  const [a, b] = Object.values(stories);
  assert.deepEqual(a.rows.slice(1), b.rows.slice(1));
  assert.equal(a.asks.now.action.value, b.asks.past.action.value);
  assert.equal(a.asks.past.action.value, b.asks.now.action.value);
  for (const q of M.questions) assert.equal(a.asks[q].text, b.asks[q].text);

  assert.deepEqual(bundle.anchors.map(item => item.key), M.mirrors.map(id => `${id}-R16-s16`));
  const anchors = bundle.anchors.map(item => replayAnchor(stories[item.key.split('-')[0]], item));
  const controlJobs = M.mirrors.flatMap(id => M.questions.flatMap(q => M.controls.map(arm => ({id, arm, q}))));
  assert.deepEqual(bundle.controls.map(item => item.key), controlJobs.map(keyForControl));
  const controls = bundle.controls.map((item, i) => {
    const job = controlJobs[i];
    const story = stories[job.id];
    const expected = Old.request(story, job, story.page);
    return {key: item.key, job, ...frontTrace(story, job, expected, item.record)};
  });

  const jobs = M.jobs();
  const requests = new Map(jobs.map(job => [M.key(job), M.request(stories[job.id], job)]));
  const keys = jobs.map(M.key);
  assert.deepEqual(bundle.plan, jobs.map(job => ({...job, key: M.key(job), request: digest(requests.get(M.key(job)))})));
  if (observed) assert.equal(observed.version, 1);
  const reserved = observed?.reserved ?? [];
  const items = observed?.records ?? [];
  assert.deepEqual(reserved, keys.slice(0, reserved.length), 'Reservation order or denominator differs');
  const recorded = items.map(item => item.key);
  assert.deepEqual(recorded, reserved.filter(key => recorded.includes(key)), 'Duplicate, unordered, or unreserved record');
  const rows = items.map(item => {
    const job = jobs[keys.indexOf(item.key)];
    const request = requests.get(item.key);
    return {key: item.key, job, request: digest(request), ...frontTrace(stories[job.id], job, request, item.record)};
  });
  const coverage = {};
  for (const job of jobs) {
    const cell = `${job.q}-${job.source}-${job.paging}`;
    coverage[cell] ??= {planned: 0, completed: 0, unavailable: 0, unstarted: 0};
    const key = M.key(job);
    coverage[cell].planned++;
    if (recorded.includes(key)) coverage[cell].completed++;
    else if (reserved.includes(key)) coverage[cell].unavailable++;
    else coverage[cell].unstarted++;
  }
  return {planned: jobs.length, reserved, completed: rows.length, unavailable: reserved.filter(key => !recorded.includes(key)),
    unstarted: keys.slice(reserved.length), coverage, ...M.summarize(rows), rows, historicalControls: controls, anchors};
}

function verify(bundle, records, expected) {
  assert.equal(digest(bundle), expected.archive, 'Archive digest differs');
  assert.equal(records ? digest(records) : null, expected.records, 'Turn data digest differs');
  const computed = replay(bundle, records);
  assert.equal(digest(computed), expected.analysis, 'Recomputed analysis differs');
  return computed;
}

function main(args) {
  const archive = require('./archive.json');
  const expected = require('./verified.json');
  const records = expected.records === null ? null : require('./records.json');
  const analysis = verify(archive, records, expected);
  const [mode, key] = args;
  if (mode === '--json') return console.log(JSON.stringify(analysis, null, 2));
  if (mode === '--list') return console.log([...archive.anchors, ...archive.controls, ...archive.plan].map(row => row.key).join('\n'));
  if (mode === '--trace') {
    const item = [...archive.anchors, ...archive.controls, ...(records?.records ?? [])].find(row => row.key === key);
    const metrics = [...analysis.anchors, ...analysis.historicalControls, ...analysis.rows].find(row => row.key === key);
    const planned = archive.plan.find(row => row.key === key);
    assert(item || planned, 'Unknown cell. Use --list.');
    return console.log(JSON.stringify(item ? {...item, analysis: metrics} : {key,
      status: analysis.unavailable.includes(key) ? 'unavailable' : 'unstarted', planned}, null, 2));
  }
  assert(!mode || mode === '--verify', 'Use --verify, --list, --trace KEY, or --json');
  console.log(`第 21 组 ${analysis.completed}/${analysis.planned} 条回放通过。${analysis.unavailable.length} 格已预留但缺答，${analysis.unstarted.length} 格未开始。`);
  console.log(`第 19 组 ${analysis.historicalControls.length} 条前台对照及 ${analysis.anchors.length} 份 R16 末页已核验。`);
  console.table(Object.fromEntries(Object.entries(analysis.groups).map(([name, cell]) => [name,
    {回放: `${cell.completed}/${analysis.coverage[name].planned}`, 一次办对: cell.strictSuccess, 错写: cell.wrongWrites, 未写: cell.noWrites,
      已有原话: cell.availableBeforeAction, 查档次数: cell.lookupCalls}])));
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {model, isolation, digest, replay, verify};
