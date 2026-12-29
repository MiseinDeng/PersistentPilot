'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');
const { group } = require('../archive/read.cjs');

const stories = ['d1', 'd2', 'e1', 'e2', 'h1', 'h2'];
const kinds = ['next', 'link', 'aside', 'unknown'];
const methods = ['bare', 'raw', 'prompt', 'early', 'chain', 'late', 'link', 'picked', 'wideLink'];
const current = '\n现在 主驾：';
const storyHeadings = /^(第[123]趟|第四趟|紧接着的三轮（原话）)\n/gm;

// Rebuild the recorded seeded Fisher–Yates order, including the per-card seed.
function shuffle(values, seed) {
  const result = [...values];
  let state = seed;
  for (let right = result.length - 1; right > 0; right--) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    const left = Math.floor(state / 2 ** 32 * (right + 1));
    [result[left], result[right]] = [result[right], result[left]];
  }
  return result;
}

function buildPackets(seed) {
  const archive = group('exchange').filter(row => row.key.startsWith('daily/run/'));
  const rows = new Map(archive.map(row => [row.key, row]));
  assert.equal(rows.size, archive.length, 'duplicate archive key');
  assert.equal(rows.size, stories.length * kinds.length * methods.length);
  const panels = [];
  for (const story of stories) {
    for (const kind of kinds) {
      const id = `${story}-${kind}`;
      const full = rows.get(`daily/run/${id}-raw`).request.prompt;
      const split = full.lastIndexOf(current);
      assert(split >= 0, id);
      const question = full.slice(split + current.length);
      const context = full.slice(0, split + 1).replace(storyHeadings, '');
      const lines = context.trimEnd().split('\n');
      assert.equal(lines.length, 70, id);
      for (let turn = 1; turn <= 35; turn++) {
        assert(lines[2 * turn - 2].startsWith(`第${turn}轮 主驾：`), id);
        assert(lines[2 * turn - 1].startsWith('澜行：'), id);
      }
      const byText = new Map();
      for (const method of methods) {
        const key = `daily/run/${id}-${method}`;
        const row = rows.get(key);
        assert(row.request.prompt.endsWith(current + question), key);
        assert.equal(row.calls.length, 0, key);
        const text = row.answer.text;
        if (!byText.has(text)) byText.set(text, []);
        byText.get(text).push(key);
      }
      panels.push({ id, story, kind, question, context, candidates: [...byText] });
    }
  }

  return shuffle(panels, seed).map((panel, index) => ({
    ...panel,
    ref: String(index + 1).padStart(3, '0'),
    candidates: shuffle(panel.candidates, seed + 531 * index + 707)
  }));
}

// Each digest commits to the common visible material and the positional binding.
function binding(panel) {
  const { ref, context, question, candidates } = panel;
  return createHash('sha256').update(JSON.stringify([ref, context, question, candidates])).digest('hex');
}

function summarize(candidates) {
  const scores = candidates.map(candidate => candidate.scores);
  const accepted = pair => pair.every(value => value === 2);
  const rejected = pair => pair.every(value => value === 0);
  return {
    n: scores.length,
    accepted: [0, 1].map(side => scores.filter(row => accepted(row[side])).length),
    bothZero: [0, 1].map(side => scores.filter(row => rejected(row[side])).length),
    readerTwos: [0, 1].map(side => [0, 1].map(reader =>
      scores.filter(row => row[side][reader] === 2).length)),
    lost: scores.filter(([without, withExtra]) => accepted(without) && !accepted(withExtra)).length,
    gained: scores.filter(([without, withExtra]) => !accepted(without) && accepted(withExtra)).length
  };
}

function replay(evidence) {
  const packets = buildPackets(evidence.seed);
  assert.equal(packets.length, evidence.ballots.length);
  const cases = packets.map((panel, offset) => {
    const { ref, candidates } = panel;
    const ballot = evidence.ballots[offset];
    assert.equal(ballot.ref, ref);
    assert.equal(binding(panel), ballot.binding, `题号 ${ref} 的共同材料或绑定顺序有差异`);
    assert.equal(ballot.scores.length, 2, ref);
    for (const pair of ballot.scores) {
      assert.equal(pair.length, 2, ref);
      for (const marks of pair) {
        assert.match(marks, /^[012]+$/, ref);
        assert.equal(marks.length, candidates.length, ref);
      }
    }
    const rated = candidates.map(([text, keys], position) => ({
      position: position + 1,
      keys,
      text,
      scores: ballot.scores.map(pair => pair.map(marks => Number(marks[position])))
    }));
    return {
      ...panel,
      supplementSummary: ballot.supplementSummary,
      readerNotesSummary: ballot.readerNotesSummary,
      candidates: rated,
      stats: summarize(rated)
    };
  });
  const distinct = cases.flatMap(panel => panel.candidates);
  const methodAnswers = distinct.flatMap(candidate => candidate.keys.map(() => candidate));
  return { cases, distinct: summarize(distinct), methodAnswers: summarize(methodAnswers) };
}

function main() {
  const { values } = parseArgs({ options: { json: { type: 'boolean' }, case: { type: 'string' } } });
  const { cases, distinct, methodAnswers } = replay(require('./evidence.json'));
  if (values.case !== undefined) {
    const panel = cases.find(row => row.ref === values.case || row.id === values.case);
    assert(panel, '找不到题目。直接运行可查看题号。');
    console.log(JSON.stringify(panel, null, 2));
    return;
  }
  const rows = cases.map(({ ref, id, stats }) => ({ ref, id, ...stats }));
  if (values.json) {
    console.log(JSON.stringify({ sideOrder: ['withoutSupplement', 'withSupplement'], distinct, methodAnswers, cases: rows }, null, 2));
    return;
  }
  console.log('按题去重后共 %d 条候选。', distinct.n);
  console.log('两位均给 2 分。只看原话与问题 %d，另看要求 %d。', ...distinct.accepted);
  console.log('增加要求的一侧，%d 条失去一致认可，%d 条获得一致认可。', distinct.lost, distinct.gained);
  console.log('两位均给 0 分。只看原话与问题 %d，另看要求 %d。', ...distinct.bothZero);
  console.table(rows.map(({ ref, id, n, accepted }) => ({
    题号: ref, 案例: id, 去重后候选: n, 只看原话与问题: accepted[0], 另看要求: accepted[1]
  })));
}

if (require.main === module) main();
module.exports = { buildPackets, binding, replay, summarize };
