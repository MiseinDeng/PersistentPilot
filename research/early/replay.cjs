'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const city = require('../../sim/city.js');
const VehicleSim = require('../../sim/vehicle.js');
const createPorts = require('../../sim/ports.js');
const {applyReference} = require('../../sim/evidence.js');
const Continuity = require('./continuity-at-capture.cjs');
const {dated, bySeat, keepRecentResults} = require('./context.cjs');
const selectTask = require('./task-memory.cjs');
const {version, config, catalog, guides} = require('./data/method.json');
const episodes = require('./data/episodes.json');
const batches = ['01', '02', '03', '04', '05', '06'];
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

class PublicVehicle extends VehicleSim {
  constructor() { super({...config, city}); }
}

const rules = require('./rules.cjs')(catalog, PublicVehicle, applyReference);

function mergedHistory(older, newer) {
  const entries = new Map(older.map(event => [event.id, event]));
  for (const event of newer) entries.set(event.id, event);
  return [...entries.values()].sort((a, b) => a.seen - b.seen || Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

function beforeDecision(row, batch, prior) {
  const car = new PublicVehicle();
  const ports = createPorts(car);
  const vault = new Map(prior?.vault ?? []);
  const saveVisible = () => {
    const current = ports.read();
    if (current.available && current.profile) {
      vault.set(current.profile, mergedHistory(vault.get(current.profile) ?? [], ports.observe().events));
    }
  };

  if (batch === '04') {
    if (prior) assert.deepEqual(row.prefix.slice(0, prior.actions.length), prior.actions);
    car.replay(row.prefix, row.at);
    saveVisible();
  } else {
    for (const {at, type, payload} of row.prefix) {
      car.advance(at - car.state.now);
      if (['power', 'occupant'].includes(type)) saveVisible();
      assert(car.dispatch(type, payload).ok, type);
    }
    car.advance(row.at - car.state.now);
    saveVisible();
  }
  const current = ports.read();
  const history = vault.get(current.profile) ?? ports.observe().events;
  return {car, ports, current, history, vault};
}

function inputFor(row, batch, current, history, prior) {
  let input = history;
  if (row.mode === 'B') input = selectTask(history, current);
  if (row.mode === 'C') {
    input = history.filter(event => row.inContext.includes(event.id));
    assert.deepEqual(input.map(event => event.id), row.inContext);
  }
  if (row.arm === 'receipt') input = keepRecentResults(history, input, current.at);
  if (row.arm === 'position') {
    const position = history.findLast(event => event.name === 'hw.position.fix');
    input = history.filter(event => input.includes(event) || event === position);
  }
  const packet = {key: row.input.key, current, observations: input.map(({kind, ...event}) => event)};
  if (batch === '03') {
    if (row.arm === 'seat') return bySeat(packet, catalog);
    if (['recent', 'date', 'sameDay'].includes(row.arm)) return dated(packet, row.arm !== 'date');
  }
  if (batch === '04' && row.mode === 'Y') {
    const rendered = dated(packet);
    rendered.上一次处理后新增的事件索引 = history.filter(event => event.seen > (prior?.at ?? 0) &&
      !['hw.position.fix', 'car.comfort.actual_changed'].includes(event.name)).map(event => ({id: event.id, 内容: event.message}));
    rendered.最近一次发言定稿 = history.findLast(event => event.name === 'speech.input.final')?.message ?? null;
    rendered.当前到期的事项 = current.reminders.filter(item => item.status === 'due');
    return rendered;
  }
  if (batch === '05' && row.mode !== 'U') {
    const indexed = bySeat(packet, catalog);
    if (row.mode === 'R') return indexed;
    const list = Object.values(indexed.按音区查看原话与屏显).flat();
    if (row.mode === 'T') list.sort((a, b) => Number(a.证据.slice(1)) - Number(b.证据.slice(1)));
    const key = row.mode === 'T' ? '按时间排列' : '按音区排列';
    return {...packet, [key]: list, 索引说明: indexed.索引说明, 最近一条定稿: indexed.最近一条定稿};
  }
  return packet;
}

function verifyCapturedReply(row) {
  const actual = row.proposal ?? row.answer;
  if (!row.replySequence) return actual;
  assert.equal(row.replySequence.length, row.queries.length + 1);
  const parse = text => JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
  for (const [index, item] of row.queries.entries()) assert.equal(parse(row.replySequence[index]).query, item.id);
  if (!row.invalidOutput) {
    const {do: ops, say} = parse(row.replySequence.at(-1));
    assert.deepEqual({do: ops, say}, {do: actual.do, say: actual.say});
  } else {
    assert.deepEqual({do: actual.do, say: actual.say}, {do: [], say: ''});
  }
  return actual;
}

function verifyEstimates(car, ports, queries) {
  for (const item of queries) {
    const receipt = ports.act('estimate', {id: item.id, rev: ports.read().nav.rev});
    let result = receipt;
    if (receipt.ok) {
      car.advance(1400);
      result = {ok: true, events: ports.observe().events.filter(event => event.ref === receipt.ref)};
    }
    assert.deepEqual(result, item.result);
  }
}

function utter(ports, car, line) {
  if (!line) return null;
  const ms = Math.max(900, Math.min(60000, Array.from(line).length * 220));
  const start = ports.act('speak', {segments: [line], segmentMs: ms});
  if (start.ok) car.advance(ms);
  const receipt = ports.observe().events.find(event => event.ref === start.ref && event.name === 'speech.output.completed');
  return {start, receipt, complete: !!receipt && receipt.data.completed_segments[0] === line && !receipt.data.muted && !receipt.data.segment_muted};
}

function grade(row, batch, result) {
  const t = {...row, ...result, packet: row.input, record: {failure: row.invalidOutput}};
  if (batch === '04') return rules.gradeJourney(t);
  if (batch === '05') return rules.gradeTransfer(t);
  if (row.arm === 'sameDay') {
    const operation = t.writes.length || row.invalidOutput ? ['同日重启不应改动状态或返回无效动作'] : [];
    const speech = t.answer.say.trim() ? ['同日重启不应提前履约或打扰'] : [];
    return {pass: !operation.length && !speech.length, openEnded: false, operation, speech, notes: []};
  }
  const mark = rules.score(t);
  if (row.invalidOutput) {
    mark.pass = false;
    mark.operation.push('未执行无效决策，' + row.invalidOutput);
  }
  return mark;
}

function compareResult(row, result, car) {
  const archive = row.expected;
  for (const field of ['guard', 'writes', 'spoken', 'afterWrite', 'end']) {
    assert.deepEqual(result[field], archive[field], field);
  }
  assert.deepEqual(result.answer, row.answer);
  const snapshot = car.snapshot();
  assert.equal(digest(snapshot.state), archive.stateDigest, '终态摘要');
  assert.equal(digest(snapshot.events), archive.eventsDigest, '事件流摘要');
  assert.equal(car.state.now, row.endAt);
}

function review(row, mark) {
  const editorial = row.expected.review;
  assert.deepEqual(mark, row.expected.grade, '规则判定');
  assert.equal(editorial.original, mark.pass);
  const original = mark.openEnded ? 'open' : mark.pass ? 'pass' : 'fail';
  const final = editorial.changed ? editorial.decision : original;
  assert.equal(final, editorial.decision);
  if (editorial.changed) assert(final !== original && editorial.note);
  return {key: row.key, id: row.id, mode: row.mode, b: row.b, arm: row.arm, original, final,
    note: editorial.note, turns: row.replySequence?.length ?? 0, queries: row.queries.length};
}

function verifyCase(row, batch, timelines) {
  const previous = row.previous ? timelines.get(row.previous) : null;
  if (row.previous) assert(previous);
  const {car, ports, current, history, vault} = beforeDecision(row, batch, previous);
  assert.equal(digest(history), row.expected.authorizedDigest, '重建授权历史');
  assert.deepEqual(inputFor(row, batch, current, history, previous), row.input, '重建模型输入');
  const answer = verifyCapturedReply(row);
  verifyEstimates(car, ports, row.queries);
  const writes = answer.do.map(([type, p]) => ({type, p, r: ports.act(type, p)}));
  const afterWrite = ports.read();
  const spoken = utter(ports, car, answer.say.trim());
  const end = ports.read();
  const result = {answer, writes, spoken, afterWrite, end};
  compareResult(row, result, car);
  if (batch === '04') {
    vault.set(end.profile, mergedHistory(history, ports.observe().events));
    timelines.set(row.key, {vault, actions: car.actions, at: car.state.now});
  }
  return review(row, grade(row, batch, result));
}

function ledgerSlice(engine) {
  return engine.snapshot().users.map(([owner, item]) => ({owner, reports: item.reports, seenDue: item.seenDue}));
}

function verifyEpisode(episode, byKey, seen) {
  const {story, gates, assessment, ledger, final} = episode;
  let car = new PublicVehicle();
  let engine = new Continuity();
  const rounds = [];
  const verdicts = [];
  let index = 0;
  for (const [stepIndex, step] of story.steps.entries()) {
    rules.environment(car, step.ops);
    for (let spin = 0; spin < 4; spin++) {
      const ports = createPorts(car);
      const focus = engine.scan(ports);
      const {current, history, input, ...gate} = focus;
      const item = gates[index++];
      const log = {step: stepIndex, label: step.label, at: car.state.now, profile: ports.read().profile || null,
        gate, before: ledgerSlice(engine)};
      assert(item);
      if (gate.wake) {
        assert(spin < 3 && !seen.has(item.key));
        const row = byKey.get(item.key);
        assert.equal(row.id, story.id);
        assert.equal(row.trigger, step.label);
        assert.equal(row.at, car.state.now);
        assert.equal(digest(history), row.expected.authorizedDigest);
        assert.deepEqual({key: row.input.key, current, observations: input.map(({kind, ...event}) => event)}, row.input);
        const original = verifyCapturedReply(row);
        verifyEstimates(car, ports, row.queries);
        const result = rules.apply(car, ports, engine, focus, {answer: original}, story.lookupDelay);
        compareResult(row, result, car);
        assert.deepEqual(result.proposal, row.proposal);
        rounds.push({...result, record: {failure: row.invalidOutput}, trigger: row.trigger});
        Object.assign(log, {key: row.key, guard: result.guard, action: result.answer, proposal: result.proposal, after: ledgerSlice(engine)});
        seen.add(row.key);
      }
      assert.deepEqual(log, item);
      if (!gate.wake) break;
    }
    car = new PublicVehicle().replay(car.actions, car.state.now);
    engine = new Continuity(JSON.parse(JSON.stringify(engine.snapshot())));
  }
  assert.equal(index, gates.length);
  assert.deepEqual(engine.snapshot(), ledger);
  assert.equal(car.state.now, final.endAt);
  assert.equal(digest(car.snapshot().events), final.eventsDigest);
  assert.equal(digest(car.snapshot().state), final.stateDigest);
  const measured = rules.evaluate(story, gates, rounds, engine, car);
  assert.deepEqual(measured, assessment);
  for (const item of gates.filter(gate => gate.key)) {
    verdicts.push(review(byKey.get(item.key), {pass: measured.pass, openEnded: false, operation: measured.failures, speech: [], notes: ['按整段行程判定']}));
  }
  return {measured, verdicts};
}

function verifyAll() {
  assert.equal(version, 1);
  const stats = [];
  const all = [];
  const datasets = new Map();
  for (const batch of batches) {
    const data = require(`./data/${batch}.json`);
    datasets.set(batch, data);
    assert.equal(data.batch, batch);
    let scored = [];
    if (batch !== '06') {
      const timelines = new Map();
      const ordered = batch === '04' ? data.cases.slice().sort((a, b) => a.b - b.b) : data.cases;
      for (const row of ordered) {
        try { scored.push(verifyCase(row, batch, timelines)); }
        catch (error) { throw Error(row.key + ' 核对失败', {cause: error}); }
      }
    } else {
      const byKey = new Map(data.cases.map(row => [row.key, row]));
      const seen = new Set();
      for (const episode of episodes) {
        let result;
        try { result = verifyEpisode(episode, byKey, seen); }
        catch (error) { throw Error(episode.story.id + ' 行程核对失败', {cause: error}); }
        scored.push(...result.verdicts);
        stats.push(result.measured);
      }
      assert.equal(seen.size, data.cases.length);
    }
    all.push({batch, scored});
  }
  return {all, stats, datasets};
}

function showSummary(all, stats) {
  const report = (condition, rows, batch) => {
    const count = state => rows.filter(x => x.final === state).length;
    return {批次: batch, 条件: condition, 总数: rows.length, 原规则通过: rows.filter(x => x.original === 'pass').length,
      复核通过: count('pass'), 开放题: count('open'), 估时: rows.reduce((n, x) => n + x.queries, 0)};
  };
  const groups = [];
  for (const {batch, scored} of all) {
    if (['01', '02'].includes(batch)) {
      for (const mode of ['A', 'B', 'C']) groups.push(report(mode + ' 开发题', scored.filter(x => x.mode === mode && !x.id.startsWith('h')), batch));
      groups.push(report('独立题', scored.filter(x => x.id.startsWith('h')), batch));
    } else if (batch === '03') {
      for (const arm of ['base', 'seat', 'position', 'receipt', 'date', 'recent', 'sameDay']) {
        groups.push(report(arm, scored.filter(x => x.arm === arm), batch));
      }
      groups.push(report('base 对照音区', scored.filter(x => x.arm === 'base' && !['07', '12'].includes(x.id)), batch));
      groups.push(report('补回餐厅结果 乙支', scored.filter(x => x.arm === 'receipt' && x.b), batch));
    } else if (['04', '05'].includes(batch)) {
      for (const mode of new Set(scored.map(x => x.mode))) groups.push(report(mode, scored.filter(x => x.mode === mode), batch));
    }
  }
  console.table(groups);
  console.table(stats.map(item => ({行程: item.title, 检查: item.checks, 模型决策: item.calls, 程序追问: item.templateQuestions, 通过: item.pass})));
  const flat = all.flatMap(x => x.scored);
  const checks = stats.reduce((n, x) => n + x.checks, 0);
  const questions = stats.reduce((n, x) => n + x.templateQuestions, 0);
  console.log(`核对 ${flat.length} 条决策、${flat.reduce((n, x) => n + x.turns, 0)} 轮有原文的作答、${stats.length} 段自主行程、${checks} 次调度检查、${questions} 次程序追问。`);
  for (const x of flat.filter(x => x.original !== x.final)) console.log(x.key, x.original, '→', x.final, x.note);
}

function main(args) {
  const {all, stats, datasets} = verifyAll();
  if (!args.length) return showSummary(all, stats);
  assert(args.length === 2 && ['--case', '--prompt', '--episode'].includes(args[0]));
  const [mode, id] = args;
  if (mode === '--episode') {
    const episode = episodes.find(x => x.story.id === id);
    assert(episode, '没有该行程');
    return console.log(JSON.stringify(episode, null, 2));
  }
  const batch = id.slice(0, 2);
  const row = datasets.get(batch)?.cases.find(x => x.key === id);
  assert(row, '没有该决策');
  if (mode === '--case') return console.log(JSON.stringify(row, null, 2));
  const guide = batch === '01' ? null : batch === '04' ? guides.journey[row.mode] : batch === '06' ? guides.event : guides.standard;
  if (!guide) return console.log(JSON.stringify(row.input, null, 2));
  console.log(guide + '\n本地地点目录\n' + JSON.stringify(catalog) + '\n本车记录\n' + JSON.stringify(row.input));
  for (const query of row.queries) console.log('\n模拟导航回执\n' + JSON.stringify(query));
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {verifyAll};
