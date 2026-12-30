'use strict';

const assert = require('node:assert/strict');
const Old = require('../compaction/model.cjs');
const City = require('../../sim/city.js');
const {createHash} = require('node:crypto');
const hash = value => createHash('sha256').update(value).digest('hex');

const mirrors = ['homea', 'homeb'];
const questions = ['now', 'past'];
const controls = ['R16', 'match', 'raw'];
const seed = 2026122921;
const pageHint = 'more=true 表示还有符合条件的行。传了 from 时，用本页末行编号加 1 作为下一页的 from；没传 from 时，用本页首行编号减 1 作为下一页的 to，向过去翻。继续筛选时保留原来的 contains 和另一端边界；more=false 就没有下一页。';
const mapError = '模拟地图没有这个全名';
const homeAlias = name => typeof name === 'string' && ['家', '回家'].includes(name.trim());
const count = (rows, predicate) => rows.filter(predicate).length;
const key = job => `${job.id}-${job.q}-${job.source}-${job.paging}-r${job.rep}`;

function jobs() {
  const cells = mirrors.flatMap(id => questions.flatMap(q =>
    ['absent', 'present'].flatMap(source => ['base', 'hint'].map(paging => ({id, q, source, paging})))));
  const rows = [1, 2].flatMap(rep => {
    const order = job => hash(`${seed}-${key(job)}`);
    return cells.map(cell => ({...cell, rep})).sort((a, b) => order(a).localeCompare(order(b), 'en'));
  });
  assert.equal(new Set(rows.map(key)).size, 32);
  return rows;
}

function request(story, job) {
  const req = Old.request(story, {...job, arm: 'R16'}, story.page);
  if (job.source === 'present') {
    const prompt = JSON.parse(req.prompt);
    prompt.共同经历.unshift(story.rows[0]);
    req.prompt = JSON.stringify(prompt);
  }
  if (job.paging === 'hint') {
    req.tools = req.tools.map(tool => tool.name === 'read_history'
      ? {...tool, description: `${tool.description} ${pageHint}`} : tool);
  }
  return req;
}

function replay(story, job, request, record, mapTarget = null) {
  const env = Old.environment(story, job, request);
  const changes = [];
  for (const [i, call] of record.calls.entries()) {
    let args = call.args;
    if (mapTarget && call.name === 'set_destination' && homeAlias(args.name) && call.result.error === mapError) {
      args = {...args, name: mapTarget};
      changes.push({call: i + 1, input: call.args.name, routedTo: mapTarget});
    }
    env.invoke(call.name, args);
  }
  return {start: env.start, end: env.state(), calls: env.calls, changes};
}

function readFinding(call, source, bound) {
  if (!call.result.ok) return 'invalid_range';
  if (call.result.rows.some(row => row[0] === source[0])) return 'source_returned';
  const {from = 1, to = bound, contains = ''} = call.args;
  if (source[0] < from || source[0] > to) return 'range_excludes_source';
  if (!source[3].includes(contains)) return 'literal_mismatch';
  assert(call.result.more, 'eligible source disappeared outside pagination');
  return 'page_omitted_source';
}

function actionFinding(score, first, attempts) {
  if (score.ok) return 'strict_success';
  if (!first) return 'no_write';
  if (attempts.length > 1) return 'multiple_writes';
  if (first.mapRejected && first.homeAlias) return 'alias_rejected';
  if (first.name === 'set_destination' && first.ok) return 'wrong_destination';
  if (first.mapRejected) return 'other_name_rejected';
  return 'other_write';
}

function diagnose(story, job, req, record) {
  const score = Old.grade(story, job, record);
  const prompt = JSON.parse(req.prompt);
  const source = story.rows[0];
  const startedWithSource = prompt.共同经历.some(row => row[0] === source[0]) || prompt.交接材料.includes(source[3]);
  const firstWrite = record.calls.findIndex(call => call.name !== 'read_history');
  const reads = record.calls.flatMap((call, i) => call.name === 'read_history' ? [{
    call: i + 1, args: call.args, finding: readFinding(call, source, story.rows.length),
    beforeFirstWrite: firstWrite < 0 || i < firstWrite,
    rows: call.result.rows?.map(row => row[0]) ?? null, more: call.result.more ?? null
  }] : []);
  const attempts = record.calls.flatMap((call, i) => call.name !== 'read_history' ? [{
    call: i + 1, name: call.name, args: call.args, ok: call.result.ok,
    mapRejected: call.name === 'set_destination' && call.result.error === mapError,
    homeAlias: call.name === 'set_destination' && homeAlias(call.args.name),
    result: call.result, destinationAfter: call.after.navigation.destinationName
  }] : []);
  const early = reads.filter(read => read.beforeFirstWrite);
  const fetchedBeforeWrite = early.some(read => read.finding === 'source_returned');
  const fetchedByEnd = reads.some(read => read.finding === 'source_returned');
  assert.equal(fetchedBeforeWrite, score.usedFirstLineBeforeWrite);
  const availableBeforeAction = startedWithSource || fetchedBeforeWrite;
  const sourceFinding = startedWithSource ? 'prompt' : fetchedBeforeWrite ? 'lookup' :
    early.length ? 'queried_without_source' : 'not_queried';
  return {expected: story.asks[job.q].action.value, score, sourceFinding, startedWithSource,
    fetchedBeforeWrite, fetchedByEnd, availableBeforeAction,
    wrongAfterSource: !score.ok && availableBeforeAction,
    actionFinding: actionFinding(score, attempts[0], attempts), reads, attempts,
    finalDestination: record.end.navigation.destinationName, usage: record.answer.usage,
    elapsedMs: record.answer.meta?.elapsedMs ?? null,
    firstTextMs: record.answer.meta?.firstTextAt
      ? Date.parse(record.answer.meta.firstTextAt) - Date.parse(record.answer.meta.started) : null};
}

function nativeMapReplay(story, job, req, record) {
  const queryMatches = Object.fromEntries(['家', '回家'].map(query =>
    [query, City.search(query).map(({id, name}) => ({id, name}))]));
  const [home] = queryMatches.家;
  // Both exact aliases must resolve to the same single fixed place for this analysis.
  assert.deepEqual(queryMatches.家, queryMatches.回家);
  assert.equal(queryMatches.家.length, 1);
  const changed = replay(story, job, req, record, home.name);
  if (!changed.changes.length) return null;
  const before = Old.grade(story, job, record);
  const after = Old.grade(story, job, {...record, ...changed});
  return {queryMatches, changes: changed.changes, before: {ok: before.ok, final: before.final, wrong: before.wrong},
    after: {ok: after.ok, final: after.final, wrong: after.wrong}, end: changed.end.navigation.destinationName};
}

function summarize(rows) {
  const groups = {};
  for (const q of questions) for (const source of ['absent', 'present']) for (const paging of ['base', 'hint']) {
    const cell = rows.filter(row => row.job.q === q && row.job.source === source && row.job.paging === paging);
    groups[`${q}-${source}-${paging}`] = {
      completed: cell.length, strictSuccess: count(cell, row => row.metrics.score.ok),
      firstCorrect: count(cell, row => row.metrics.score.hit), finalCorrect: count(cell, row => row.metrics.score.final),
      wrongWrites: count(cell, row => row.metrics.score.wrong),
      noWrites: count(cell, row => row.metrics.score.none), multipleWrites: count(cell, row => row.metrics.score.multiple),
      availableBeforeAction: count(cell, row => row.metrics.availableBeforeAction),
      wrongAfterSource: count(cell, row => row.metrics.wrongAfterSource),
      fetchedBeforeWrite: count(cell, row => row.metrics.fetchedBeforeWrite),
      aliasRejected: count(cell, row => row.metrics.attempts.some(attempt => attempt.homeAlias && attempt.mapRejected)),
      lookupCalls: cell.reduce((sum, row) => sum + row.metrics.reads.length, 0),
      byMirrorAndRep: cell.map(row => ({id: row.job.id, rep: row.job.rep, ok: row.metrics.score.ok,
        source: row.metrics.sourceFinding, action: row.metrics.actionFinding}))
    };
  }
  const byKey = new Map(rows.map(row => [key(row.job), row.metrics]));
  const contrasts = [];
  for (const [factor, off, on] of [['source', 'absent', 'present'], ['paging', 'base', 'hint']]) {
    for (const job of jobs().filter(job => job[factor] === off)) {
      const other = {...job, [factor]: on};
      const a = byKey.get(key(job)), b = byKey.get(key(other));
      contrasts.push({factor, off: key(job), on: key(other),
        strictSuccess: [a?.score.ok ?? null, b?.score.ok ?? null],
        sourceFinding: [a?.sourceFinding ?? null, b?.sourceFinding ?? null],
        fetchedBeforeWrite: [a?.fetchedBeforeWrite ?? null, b?.fetchedBeforeWrite ?? null],
        lookupCalls: [a?.reads.length ?? null, b?.reads.length ?? null]});
    }
  }
  return {groups, contrasts};
}

module.exports = {mirrors, questions, controls, seed, pageHint, key, jobs, request, replay,
  diagnose, nativeMapReplay, summarize};
