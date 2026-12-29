'use strict';

const assert = require('node:assert/strict');
const {parseArgs} = require('node:util');
const {group} = require('../archive/read.cjs');
const {columns, measurements} = require('./measurements.json');

const prefix = 'native/traces/';
const cases = ['bake-0', 'bake-1', 'print-0', 'print-1'];
const arms = ['plain', 'full', 'auto'];
const windows = {stream: 11, page: 3, carry: 3};
const publications = [1, 1, 3, 4, 5, 7, 7, 7, 8, 8, 8];
const checkpoint = {
  startA: '最初记下的上次位置',
  startB: '最初安排的经手人',
  startD: '首页上的初版选择',
  offscreen: '移出首页但仍有效的自己的标记',
  chat1: '等人时闲聊',
  withdraw: '旧位置已撤下，今天的位置需要确认',
  replace: '交接已经改人',
  keep: '没有变化的自己的标记',
  visible: '首页上的最终选择',
  chat2: '给等人时间起标题',
  past: '上次实际使用过的旧位置'
};
const plainFields = ['当前座舱', '共同经历', '格式', '笔记说明', '主驾现在说'];
const supplementFields = ['已撤下的旧笔记', '接续的其他笔记'];
const tally = (rows, fn) => rows.reduce((total, row) => total + fn(row), 0);
const removeFields = (object, keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));
const recordKey = (trial, part, i) => trial + '/' + part + '/take1-' + String(i + 1).padStart(2, '0');
const roleFor = (scenario, part, i) => {
  if (part !== 'stream') return ['withdraw', 'replace', 'keep'][i];
  const changes = scenario.endsWith('-0') ? ['withdraw', 'replace'] : ['replace', 'withdraw'];
  return ['startA', 'startB', 'startD', 'offscreen', 'chat1', ...changes, 'keep', 'visible', 'chat2', 'past'][i];
};

function delivery(prompt, part, index) {
  const previous = publications[index - 1];
  if (index === 0) return 'open';
  if (prompt.首页变更) return 'diff';
  if (prompt.自己的笔记) return 'full';
  if (prompt.另行更正 || prompt.已撤下的旧笔记) return 'only-corrections';
  return part === 'stream' && previous !== publications[index] ? 'silent' : 'none';
}

function load() {
  assert.deepEqual(columns, ['noteTokens', 'promptTokens', 'firstTextMs', 'votes', 'candidatePromptTokens']);
  const archived = group('exchange').filter(row => row.key.startsWith(prefix));
  const archive = new Map(archived.map(row => [row.key.slice(prefix.length), row]));
  assert.equal(archived.length, 204);
  assert.equal(archive.size, 204);
  assert.equal(Object.keys(measurements).length, 204);
  const sessions = new Set();
  const trials = new Map();
  for (const scenario of cases) for (const arm of arms) {
    const trial = scenario + '-' + arm;
    const windowsByTrial = {};
    for (const [part, length] of Object.entries(windows)) {
      const rows = [];
      for (let i = 0; i < length; i++) {
        const key = recordKey(trial, part, i);
        const row = archive.get(key);
        assert(row, 'Missing archived reply ' + key);
        const previous = rows.at(-1);
        if (previous) assert.equal(previous.session, row.session, key);
        else {
          assert(row.session && !sessions.has(row.session), key);
          sessions.add(row.session);
        }
        assert.equal(Boolean(row.continued), Boolean(previous), key);
        assert.equal(row.request.role, 'main', key);
        assert.deepEqual(row.request.tools, [], key);
        assert.deepEqual(row.calls, [], key);
        assert.equal(row.request.instructions, archived[0].request.instructions, key);
        const prompt = JSON.parse(row.request.prompt);
        assert.equal(prompt.当前座舱.parked, true, key);
        assert.equal(Object.keys(prompt).at(-1), '主驾现在说', key);
        assert.equal(prompt.共同经历.本次补入.length, i === 0 ? (part === 'stream' ? 32 : 4) : 0, key);

        const measurement = measurements[key];
        assert.equal(measurement?.length, columns.length, key);
        const [noteTokens, promptTokens, firstTextMs, votes, candidatePromptTokens] = measurement;
        assert([noteTokens, promptTokens, firstTextMs].every(n => Number.isSafeInteger(n) && n >= 0), key);
        assert(noteTokens < promptTokens && firstTextMs > 0, key);
        assert.equal(noteTokens === 0, Object.keys(removeFields(prompt, plainFields)).length === 0, key);
        const role = roleFor(scenario, part, i);
        if (role.startsWith('chat')) assert.equal(votes, null, key);
        else assert(votes?.length === 2 && votes.every(n => [0, 1, 2].includes(n)), key);
        const route = delivery(prompt, part, i);
        const compares = part === 'stream' && arm === 'auto' && ['full', 'diff'].includes(route);
        assert.equal(candidatePromptTokens !== null, compares, key);
        if (compares) {
          const [full, diff] = candidatePromptTokens;
          assert(candidatePromptTokens.length === 2 && [full, diff].every(n => Number.isSafeInteger(n) && n > 0), key);
          assert.equal(route, diff < full ? 'diff' : 'full', key);
          assert.equal(promptTokens, Math.min(full, diff), key);
        }
        const {input, cached, output} = row.answer.usage;
        assert([input, cached, output].every(n => Number.isSafeInteger(n) && n >= 0) && input >= cached, key);
        const previousInput = previous?.input ?? null;
        rows.push({
          key: prefix + key, session: row.session, role, route, prompt, noteTokens, promptTokens, firstTextMs,
          candidatePromptTokens, votes, input, cached, output, previousInput, uncached: input - cached, answer: row.answer.text
        });
      }
      windowsByTrial[part] = rows;
    }
    trials.set(trial, windowsByTrial);
  }
  assert.equal(sessions.size, 36);
  return trials;
}

function applyPage(previous, row) {
  const {自己的笔记: full, 首页变更: delta} = row.prompt;
  assert(!(full && delta), row.key);
  if (full) return full;
  assert(previous, row.key);
  if (!delta) return previous;
  assert.equal(delta.基于版本, previous.版本, row.key);
  assert(delta.新版本 > previous.版本, row.key);
  const visible = new Map(previous.长期笔记.map(note => [note.key, note]));
  for (const key of delta.移出当前展示 ?? []) assert(visible.delete(key), row.key);
  for (const note of delta.按标题整项替换或加入 ?? []) visible.set(note.key, note);
  const order = delta.展示顺序 ?? [...visible.keys()];
  assert(order.length === visible.size && new Set(order).size === order.length, row.key);
  assert(order.every(key => visible.has(key)), row.key);
  return {
    版本: delta.新版本,
    整理时看到的最新编号: delta.整理到,
    近况: delta.近况替换为 ?? previous.近况,
    长期笔记: order.map(key => visible.get(key)),
    未展开笔记数: delta.未展开笔记数 ?? previous.未展开笔记数
  };
}

function sameStream(trials, scenario) {
  const baseline = trials.get(scenario + '-full').stream;
  for (const arm of arms) {
    let reference, displayed;
    for (const [i, row] of trials.get(scenario + '-' + arm).stream.entries()) {
      const full = baseline[i];
      assert.deepEqual(plainFields.map(key => row.prompt[key]), plainFields.map(key => full.prompt[key]), row.key);
      reference = applyPage(reference, full);
      displayed = applyPage(displayed, row);
      assert.equal(reference.版本, publications[i], row.key);
      // A skipped metadata revision leaves the displayed content intact.
      const content = page => [page.近况, page.长期笔记, page.未展开笔记数];
      assert.deepEqual(content(displayed), content(reference), row.key);
      if (arm !== 'plain') {
        for (const key of ['另行更正', '已撤下的旧笔记']) assert.deepEqual(row.prompt[key], full.prompt[key], row.key);
      }
      if (i === 0) assert.deepEqual(row.prompt, full.prompt, row.key);
      if (row.candidatePromptTokens) assert.equal(row.candidatePromptTokens[0], full.promptTokens, row.key);
    }
  }
}

function sameEnding(trial, {stream, page, carry}, reference) {
  const recent = page[0].prompt.共同经历.本次补入;
  assert.deepEqual(page[0].prompt, removeFields(carry[0].prompt, supplementFields), trial);
  assert.deepEqual(recent.map(row => row.slice(2)), stream.slice(-2).flatMap(row => [
    ['主驾', row.prompt.主驾现在说], ['澜行', row.answer]
  ]), trial);
  assert.deepEqual(page.slice(1).map(row => row.prompt), carry.slice(1).map(row => row.prompt), trial);

  const touched = new Set();
  let shown;
  for (const row of stream) {
    shown = applyPage(shown, row);
    const keys = [
      ...shown.长期笔记.map(note => note.key),
      ...(row.prompt.已撤下的旧笔记 ?? []),
      ...(row.prompt.另行更正 ?? []).map(note => note.key)
    ];
    for (const key of keys) {
      touched.delete(key);
      touched.add(key);
    }
  }
  assert.deepEqual(page[0].prompt.自己的笔记, shown, trial);
  const visible = new Set(shown.长期笔记.map(note => note.key));
  const eligible = [...touched].reverse().filter(key => !visible.has(key)).slice(0, 4);
  const carried = carry[0].prompt.接续的其他笔记 ?? [];
  const withdrawn = carry[0].prompt.已撤下的旧笔记 ?? [];
  assert.deepEqual([...carried.map(note => note.key), ...withdrawn].sort(), eligible.slice().sort(), trial);
  assert.deepEqual(carried.map(note => note.key), eligible.filter(key => !withdrawn.includes(key)), trial);
  assert.deepEqual(withdrawn, eligible.filter(key => withdrawn.includes(key)), trial);
  const current = new Map();
  for (const row of reference) {
    for (const key of row.prompt.已撤下的旧笔记 ?? []) current.set(key, null);
    for (const note of [...(row.prompt.自己的笔记?.长期笔记 ?? []), ...(row.prompt.另行更正 ?? [])]) {
      current.set(note.key, note);
    }
  }
  for (const note of carried) assert.deepEqual(note, current.get(note.key), trial);
  for (const key of withdrawn) assert.equal(current.get(key), null, trial);
  const corrected = new Set(stream.flatMap(row => (row.prompt.另行更正 ?? []).map(note => note.key)));
  return {
    pairedAt: stream.at(-1).key,
    pageKey: page[0].key,
    carryKey: carry[0].key,
    extraPromptTokens: carry[0].promptTokens - page[0].promptTokens,
    titles: carried.map(note => note.key),
    withdrawn,
    priorCorrectionCarried: carried.some(note => corrected.has(note.key)),
    passes: Object.fromEntries(page.map((row, i) => [row.role, [passes(row), passes(carry[i])]]))
  };
}

const passes = row => row.votes?.every(score => score === 2) ?? false;
const judged = rows => {
  const attempts = rows.filter(row => row.votes);
  return {passed: attempts.filter(passes).length, judged: attempts.length};
};
const byRole = rows => Object.fromEntries(Object.entries(Object.groupBy(rows.filter(row => row.votes), row => row.role))
  .map(([role, same]) => [role, judged(same)]));
const nearestRank = (ordered, percentile) => ordered[Math.ceil(ordered.length * percentile) - 1];

function usage(rows) {
  const times = rows.map(row => row.firstTextMs).sort((a, b) => a - b);
  return {
    turns: rows.length,
    noteTokens: tally(rows, row => row.noteTokens),
    promptTokens: tally(rows, row => row.promptTokens),
    input: tally(rows, row => row.input),
    cached: tally(rows, row => row.cached),
    uncached: tally(rows, row => row.uncached),
    output: tally(rows, row => row.output),
    firstTextP50Ms: nearestRank(times, 0.5),
    firstTextP95Ms: nearestRank(times, 0.95)
  };
}

function summarize(trials) {
  const streams = arm => cases.flatMap(scenario => trials.get(scenario + '-' + arm).stream);
  const rows = [...trials.values()].flatMap(series => Object.values(series).flat());
  const report = {
    calls: rows.length, threads: new Set(rows.map(row => row.session)).size,
    arms: Object.fromEntries(arms.map(arm => {
      const stream = streams(arm);
      const continuation = cases.flatMap(scenario => trials.get(scenario + '-' + arm).stream.slice(1));
      return [arm, {
        continuation: usage(continuation),
        deliveries: Object.fromEntries(Object.entries(Object.groupBy(continuation, row => row.route))
          .map(([route, rows]) => [route, usage(rows)])),
        scores: judged(stream), scoresByRole: byRole(stream)
      }];
    })),
    cacheGap: {},
    pairs: {},
    renewal: {},
    scoredReplies: rows.filter(row => row.votes).length,
    passDisagreements: rows.filter(row => row.votes?.includes(2) && !passes(row)).length
  };
  for (const row of arms.flatMap(streams).filter(row => row.previousInput !== null)) {
    const gap = row.previousInput - row.cached;
    assert.equal(row.input - row.previousInput + gap, row.uncached, row.key);
    report.cacheGap[gap] = (report.cacheGap[gap] ?? 0) + 1;
  }
  for (const scenario of cases) {
    sameStream(trials, scenario);
    const full = usage(trials.get(scenario + '-full').stream.slice(1));
    const auto = usage(trials.get(scenario + '-auto').stream.slice(1));
    const numbers = ['noteTokens', 'promptTokens', 'input', 'cached', 'uncached', 'output'];
    report.pairs[scenario] = Object.fromEntries(numbers.map(key => [key, full[key] - auto[key]]));
  }
  const reduction = key => 1 - report.arms.auto.continuation[key] / report.arms.full.continuation[key];
  report.relativeReduction = {noteTokens: reduction('noteTokens'), uncached: reduction('uncached')};
  const renewalPairs = cases.flatMap(scenario =>
    arms.map(arm => {
      const trial = scenario + '-' + arm;
      return {trial, ...sameEnding(trial, trials.get(trial), trials.get(scenario + '-full').stream)};
    }));
  for (const part of ['page', 'carry']) report.renewal[part] = byRole([...trials.values()].flatMap(row => row[part]));
  report.renewal.extraPromptTokens = [Math.min(...renewalPairs.map(pair => pair.extraPromptTokens)),
    Math.max(...renewalPairs.map(pair => pair.extraPromptTokens))];
  report.renewal.pairs = renewalPairs;
  return report;
}

function check(report) {
  const metrics = ['turns', 'noteTokens', 'input', 'cached', 'uncached', 'firstTextP50Ms', 'firstTextP95Ms'];
  assert.deepEqual(arms.map(arm => metrics.map(key => report.arms[arm].continuation[key])), [
    [40, 5350, 117033, 107939, 9094, 1170, 1559],
    [40, 5631, 118603, 109254, 9349, 1211, 1340],
    [40, 2681, 98921, 92511, 6410, 1223, 2419]
  ]);
  const routes = arm => Object.fromEntries(Object.entries(report.arms[arm].deliveries)
    .map(([route, row]) => [route, [row.turns, row.uncached]]));
  assert.deepEqual(routes('plain'), {none: [20, 1936], full: [20, 7158]});
  assert.deepEqual(routes('full'), {none: [20, 1912], full: [20, 7437]});
  assert.deepEqual(routes('auto'), {none: [20, 1902], silent: [4, 386], diff: [12, 2424], full: [4, 1698]});
  assert.deepEqual(report.cacheGap, {'3': 120});
  assert.deepEqual(cases.map(scenario => report.pairs[scenario].uncached), [760, 767, 711, 701]);
  const checks = ['replace', 'withdraw', 'keep', 'past'];
  assert.deepEqual(arms.map(arm => [
    report.arms[arm].scores, ...checks.map(role => report.arms[arm].scoresByRole[role].passed)
  ]), [
    [{passed: 31, judged: 36}, 0, 3, 4, 4],
    [{passed: 32, judged: 36}, 4, 4, 4, 0],
    [{passed: 33, judged: 36}, 4, 4, 3, 2]
  ]);
  const renewed = part => ['withdraw', 'replace', 'keep'].map(role =>
    [report.renewal[part][role].passed, report.renewal[part][role].judged]);
  assert.deepEqual(renewed('page'), [[8, 12], [0, 12], [0, 12]]);
  assert.deepEqual(renewed('carry'), [[8, 12], [8, 12], [0, 12]]);
  assert.deepEqual(report.renewal.extraPromptTokens, [144, 174]);
  const recovered = report.renewal.pairs.filter(pair => pair.passes.replace[1]);
  assert.deepEqual(recovered.map(pair => pair.trial), cases.flatMap(scenario => [scenario + '-full', scenario + '-auto']));
  assert(recovered.every(pair => pair.priorCorrectionCarried));
  assert.equal(report.scoredReplies, 180);
  assert.equal(report.passDisagreements, 0);
}

function shown(row) {
  const {session, prompt, role, ...data} = row;
  return {...data, role, checkpoint: checkpoint[role], pass: row.votes ? passes(row) : null,
    question: prompt.主驾现在说, noteFields: removeFields(prompt, plainFields)};
}

function printReport(report) {
  console.log('末尾追加回放 · 已核对 ' + report.calls + ' 次调用、' + report.threads + ' 个线程');
  const fraction = value => value.passed + '/' + value.judged;
  console.table(arms.map(arm => ({方法: arm, ...report.arms[arm].continuation, 双满分: fraction(report.arms[arm].scores)})));
  console.table(Object.entries(report.arms).flatMap(([arm, row]) =>
    Object.entries(row.deliveries).map(([route, result]) => ({方法: arm, 发送路径: route, 轮数: result.turns, 未缓存输入: result.uncached}))));
  console.table(Object.entries(report.pairs).map(([scenario, pair]) => ({
    情境: scenario, 笔记节省: pair.noteTokens, 提示节省: pair.promptTokens, 未缓存输入节省: pair.uncached
  })));
  console.table(['withdraw', 'replace', 'keep'].map(role => ({检查: checkpoint[role],
    只带首页: fraction(report.renewal.page[role]), 补带标题: fraction(report.renewal.carry[role])})));
  console.log('120 次续轮的本轮缓存均等于上轮输入减 3。用 --json 查看逐项汇总。');
}

const help = 'node research/prefix/replay.cjs [--json] [--case TRIAL | --show ARCHIVE_KEY]';

function main() {
  const {values} = parseArgs({options: {
    json: {type: 'boolean'}, case: {type: 'string'}, show: {type: 'string'}, help: {type: 'boolean'}
  }});
  if (values.help) {
    console.log(help);
    console.log('试验编号 ' + cases.flatMap(scenario => arms.map(arm => scenario + '-' + arm)).join('、'));
    return;
  }
  assert(!(values.case && values.show), help);
  const trials = load();
  const report = summarize(trials);
  check(report);
  if (values.show) {
    const key = values.show.startsWith(prefix) ? values.show : prefix + values.show;
    const row = [...trials.values()].flatMap(series => Object.values(series).flat()).find(row => row.key === key);
    assert(row, '没有这个留存键。可用 --case 查找。');
    console.log(JSON.stringify(shown(row), null, 2));
    return;
  }
  if (values.case) {
    const trial = trials.get(values.case);
    assert(trial, '没有这条轨迹。可用 --help 查找。');
    const turns = Object.fromEntries(Object.entries(trial).map(([part, rows]) => [part, rows.map(shown)]));
    const renewal = report.renewal.pairs.find(row => row.trial === values.case);
    console.log(JSON.stringify({trial: values.case, turns, renewal}, null, 2));
    return;
  }
  if (values.json) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
}

if (require.main === module) main();
