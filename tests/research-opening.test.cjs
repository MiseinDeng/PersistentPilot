'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { example, replay } = require('../research/opening/replay.cjs');

test('18 对题重建候选、排名、交付与后续评分', () => {
  const result = replay();
  assert.equal(result.all.pairs, 18);
  assert.equal(result.all.sides, 36);
  assert.equal(result.reviewed.pairs, 17);
  assert.deepEqual(result.all.rankings.bm, [20, 6, 10, 8]);
  assert.deepEqual(result.all.rankings.bridge, [15, 5, 8, 5]);
  assert.equal(result.diagnosis.total, 21);
  assert.equal(result.diagnosis.waiting.length, 13);
  assert.deepEqual(result.diagnosis.focus, [0, 9, 12, 12]);
  assert.equal(result.diagnosis.missed.noAside, 0);
  assert.equal(result.contrast.combinations, 648);
  assert.deepEqual(result.contrast.matched, {
    sides: 15, trials: 270, bmLost: 0, bridgeLost: 28, affected: 10,
  });
  assert.equal(result.contrast.matchedWithRaw.identical, 28);
  assert.deepEqual(result.quietGate, {
    chatOffered: 36, chatOfferedWithGate: 9, questionOfferedWithGate: 10,
    questionCorrectWithGate: 6, pairCorrectWithGate: 1,
  });
  assert.equal(result.pagesReviewed, 139);
  assert.deepEqual(
    Object.values(result.all.pages).map(p => [p.sufficient, p.paired, p.sufficientAndBoth]),
    [[25, 10, 4], [29, 11, 9], [27, 10, 4], [29, 11, 7]],
  );
});

test('芹菜叶和葱在候选里，换一句岔话便错选同一轮', () => {
  const detail = example();
  assert.deepEqual(detail.map(t => t.answer), ['芹菜叶', '葱']);
  for (const [i, side] of detail.entries()) {
    const [ordinary, changed] = side.scenarios;
    const [[source]] = side.sources;
    assert.equal(ordinary.bridge[0], source);
    assert.ok(changed.candidates.includes(source));
    assert.ok(changed.retained);
    assert.equal(changed.rank, 3 - i);
    assert.equal(changed.bm[0], source);
    assert.equal(changed.bridge[0], 282);
    assert.match(changed.bridge[2], /能看到河吗/);
  }
});
