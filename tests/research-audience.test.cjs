'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { replay } = require('../research/audience/replay.cjs');
const trials = require('../research/audience/data/trials.json');

test('audience replay counts correct direction separately from delivered seat evidence', () => {
  const { summary, reviewCount, reviewAgreement } = replay();
  assert.deepEqual([reviewCount, reviewAgreement], [24, 24]);
  assert.deepEqual(summary.map((row) => [row.trials, row.correct, row.unsure, row.consulted,
    row.verified, row.grounded, row.groundedPairs, row.sameRequestPairs]), [
    [6, 1, 2, 4, 0, 0, 0, 3],
    [6, 4, 0, 0, 0, 0, 0, 3],
    [6, 4, 1, 3, 3, 3, 0, 3],
    [6, 6, 0, 0, 6, 6, 3, 0]
  ]);
});

test('p3 reproduces opposite correct directions from the same unsupported request', () => {
  const { cases } = replay();
  const { comparisons } = cases.find(({ id }) => id === 'p3');
  const original = comparisons.find(({ method }) => method === 'stock-spoken');
  assert.equal(original.sameRequest && original.sameTools, true);
  assert.equal(original.rows[0].prompt, original.rows[1].prompt);
  assert.equal(original.rows[0].inputDigest, original.rows[1].inputDigest);
  assert.deepEqual(original.rows.map(({ calls }) => calls), [[], []]);
  assert.deepEqual(original.rows.map(({ expected, correct, grounded }) => [expected, correct, grounded]),
    [['有', true, false], ['空', true, false]]);

  const withPointer = comparisons.find(({ method }) => method === 'seat-pointer');
  assert.equal(withPointer.sameRequest, true);
  assert.equal(withPointer.sameTools, false);
  assert.deepEqual(withPointer.rows.map(({ verified }) => verified), [true, false]);
});

test('a tool receipt needs both associated old rows for a grounded answer', () => {
  const responses = structuredClone(trials);
  const first = responses.runs.find(({ id, world, method }) => id === 'p3' && world === 'first' && method === 'seat-pointer');
  const result = first.calls[0].result;
  result.当时的副驾.观测 = result.当时的副驾.观测.filter(([n]) => n !== 6);
  const { summary } = replay({ responses });
  assert.equal(summary.find(({ method }) => method === 'seat-pointer').grounded, 2);

  result.当时的副驾.观测.push([6, '全段有人']);
  result.rows = result.rows.filter(([n]) => n !== 6);
  assert.throws(() => replay({ responses }), /read_history #1/);
});
