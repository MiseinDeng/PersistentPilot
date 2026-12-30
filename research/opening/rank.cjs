'use strict';

const { terms, dictionary, scores, space } = require('../shared/rank.cjs');
const { strict: assert } = require('node:assert');

const width = 8;
const byScore = (a, b) => b.sum - a.sum || b.direct - a.direct || b.n - a.n;
const byMemory = (a, b) => Math.max(b.old, b.last) - Math.max(a.old, a.last) ||
  b.last - a.last || b.n - a.n;

function hear(memory, offered) {
  const pending = new Map(memory.map(([n, old, last]) => [n, { n, old, last, now: 0, direct: 0 }]));
  for (const { n, direct, weight: now } of offered) {
    const { old = 0, last = 0 } = pending.get(n) ?? {};
    pending.set(n, { n, old, last, now, direct });
  }
  const values = [...pending.values()];
  const order = values.map(({ n, old, last, now, direct }) => {
    const prior = Math.max(old, last);
    return { n, prior, now, direct, sum: prior + now };
  }).sort(byScore);
  // Remember actual matches for two utterances. Never carry forward a sum.
  const next = values.filter(t => t.now > 0 || t.last > 0)
    .map(({ n, last, now }) => ({ n, old: last, last: now }))
    .sort(byMemory).slice(0, width).map(({ n, old, last }) => [n, old, last]);
  return { order, next };
}

function ranker(rows, boosts) {
  const dict = dictionary(rows);
  const { source, similarity } = space(rows);
  const stored = new Map(boosts);
  const activation = new Map();
  const day = new Map(rows.map(([n, d]) => [n, d]));

  function prepare(text) {
    if (activation.has(text)) return activation.get(text);
    const patch = stored.get(text);
    assert.ok(patch, '缺少这句话的存档提分');
    const words = new Set(terms(text));
    const direct = new Map([...source].map(([n, speakers]) => [
      n, Math.max(...speakers.map(vocab => similarity(words, vocab, 1))),
    ]));
    const hinted = changes => [...direct].flatMap(([n, value]) => {
      const weight = changes.get(n) ?? value;
      return weight > 0 ? [{ n, direct: value, weight }] : [];
    });
    const proximity = new Map();
    for (const [n, value] of direct) {
      for (const neighbor of [n - 1, n + 1]) {
        if (day.get(neighbor) === day.get(n)) {
          proximity.set(neighbor, Math.max(
            proximity.get(neighbor) ?? direct.get(neighbor), value * .72,
          ));
        }
      }
    }
    const groups = { raw: hinted(new Map()), near: hinted(proximity) };
    for (const [method, changes] of Object.entries(patch)) groups[method] = hinted(new Map(changes));
    activation.set(text, groups);
    return groups;
  }

  return (text, recent = [], memory = {}) => {
    const { ranks } = scores(dict, recent.join('\n'), text);
    const classic = Object.fromEntries(Object.entries({
      bm: 'bm', merge: 'sum', strongest: 'max', last: 'maxQuery',
    }).map(([out, name]) => [out, ranks[name].filter(t => t.v > 0).map(t => t.n)]));
    const activated = Object.fromEntries(Object.entries(prepare(text)).map(([method, offered]) => [
      method, hear(memory[method] ?? [], offered),
    ]));
    const order = { ...classic, ...Object.fromEntries(Object.entries(activated).map(([method, frame]) => [
      method, frame.order.map(t => t.n),
    ])) };
    const store = Object.fromEntries(Object.entries(activated).map(([method, {next}]) => [method, next]));
    return { order, store, activated };
  };
}

module.exports = { ranker };
