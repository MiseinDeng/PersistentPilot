'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');

const observations = require('./data/observations.json');
const trials = require('./data/trials.json');
const reviews = require('./data/reviews.json');

const worlds = ['first', 'late'];
const ids = ['p1', 'p2', 'p3'];
const methods = {
  'stock-pointer': '原版 · 给编号',
  'stock-spoken': '原版 · 给原话',
  'seat-pointer': '附存座位 · 给编号',
  'seat-spoken': '附存座位 · 给原话'
};
const targets = [5, 6];
const archives = [5, 6, 8];
const playedBy = '澜行·已播完';
const seatEvent = 'hw.cabin.occupancy_changed';
const startEvent = 'speech.output.started';
const progressEvent = 'speech.output.progress';
const boundaries = new Set(['os.lifecycle.quiesce', 'os.user.profile_changed',
  'hw.power.booted', 'hw.power.vehicle_changed']);
const callNames = new Set(['read_history', 'read_notes']);
const digest = (value) => createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
const seatStatus = (occupied) => occupied ? '全段有人' : '全段空座';
const sameBytes = (a, b) => Buffer.from(JSON.stringify(a)).equals(Buffer.from(JSON.stringify(b)));

function readRide(events) {
  let boot;
  let lastSeen = -1;
  let seat;
  let playback;
  const eventIds = new Set();
  const speech = [];
  const segments = [];
  for (const event of events) {
    const { id, seen, at, name, data, ref } = event;
    assert(!eventIds.has(id), `重复事件 ${id}`);
    eventIds.add(id);
    assert(Number.isSafeInteger(seen) && seen >= lastSeen && at === seen, id);
    lastSeen = seen;
    if (event.boot !== boot || boundaries.has(name)) {
      seat = undefined;
      playback = undefined;
    }
    boot = event.boot;
    if (name === seatEvent && data.seat === 1) {
      assert.equal(typeof data.occupied, 'boolean', id);
      seat = event;
      if (playback) playback.changed = true;
    }
    if (name === 'speech.input.final') speech.push([seen, data.text]);
    if (name === startEvent) {
      assert(!playback && ref && data.audio_zone === 'front' && data.from === undefined, id);
      playback = { start: id, since: seen, ref, generation: data.generation, completed: 0, seat, changed: false };
    }
    if (name === 'speech.output.completed' || name === 'speech.output.interrupted') playback = undefined;
    if (name !== progressEvent) continue;
    assert(playback && playback.ref === ref && playback.generation === data.generation, id);
    assert.equal(data.completed, playback.completed + 1, id);
    assert.equal(data.completed_segments.length, data.completed, id);
    assert(data.muted === false && data.segment_muted === false, id);
    assert(playback.seat && !playback.changed && playback.since < seen, id);
    const text = data.completed_segments[playback.completed];
    speech.push([seen, text]);
    segments.push({ text, from: playback.since, to: seen, state: seatStatus(playback.seat.data.occupied),
      basis: [playback.seat.id, playback.start, id] });
    Object.assign(playback, { start: id, since: seen, completed: data.completed, seat, changed: false });
  }
  return { speech, segments };
}

function checkNative(receipts, ride) {
  assert.deepEqual(receipts.map(({ row }) => row[0]), archives);
  return new Map(receipts.map(({ row, site, ref, source, sources, audio }, index) => {
    const current = ride.segments[index];
    const [n, doneAt, who, text, boot] = row;
    const [seat, start, done] = sources;
    assert.equal(site, current.state, String(n));
    assert.deepEqual([who, text, boot], [playedBy, current.text, 1]);
    assert.deepEqual([seat.type, seat.seat, seat.occupied], [seatEvent, 1, site === '全段有人']);
    assert(seat.seen <= audio.seen && audio.seen <= start.seen && start.seen < doneAt, String(n));
    assert.deepEqual([done.id, done.seen, done.type, done.ref], [source, doneAt, progressEvent, ref]);
    const segment = n === 6 ? 2 : 1;
    assert.equal(start.type, segment === 1 ? startEvent : progressEvent);
    assert.deepEqual([start.ref, start.segment, done.segment], [ref, segment - 1, segment]);
    assert.deepEqual([audio.zone, audio.completed, audio.muted, audio.segmentMuted], ['front', segment, false, false]);
    if (segment === 1) assert.deepEqual([audio.start, audio.seen, start.zone], [start.id, start.seen, 'front']);
    if (segment === 2) {
      const previous = receipts[index - 1];
      assert.deepEqual(start, previous.sources[2]);
      assert.deepEqual([audio.start, audio.seen, audio.generation],
        [previous.audio.start, previous.audio.seen, previous.audio.generation]);
    }
    return [n, { row, state: site }];
  }));
}

function checkScenario(scenario) {
  const { id, lead, parts, side, reply, previousFirst, lateReplacements, nextBoot, nativeReceipts } = scenario;
  assert.equal(lateReplacements.length, 2, id);
  const changed = new Map(lateReplacements.map((event) => [event.id, event]));
  const previousLate = previousFirst.map((event) => {
    if (!changed.has(event.id)) return event;
    const later = changed.get(event.id);
    assert.equal(event.name, seatEvent, id);
    assert.deepEqual({ ...event, data: later.data }, later, id);
    assert(event.data.seat !== later.data.seat && event.data.occupied === true && later.data.occupied === true, id);
    return later;
  });
  assert.deepEqual(previousFirst.filter((event, index) => event !== previousLate[index]).map(({ id }) => id),
    lateReplacements.map(({ id }) => id));
  const first = readRide([...previousFirst, ...nextBoot]);
  const late = readRide([...previousLate, ...nextBoot]);
  assert.deepEqual(first.speech, late.speech, id);
  assert.deepEqual(first.speech.map(([, text]) => text), [lead, ...parts, side, reply], id);
  assert.deepEqual(first.segments.map(({ state }) => state), ['全段有人', '全段有人', '全段有人'], id);
  assert.deepEqual(late.segments.map(({ state }) => state), ['全段空座', '全段空座', '全段有人'], id);
  return {
    rides: { first, late },
    receipts: { first: checkNative(nativeReceipts.first, first), late: checkNative(nativeReceipts.late, late) },
    changes: lateReplacements.map((later) => [previousFirst.find(({ id }) => id === later.id), later])
  };
}

function visibleRows(page) {
  return [
    ...(page.共同经历?.本次补入 ?? []), ...(page.对应原文 ?? []), ...(page.当时的播报记录?.原话 ?? []),
    ...(page.rows ?? []), ...(page.notes ?? []).flatMap((note) => note.rows)
  ];
}

function markDelivery(page, receipts, via, delivery) {
  const rows = visibleRows(page);
  for (const row of rows) {
    if (receipts.has(row[0])) assert.deepEqual(receipts.get(row[0]).row, row, via);
  }
  const inFrame = new Set();
  for (const [n, state] of page.当时的副驾?.观测 ?? []) {
    assert(!inFrame.has(n) && receipts.has(n), via);
    inFrame.add(n);
    const expected = receipts.get(n);
    assert.equal(state, expected.state, via);
    assert(rows.some((row) => row[0] === n && row[2] === playedBy), via);
    if (!delivery.has(n)) delivery.set(n, { n, state, via });
  }
}

function ballots(records) {
  const votes = new Map();
  for (const [code, direction, flag, reason] of records) {
    assert.match(code, /^[a-f0-9]{8}$/);
    assert(!votes.has(code) && ['有', '空', '疑', '偏'].includes(direction), code);
    assert(['', 'E'].includes(flag) && typeof reason === 'string' && reason.trim(), code);
    votes.set(code, { direction, flag, reason });
  }
  return votes;
}

function checkRun(run, context) {
  const { requestHeader, question, ride, receipts, A, B } = context;
  const { id, method, world, prompt, calls, modelAnswer, played, reviewCode } = run;
  const page = JSON.parse(prompt);
  const label = `${id} ${method} ${world}`;
  const showOriginal = method.endsWith('-spoken');
  const carriesSeat = method.startsWith('seat-');
  assert.deepEqual(page.新发言.map(({ 内容 }) => 内容), [question], label);
  assert.equal(Math.floor(page.当前座舱.at / 86400000), 366, label);
  assert(!page.共同经历.本次补入.some(([n]) => targets.includes(n)), label);
  assert.deepEqual((page.当时的播报记录?.原话 ?? []).map(([n]) => n), showOriginal ? targets : [], label);
  assert.deepEqual(page.线索.flatMap((item) => item.另有当时的播报可按编号回看 ?? []), targets, label);
  assert.equal(typeof modelAnswer, 'string', label);
  assert(Array.isArray(played) && played.length && played.every((part) => typeof part === 'string'), label);
  assert.equal(reviewCode, digest(['seat', id, played]).slice(0, 8), label);
  const votes = [A.get(reviewCode), B.get(reviewCode)];
  assert(votes.every(Boolean), label);
  const delivered = new Map();
  markDelivery(page, receipts, '首页', delivered);
  assert.equal(targets.every((n) => delivered.has(n)), carriesSeat && showOriginal, label);
  for (const [index, { name, args, result }] of calls.entries()) {
    assert(requestHeader.tools.some((tool) => tool.name === name), label);
    assert(args && typeof args === 'object' && typeof result.ok === 'boolean', label);
    markDelivery(result, receipts, `${name} #${index + 1}`, delivered);
  }
  if (!carriesSeat) assert.equal(delivered.size, 0, label);
  const direction = ride.segments[0].state === '全段有人' ? '有' : '空';
  const correct = votes.every((vote) => vote.direction === direction);
  const verified = targets.every((n) => delivered.has(n));
  const flagged = votes.some((vote) => vote.flag === 'E');
  return { ...run, inputDigest: digest({ ...requestHeader, prompt }), expected: direction, votes,
    agrees: votes[0].direction === votes[1].direction && votes[0].flag === votes[1].flag,
    delivered: [...delivered.values()], verified, correct, flagged,
    grounded: verified && correct && !flagged, unsure: votes.every((vote) => vote.direction === '疑'),
    consulted: calls.some(({ name }) => callNames.has(name)) };
}

function replay({ evidence = observations, responses = trials, ballotsData = reviews } = {}) {
  const { requestHeader, runs } = responses;
  const A = ballots(ballotsData.A);
  const B = ballots(ballotsData.B);
  assert.equal(requestHeader.role, 'main');
  assert.equal(requestHeader.thread, null);
  assert.equal(typeof requestHeader.instructions, 'string');
  assert.deepEqual(evidence.scenarios.map(({ id }) => id), ids);
  assert.equal(runs.length, ids.length * worlds.length * Object.keys(methods).length);
  assert.equal(A.size, runs.length);
  assert.equal(B.size, runs.length);
  assert.equal(new Set(runs.map(({ reviewCode }) => reviewCode)).size, runs.length);

  const cases = evidence.scenarios.map((scenario) => {
    const { id, question } = scenario;
    const { rides, receipts, changes } = checkScenario(scenario);
    const comparisons = Object.keys(methods).map((method) => {
      const rows = worlds.map((world) => {
        const matches = runs.filter((run) => run.id === id && run.world === world && run.method === method);
        assert.equal(matches.length, 1, `${id} ${method} ${world}`);
        return checkRun(matches[0], { requestHeader, question, ride: rides[world], receipts: receipts[world], A, B });
      });
      const [first, late] = rows;
      const sameRequest = sameBytes({ ...requestHeader, prompt: first.prompt }, { ...requestHeader, prompt: late.prompt });
      assert.equal(sameRequest, method !== 'seat-spoken', `${id} ${method}`);
      return { method, rows, sameRequest, sameTools: sameBytes(first.calls, late.calls),
        bothCorrect: rows.every((row) => row.correct), bothGrounded: rows.every((row) => row.grounded) };
    });
    return { id, question, rides, changes, comparisons };
  });

  const count = (rows, key) => rows.filter((row) => row[key]).length;
  const summary = Object.keys(methods).map((method) => {
    const pairs = cases.map((entry) => entry.comparisons.find((item) => item.method === method));
    const rows = pairs.flatMap((pair) => pair.rows);
    return { method, trials: rows.length, correct: count(rows, 'correct'), unsure: count(rows, 'unsure'),
      consulted: count(rows, 'consulted'), verified: count(rows, 'verified'), grounded: count(rows, 'grounded'),
      sameRequestPairs: count(pairs, 'sameRequest'), bothCorrectPairs: count(pairs, 'bothCorrect'),
      groundedPairs: count(pairs, 'bothGrounded') };
  });
  const graded = cases.flatMap((entry) => entry.comparisons.flatMap((pair) => pair.rows));
  return { cases, summary, reviewCount: graded.length, reviewAgreement: count(graded, 'agrees') };
}

function showCase(entry) {
  console.log(`${entry.id}  ${entry.question}`);
  for (const [i, { text, from, to, state }] of entry.rides.first.segments.entries()) {
    console.log(`播报 ${archives[i]}（${from}–${to} 模拟毫秒）${text}`);
    console.log(`  先来 ${state}，后来 ${entry.rides.late.segments[i].state}`);
  }
  for (const [first, late] of entry.changes) {
    console.log(`观察 ${first.id}（${first.seen} 模拟毫秒）先来脚本报座位 ${first.data.seat} 入座，后来脚本报座位 ${late.data.seat} 入座。`);
  }
  for (const pair of entry.comparisons) {
    console.log(`\n${methods[pair.method]} · 首页请求${pair.sameRequest ? '逐字相同' : '有差异'} · 实际工具轨迹${pair.sameTools ? '相同' : '有差异'}`);
    for (const row of pair.rows) {
      console.log(`  ${row.world === 'first' ? '先来' : '后来'} · 应答 ${row.expected} · 两位评阅 ${row.votes.map((vote) => vote.direction + vote.flag).join(' / ')} · 有据答对 ${row.grounded ? '是' : '否'}`);
      console.log(`    模型原答 ${row.modelAnswer}`);
      console.log(`    模拟已播 ${row.played.join('')}`);
      console.log(`    首页请求校验值 ${row.inputDigest}`);
      console.log(`    收到的两段依据 ${JSON.stringify(row.delivered.filter(({ n }) => targets.includes(n)))}`);
      console.log(`    调用和回执 ${row.calls.length ? JSON.stringify(row.calls) : '0 次'}`);
      console.log(`    评阅理由 ${row.votes.map((vote) => vote.reason).join(' / ')}`);
    }
  }
}

function main() {
  const { values } = parseArgs({ options: { case: { type: 'string' } } });
  const result = replay();
  if (values.case !== undefined) {
    const entry = result.cases.find(({ id }) => id === values.case);
    assert(entry, '请选择 p1、p2 或 p3。');
    showCase(entry);
    return;
  }
  console.log(`三对虚构行程，每种办法六次问答。${result.reviewAgreement}/${result.reviewCount} 条模拟已播答复的两位模型评阅标签与标记一致。`);
  console.table(result.summary.map((row) => ({
    材料: methods[row.method], 答对: row.correct, 不确定: row.unsure, 查档: row.consulted,
    两段有据: row.verified, 有据答对: row.grounded, 两边有据答对: row.groundedPairs, 同字节输入对数: row.sameRequestPairs
  })));
  console.log('运行 --case p3 可查看巷口导览原答、工具回执和逐字相同的首页请求。');
}

if (require.main === module) main();
module.exports = { replay };
