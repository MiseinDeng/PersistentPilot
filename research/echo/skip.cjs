const assert = require('node:assert/strict');

function tokens(text) {
  const characters = Array.from(text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
  return new Set(characters.slice(1).map((character, index) => characters[index] + character));
}

function sim(a, b) {
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const pair of b) if (a.has(pair)) overlap++;
  return overlap / Math.sqrt(a.size * b.size);
}

function len(text) {
  return Array.from(text).length;
}

function select(old, tail, now, budget, useSupport) {
  const current = tokens(now);
  const recent = tokens(tail.map(row => row[3]).join(' '));
  const ranked = old.map(row => {
    const bag = tokens(row[3]);
    const line = '#' + row[0] + ' ' + row[2] + ' ' + row[3];
    return {id: row[0], line, length: len(line), bag, direct: sim(current, bag), recent: sim(recent, bag)};
  }).sort((a, b) => b.direct - a.direct || b.recent - a.recent || b.id - a.id);

  const chosen = new Set();
  let used = 0;
  const cost = row => row.length + (chosen.size ? 1 : 0);
  const fits = row => used + cost(row) <= budget;
  const add = row => {
    used += cost(row);
    chosen.add(row);
  };

  const anchor = ranked.find(row => row.direct > 0 && fits(row));
  if (anchor) add(anchor);

  let support;
  if (anchor && useSupport) {
    const bridge = new Set([...anchor.bag].filter(pair => !current.has(pair)));
    let highest = 0;
    for (const row of ranked) {
      if (Math.ceil(row.id/2) === Math.ceil(anchor.id/2) || chosen.has(row) || !fits(row)) continue;
      const score = sim(bridge, row.bag);
      if (score > highest) {
        support = row;
        highest = score;
      }
    }
    if (support) add(support);
  }

  for (const row of ranked) {
    if (!chosen.has(row) && fits(row)) add(row);
  }

  const selected = [...chosen].sort((a, b) => a.id - b.id);
  const brief = selected.map(row => row.line).join('\n');
  assert.equal(len(brief), used);
  assert(used <= budget);
  return {
    brief,
    ids: selected.map(row => row.id),
    anchor: anchor?.id ?? null,
    support: support?.id ?? null,
  };
}

function pick(old, tail, now, budget = 300) {
  return select(old, tail, now, budget, true);
}

function withoutStep(old, tail, now, budget = 300) {
  return select(old, tail, now, budget, false);
}

module.exports = {pick, withoutStep};
